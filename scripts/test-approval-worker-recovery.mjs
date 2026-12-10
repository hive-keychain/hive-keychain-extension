import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import hive from '@hiveio/hive-js';
import { Wallet } from 'ethers';

// Run against a built Chromium extension with a browser that accepts
// --load-extension, such as Chrome for Testing or Brave.
const [extensionPath = 'dist-prod'] = process.argv.slice(2);
const browserPath = process.env.KEYCHAIN_TEST_CHROMIUM;
assert(browserPath, 'Set KEYCHAIN_TEST_CHROMIUM to the Chromium executable');
const directory = await mkdtemp(join(tmpdir(), 'keychain-worker-recovery-'));
const extension = join(directory, 'extension');
const profile = join(directory, 'profile');
const walletPassword = 'local browser fixture only';
const username = 'recoveryfixture';
const pendingKey = '__REQUEST_HANDLER';
const selectedCase = process.env.KEYCHAIN_TEST_CASE;
assert(!selectedCase || ['mixed', 'idle', 'stale-dialog', 'invalid-queue'].includes(selectedCase), 'Unknown KEYCHAIN_TEST_CASE');

const until = async (description, check, timeout = 12_000) => {
  const deadline = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
};

const connectDevTools = async (url) => {
  const socket = new WebSocket(url);
  await new Promise((ready, reject) => {
    socket.addEventListener('open', ready, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 0;
  const calls = new Map();
  const listeners = new Set();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const callback = calls.get(message.id);
      if (!callback) return;
      calls.delete(message.id);
      callback(message);
    } else {
      for (const listener of listeners) listener(message);
    }
  });
  const send = (method, params, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      calls.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, 15_000);
    calls.set(id, (message) => {
      clearTimeout(timeout);
      if (message.error) reject(new Error(`${method}: ${message.error.message}`));
      else resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const evaluate = async (sessionId, fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn.toString()})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    }, sessionId);
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };
  return {
    send,
    evaluate,
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => socket.close(),
  };
};

const encryptAccounts = (list) => {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const iterations = 600_000;
  const key = pbkdf2Sync(walletPassword, salt, iterations, 32, 'sha256');
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = JSON.stringify({ list });
  return JSON.stringify({
    version: 2, kdf: 'PBKDF2-HMAC-SHA256', iterations,
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    ciphertext: Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString('base64'),
  });
};

const server = createServer((_, response) => {
  response.setHeader('Content-Type', 'text/html');
  response.end('<!doctype html><title>Keychain local approval fixture</title>');
});
let chromium;
let cdp;
let stderr = '';

try {
  await cp(resolve(extensionPath), extension, { recursive: true });
  await writeFile(join(extension, 'approval-recovery-probe.html'), '<!doctype html><title>Keychain approval probe</title>');
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  chromium = spawn(browserPath, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update',
    '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  chromium.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-5000); });
  await new Promise((ready, reject) => {
    chromium.once('spawn', ready);
    chromium.once('error', reject);
  });
  const activePort = await until('the Chromium DevTools endpoint', () =>
    readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => undefined));
  const [port, path] = activePort.trim().split('\n');
  cdp = await connectDevTools(`ws://127.0.0.1:${port}${path}`);
  const targets = async () => (await cdp.send('Target.getTargets')).targetInfos;
  const worker = async () => (await targets()).find(
    (target) => target.type === 'service_worker' && target.url.endsWith('/backgroundBundle.js'),
  );
  const started = await until('the extension service worker', worker);
  const extensionUrl = started.url.slice(0, started.url.lastIndexOf('/'));
  const attach = async (targetId) =>
    (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const open = async (url) => (await cdp.send('Target.createTarget', { url })).targetId;
  const probeTarget = await open(`${extensionUrl}/approval-recovery-probe.html`);
  const dappTarget = await open('about:blank');
  let probe = await attach(probeTarget);
  let dapp = await attach(dappTarget);
  const pageErrors = [];
  const contexts = new Set();
  const stopPageDiagnostics = cdp.listen((event) => {
    if (event.sessionId !== dapp) return;
    if (event.method === 'Runtime.executionContextCreated' &&
      event.params.context.auxData?.type === 'isolated') {
      contexts.add(event.params.context.id);
    }
    if (event.method === 'Runtime.exceptionThrown') {
      pageErrors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
    }
    if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') {
      pageErrors.push(event.params.entry.text);
    }
  });
  await cdp.send('Runtime.enable', {}, dapp);
  await cdp.send('Log.enable', {}, dapp);
  const navigation = await cdp.send('Page.navigate', {
    url: `http://localhost:${server.address().port}/`,
  }, dapp);
  assert(!navigation.errorText, navigation.errorText);
  const readyInProbe = () => cdp.evaluate(probe, () => !!globalThis.chrome?.storage?.local).catch(() => false);
  const makeVaultRequest = (command, value) => cdp.evaluate(probe, (command, value) =>
    new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'vault-connection' });
      const timeout = setTimeout(() => {
        reject(new Error('Vault did not reply'));
        port.disconnect();
      }, 500);
      port.onMessage.addListener((result) => {
        clearTimeout(timeout);
        resolve(result);
        port.disconnect();
      });
      port.onDisconnect.addListener(() => {
        clearTimeout(timeout);
        reject(new Error(chrome.runtime.lastError?.message ?? 'Vault port disconnected'));
      });
      port.postMessage({ command, key: '__MK', value });
    }), command, value);
  await until('the extension probe page', readyInProbe);
  const posting = hive.auth.toWif(username, randomBytes(32).toString('hex'), 'posting');
  const hiveAccounts = encryptAccounts([
    { name: username, keys: { posting, postingPubkey: hive.auth.wifToPublic(posting) } },
  ]);
  await cdp.evaluate(probe, (accounts) => chrome.storage.local.set({ accounts }), hiveAccounts);
  let vaultError;
  try {
    await until('the offscreen vault', () =>
      makeVaultRequest('setValue', walletPassword).catch((error) => {
        vaultError = error.message;
        return false;
      }),
    );
  } catch (error) {
    const contexts = await cdp.evaluate(probe, () => chrome.runtime.getContexts({}));
    throw new Error(`${error.message}: ${vaultError ?? 'no reply'}; contexts: ${contexts.map((entry) => entry.contextType).join(', ')}`);
  }
  try {
    await until('the injected Hive provider', () =>
      cdp.evaluate(dapp, () => typeof window.hive_keychain?.requestSignBuffer === 'function').catch(() => false));
  } catch (error) {
    const location = await cdp.evaluate(dapp, () => window.location.href);
    throw new Error(`${error.message} at ${location}: ${pageErrors.join('\n')}`);
  } finally {
    stopPageDiagnostics();
  }
  const recoverySignals = [];
  if (process.env.KEYCHAIN_TEST_TRACE) {
    cdp.listen((event) => {
      if (
        event.sessionId === dapp && event.method === 'Runtime.consoleAPICalled' &&
        event.params.args[0]?.value === 'Keychain test recovery message'
      ) {
        recoverySignals.push(event.params.args.map((argument) => argument.value));
      }
    });
    for (const contextId of contexts) {
      await cdp.send('Runtime.evaluate', {
        contextId,
        expression: `chrome.runtime?.onMessage?.addListener((message, sender) => {
          if (message.command === 'recoverDocumentApprovals') {
            console.info('Keychain test recovery message', sender.id === chrome.runtime.id,
              typeof message.documentIdentity, typeof message.lifecycleId, typeof message.value);
          }
        })`,
      }, dapp).catch(() => {});
    }
  }

  const pending = () => cdp.evaluate(probe, async (key) => {
    const entries = (await chrome.storage.local.get(key))[key]?.requestsData;
    return Array.isArray(entries) ? entries : [];
  }, pendingKey);
  const submit = async (label, stage = 'confirm') => {
    await cdp.evaluate(dapp, (name, label) => {
      window.approvalResults ??= {};
      window.approvalResults[label] = [];
      const requestId = window.hive_keychain.current_id;
      // Count deliveries before the public provider consumes its callback.
      window.addEventListener('message', (event) => {
        const { type, response } = event.data ?? {};
        if (event.source === window && type === 'hive_keychain_response' && response?.request_id === requestId) {
          window.approvalResults[label].push({ success: response.success, error: response.error });
        }
      });
      window.hive_keychain.requestSignBuffer(name, label, 'Posting', () => {});
    }, username, label);
    try {
      return await until(`${stage} request ${label}`, async () =>
        (await pending()).find((request) => request.request.message === label && request.approvalStage === stage));
    } catch (error) {
      const stages = (await pending()).map((request) => request.approvalStage);
      const responses = await cdp.evaluate(dapp, (label) => window.approvalResults[label], label);
      throw new Error(`${error.message}; stages: ${JSON.stringify(stages)}; responses: ${JSON.stringify(responses)}`);
    }
  };
  const results = (label) => cdp.evaluate(dapp, (label) => window.approvalResults[label], label);
  const message = (command, value) => cdp.evaluate(probe, (command, value) => {
    // Like the real dialog, send the command without waiting for worker startup.
    chrome.runtime.sendMessage({ command, value }, () => void chrome.runtime.lastError);
  }, command, value);
  const approve = (request) => message('acceptTransaction', {
    tab: request.tab, data: request.request, requestSource: request.source, keep: false,
  });
  const reject = (request) => message('rejectTransaction', {
    tab: request.tab, request_id: request.request_id, requestSource: request.source,
    error: 'user_cancel', success: false, data: request.request,
  });
  const stop = async () => {
    const target = await until('the running service worker to stop', worker);
    assert((await cdp.send('Target.closeTarget', { targetId: target.targetId })).success);
    await until('real service worker termination', async () =>
      !(await targets()).some((current) => current.targetId === target.targetId));
  };
  const findDialog = async () => (await targets()).find(
    (target) => target.url === `${extensionUrl}/dialog.html`,
  );
  const expectSignedOnce = async (label) => {
    try {
      await until(`one signature response for ${label}`, async () =>
        (await results(label)).some((response) => response.success));
    } catch (error) {
      const active = await worker();
      if (active) {
        const workerSession = await attach(active.targetId);
        const logs = [];
        const stopLogging = cdp.listen((event) => {
          if (event.sessionId === workerSession && event.method === 'Runtime.consoleAPICalled') {
            logs.push(event.params.args.map((argument) => argument.value ?? argument.description).join(' '));
          }
        });
        await cdp.send('Runtime.enable', {}, workerSession);
        await cdp.evaluate(workerSession, () => true);
        stopLogging();
        console.error(logs.slice(-20).join('\n'));
      }
      const stages = (await pending()).map((request) => request.approvalStage);
      if (process.env.KEYCHAIN_TEST_TRACE) console.error(recoverySignals);
      throw new Error(`${error.message}; stages: ${JSON.stringify(stages)}; responses: ${JSON.stringify(await results(label))}`);
    }
    await until(`completion of ${label}`, async () =>
      !(await pending()).some((request) => request.request.message === label));
    assert.deepEqual((await results(label)).map((response) => response.success), [true]);
  };

  if (!selectedCase || selectedCase === 'invalid-queue') {
    for (const [label, stored] of [
      ['legacy-hive-queue', { data: { request_id: 1 } }],
      ['malformed-hive-queue', { requestsData: {} }],
    ]) {
      const active = await worker();
      if (active) await stop();
      await cdp.evaluate(probe, (key, value) => chrome.storage.local.set({ [key]: value }), pendingKey, stored);
      const request = await submit(label);
      await until('a confirmation dialog for the new Hive request', findDialog);
      await approve(request);
      await expectSignedOnce(label);
      await until('the approval dialog to close', async () => !(await findDialog()));
    }
    console.log('PASS Hive login replaces legacy or malformed request queues after a worker restart');
  }

  if (!selectedCase || selectedCase === 'stale-dialog') {
    const dappUrl = await cdp.evaluate(dapp, () => location.href);
    const dappWindowId = await cdp.evaluate(probe, async (url) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url === url)?.windowId;
    }, dappUrl);
    assert(dappWindowId);
    for (const restartWorker of [false, true]) {
      const label = restartWorker ? 'stale-window-after-restart' : 'stale-window';
      await cdp.evaluate(probe, (id) => chrome.storage.local.set({ DIALOG_WINDOW_ID: id }), dappWindowId);
      if (restartWorker) await stop();
      const request = await submit(label);
      const dialog = await until('a new approval dialog', findDialog);
      const dialogSession = await attach(dialog.targetId);
      await until('the signing request to render in the approval dialog', () =>
        cdp.evaluate(dialogSession, (challenge) => document.body?.textContent.includes(challenge), label));
      await cdp.send('Target.detachFromTarget', { sessionId: dialogSession });
      await until('the replacement dialog id', () => cdp.evaluate(probe, async (id) => {
        const { DIALOG_WINDOW_ID } = await chrome.storage.local.get('DIALOG_WINDOW_ID');
        return Number.isInteger(DIALOG_WINDOW_ID) && DIALOG_WINDOW_ID !== id;
      }, dappWindowId));
      await approve(request);
      await expectSignedOnce(label);
      await until('the approval dialog to close', async () => !(await findDialog()));
      assert.equal(await cdp.evaluate(dapp, () => location.href), dappUrl);
    }
    console.log('PASS a stale dialog id leaves the unrelated window open and login completes before and after worker restart');
  }

  if (!selectedCase || selectedCase === 'idle') {
    const idle = await submit('normal-worker-idle');
    const idleTarget = await worker();
    assert(idleTarget);
    // Close even the browser's CDP websocket while waiting. No worker debugger
    // or test polling runs during this period.
    cdp.close();
    cdp = undefined;
    await delay(45_000);
    cdp = await connectDevTools(`ws://127.0.0.1:${port}${path}`);
    probe = await attach(probeTarget);
    dapp = await attach(dappTarget);
    await until('natural service worker idle suspension', async () =>
      (await worker())?.targetId !== idleTarget.targetId, 30_000);
    await approve(idle);
    await expectSignedOnce('normal-worker-idle');
    console.log('PASS idle worker suspension followed by approval');
  }

  if (!selectedCase) {
    const shown = await submit('displayed-approval');
    const dialog = await until('the visible confirmation window', findDialog);
    await stop();
    await approve(shown);
    await approve(shown);
    await expectSignedOnce('displayed-approval');
    console.log('PASS displayed approval and duplicate approval click across termination');

    const first = await submit('queue-first');
    const second = await submit('queue-second');
    assert(first.arrivalOrder < second.arrivalOrder);
    assert.equal(first.source.lifecycleId, second.source.lifecycleId);
    const queuedDialog = await until('the queued confirmation window', findDialog);
    await stop();
    await reject(first);
    await until('rejection saved', async () => !(await pending()).some((request) => request.request_id === first.request_id));
    assert.deepEqual((await pending()).find((request) => request.request_id === second.request_id)?.source, second.source);
    assert.equal((await findDialog())?.targetId, queuedDialog.targetId);
    await approve(second);
    await expectSignedOnce('queue-second');
    assert((await results('queue-first')).every((result) => !result.success));
    console.log('PASS queue ordering, preserved dialog and rejection waking terminated worker');

    await makeVaultRequest('removeValue');
    const locked = await submit('locked-wallet', 'unlock');
    await stop();
    await message('unlockFromDialog', {
      mk: walletPassword, request_id: locked.request_id, tab: locked.tab,
      data: { command: 'UNLOCK', requestSource: locked.source, msg: { data: locked.request } },
    });
    const unlocked = await until('recovered wallet unlock to prepare confirmation', async () =>
      (await pending()).find((request) => request.request_id === locked.request_id && request.approvalStage === 'confirm'));
    assert.deepEqual(unlocked.source, locked.source);
    await approve(unlocked);
    await expectSignedOnce('locked-wallet');
    console.log('PASS locked approval recovered through an explicit unlock');

    const interrupted = await submit('during-recovery');
    await stop();
    await cdp.send('Debugger.enable', {}, dapp);
    let paused = false;
    const removeListener = cdp.listen((event) => {
      if (event.sessionId === dapp && event.method === 'Debugger.paused') paused = true;
    });
    await cdp.evaluate(dapp, () => { setTimeout(() => { debugger; }, 0); });
    await until('dApp paused before its recovery reply', () => paused);
    await approve(interrupted);
    const recovering = await until('the worker attempting to recover', worker);
    const recoveringSession = await attach(recovering.targetId);
    await cdp.evaluate(recoveringSession, () => true);
    await delay(150);
    await stop();
    await cdp.send('Debugger.resume', {}, dapp);
    await cdp.send('Debugger.disable', {}, dapp);
    removeListener();
    await approve(interrupted);
    await expectSignedOnce('during-recovery');
    console.log('PASS a second worker termination while recovery is blocked');

    const claimed = await submit('authorized-before-completion');
    const workerSession = await attach((await worker()).targetId);
    await cdp.evaluate(workerSession, (storageKey, requestId) => {
      const set = chrome.storage.local.set.bind(chrome.storage.local);
      chrome.storage.local.set = (update, callback) => {
        if (update[storageKey]?.requestsData?.some((request) =>
          request.request_id === requestId && request.approvalStage === 'executing')) {
          // Persist the authorization but prevent the operation from proceeding.
          void set(update);
          return;
        }
        return set(update, callback);
      };
    }, pendingKey, claimed.request_id);
    await approve(claimed);
    await until('durable execution start marker', async () =>
      (await pending()).some((request) => request.request_id === claimed.request_id && request.approvalStage === 'executing'));
    await stop();
    await approve(claimed);
    await until('interrupted execution removed during startup', async () =>
      !(await pending()).some((request) => request.request_id === claimed.request_id));
    assert(!(await results('authorized-before-completion')).some((response) => response.success));
    assert(!(await targets()).some((target) => target.targetId === dialog.targetId));
    console.log('PASS durable authorization is discarded and cannot sign after restart');
  }

  if (!selectedCase || selectedCase === 'mixed') {
    const wallet = Wallet.createRandom();
    const evmAccounts = encryptAccounts([{
      type: 'imported', id: 1,
      accounts: [{ id: 1, path: '', order: 0, address: wallet.address, privateKey: wallet.privateKey }],
    }]);
    await cdp.evaluate(probe, (accounts) => chrome.storage.local.set({
      EVM_ACCOUNTS: accounts,
      EVM_LAST_CHAIN_USED: '0x539',
      SETUP_CHAINS: ['0x539'],
      CUSTOM_CHAINS: [{
        chainId: '0x539',
        name: 'Local fixture',
        type: 'EVM',
        logo: '',
        mainToken: 'ETH',
        defaultTransactionType: '0x2',
        isCustom: true,
        rpcs: [{ url: 'https://fixture.invalid', isDefault: true }],
      }],
    }), evmAccounts);
    const hiveInMixedQueue = await submit('mixed-hive');
    const evmPending = () => cdp.evaluate(probe, async () =>
      (await chrome.storage.local.get('__EVM_REQUEST_HANDLER')).__EVM_REQUEST_HANDLER?.requestsData ?? []);
    await cdp.evaluate(dapp, () => {
      const listener = ({ detail }) => {
        if (detail.info.rdns === 'com.hive-keychain') window.testEvmProvider = detail.provider;
      };
      window.addEventListener('eip6963:announceProvider', listener);
      window.dispatchEvent(new Event('eip6963:requestProvider'));
      window.removeEventListener('eip6963:announceProvider', listener);
      if (!window.testEvmProvider) throw new Error('Keychain EVM provider not found');
      window.testEvmProvider.request({ method: 'eth_requestAccounts' }).then(
        (result) => { window.testEvmResult = { result }; },
        (error) => { window.testEvmResult = { error: error.code }; },
      );
    });
    const evm = await until('EVM approval in the mixed queue', async () =>
      (await evmPending()).find((request) => request.approvalStage === 'confirm'));
    assert(hiveInMixedQueue.arrivalOrder < evm.arrivalOrder);
    assert.notEqual(hiveInMixedQueue.source.documentIdentity, evm.dappInfo.requestSource.documentIdentity);
    await stop();
    await approve(hiveInMixedQueue);
    await expectSignedOnce('mixed-hive');
    assert.deepEqual((await evmPending())[0]?.dappInfo.requestSource, evm.dappInfo.requestSource);
    const evmWorkerSession = await attach((await worker()).targetId);
    const evmExceptions = [];
    const removeEvmDiagnostics = cdp.listen((event) => {
      if (event.sessionId === evmWorkerSession && event.method === 'Runtime.exceptionThrown') {
        evmExceptions.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
      }
    });
    await cdp.send('Runtime.enable', {}, evmWorkerSession);
    await message('sendEvmResponseToSw', {
      tab: evm.tab, origin: evm.dappInfo.origin, requestId: evm.request_id,
      requestSource: evm.dappInfo.requestSource,
      result: [wallet.address], providerState: { accounts: [wallet.address] },
    });
    let evmResult;
    try {
      evmResult = await until('EVM account approval to return', () =>
        cdp.evaluate(dapp, () => window.testEvmResult));
    } catch (error) {
      const state = (await evmPending()).map((request) => request.approvalStage);
      throw new Error(`${error.message}; EVM stages: ${JSON.stringify(state)}\n${evmExceptions.join('\n')}`);
    } finally {
      removeEvmDiagnostics();
      await cdp.send('Target.detachFromTarget', { sessionId: evmWorkerSession });
    }
    assert.deepEqual(evmResult, { result: [wallet.address.toLowerCase()] });
    console.log('PASS independent Hive and EVM approvals sharing a document across worker termination');
  }
} catch (error) {
  if (stderr) console.error(stderr);
  throw error;
} finally {
  cdp?.close();
  if (chromium?.pid && chromium.exitCode === null && chromium.signalCode === null) {
    const stopped = new Promise((resolve) => chromium.once('exit', resolve));
    chromium.kill();
    await Promise.race([stopped, delay(2_000)]);
  }
  server.close();
  await rm(directory, { recursive: true, force: true });
}
