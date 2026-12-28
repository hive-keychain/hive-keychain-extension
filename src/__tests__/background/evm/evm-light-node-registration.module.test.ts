import { EvmLightNodeApi, EvmLightNodeApiError } from '@api/evm-light-node';
import { EvmLightNodeRegistrationModule as Registration } from '@background/evm/evm-light-node-registration.module';
import AccountModule from '@background/hive/modules/account.module';
import MkModule from '@background/hive/modules/mk.module';
import { EvmLightNodeRegistrationResult } from '@popup/evm/interfaces/evm-light-node.interface';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import EncryptUtils from '@popup/hive/utils/encrypt.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import VaultUtils from 'src/utils/vault.utils';

const KEY = LocalStorageKeyEnum.EVM_LIGHT_NODE_REGISTRATION_STATE;
const SALT = LocalStorageKeyEnum.IDENTITY_STORAGE_SALT;
const ADDRESS_A = '0x00000000000000000000000000000000000000aa';
const ADDRESS_B = '0x00000000000000000000000000000000000000bb';
const ADDRESS_C = '0x00000000000000000000000000000000000000cc';
const ADDRESS_D = '0x00000000000000000000000000000000000000dd';
const ADDRESS_E = '0x00000000000000000000000000000000000000ee';
const getAddresses = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    `0x${(index + 1).toString(16).padStart(40, '0')}`,
  );

const getResult = (
  chainId: number,
  address: string,
  registrationStatus: EvmLightNodeRegistrationResult['registrationStatus'] = 'REGISTERED',
  overrides: Partial<EvmLightNodeRegistrationResult> = {},
): EvmLightNodeRegistrationResult => ({
  chainId,
  address,
  registered: registrationStatus === 'REGISTERED',
  created: false,
  alreadyExisted: registrationStatus === 'REGISTERED',
  catchupTriggered: false,
  catchupStatus: null,
  registrationStatus,
  ...overrides,
});

type RequestBody = { addresses: string[]; chainIds: number[]; new: boolean };
const acceptBatch = (body: RequestBody) => ({
  results: body.addresses.flatMap((address) =>
    body.chainIds.map((chainId) => getResult(chainId, address)),
  ),
});

describe('EVM light-node background registration', () => {
  const storage = new Map<string, unknown>();
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  let walletAddresses: string[];
  let chainIds: number[];
  let mk: string | undefined;
  let now: number;

  const readQueue = async () =>
    (await EncryptUtils.decryptToJson(storage.get(KEY) as string, mk!))?.list;

  beforeEach(() => {
    storage.clear();
    EncryptedLocalStorageUtils.clearCache();
    walletAddresses = [ADDRESS_A];
    chainIds = [1];
    mk = 'registration-test-password';
    now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(VaultUtils, 'getValueFromVault').mockImplementation(async () => mk);
    jest.spyOn(ChainUtils, 'getConfiguredPublicEvmChains').mockImplementation(
      async () => chainIds.map((chainId) => ({ chainId: `0x${chainId.toString(16)}` }) as EvmChain),
    );
    jest.spyOn(EvmWalletUtils, 'getAllLocalAddresses').mockImplementation(
      async () => walletAddresses,
    );
    jest.spyOn(chrome.storage.local, 'get').mockImplementation(
      (keys: string[], callback: (values: Record<string, unknown>) => void) =>
        callback(Object.fromEntries(keys.filter((key) => storage.has(key)).map((key) => [key, storage.get(key)]))),
    );
    jest.spyOn(chrome.storage.local, 'set').mockImplementation(
      (items: Record<string, unknown>, callback?: () => void) => {
        Object.entries(items).forEach(([key, value]) => storage.set(key, value));
        callback?.();
      },
    );
    jest.spyOn(chrome.alarms, 'create').mockResolvedValue(undefined);
    jest.spyOn(chrome.alarms, 'clear').mockResolvedValue(true);
    let held: Promise<unknown> = Promise.resolve();
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: <T>(_name: string, callback: () => Promise<T>) => {
          const task = held.then(callback);
          held = task.catch(() => undefined);
          return task;
        },
      },
    });
  });

  afterEach(() => {
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
    else Reflect.deleteProperty(navigator, 'locks');
    jest.restoreAllMocks();
  });

  it('encrypts the queue and resumes a locked startup after unlock', async () => {
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => acceptBatch(body),
    );
    await expect(Registration.reconcile()).resolves.toBe(true);
    const ciphertext = storage.get(KEY);
    expect(EncryptUtils.isEncryptedJsonV2(ciphertext as string)).toBe(true);
    expect(ciphertext).not.toContain(ADDRESS_A);

    const password = mk;
    mk = undefined;
    Registration.initialize();
    await expect(Registration.reconcile()).resolves.toBe(false);
    await Registration.processQueue();
    expect(post).not.toHaveBeenCalled();
    expect(storage.get(KEY)).toBe(ciphertext);

    mk = password;
    Registration.reconcileOnWalletChange();
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(1);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
  });

  it('reads chains and accounts before taking the identity lock', async () => {
    let locked = false;
    let readWhileLocked = false;
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async <T,>(_name: string, callback: () => Promise<T>) => {
          locked = true;
          try {
            return await callback();
          } finally {
            locked = false;
          }
        },
      },
    });
    jest
      .spyOn(ChainUtils, 'getConfiguredPublicEvmChains')
      .mockImplementation(async () => {
        if (locked) readWhileLocked = true;
        return chainIds.map(
          (chainId) => ({ chainId: `0x${chainId.toString(16)}` }) as EvmChain,
        );
      });
    jest.spyOn(EvmWalletUtils, 'getAllLocalAddresses').mockImplementation(async () => {
      if (locked) readWhileLocked = true;
      return walletAddresses;
    });

    await expect(Registration.reconcile()).resolves.toBe(true);
    expect(readWhileLocked).toBe(false);
  });

  it('removes the master password while registration holds the identity lock', async () => {
    let releaseLock = () => {};
    let markEntered = () => {};
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (_name: string, callback: () => Promise<unknown>) => {
          markEntered();
          await new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          return callback();
        },
      },
    });
    const remove = jest
      .spyOn(VaultUtils, 'removeFromVault')
      .mockImplementation(async () => {
        mk = undefined;
        return true;
      });
    const pending = Registration.reconcile();

    try {
      await entered;
      await MkModule.lock();
      expect(remove).toHaveBeenCalledWith(VaultKey.__MK);
      expect(mk).toBeUndefined();
    } finally {
      releaseLock();
    }
    await pending;
  });

  it('leaves the queue untouched if the browser does not expose Web Locks', async () => {
    await Registration.reconcile();
    const ciphertext = storage.get(KEY);
    Reflect.deleteProperty(navigator, 'locks');
    const post = jest.spyOn(EvmLightNodeApi, 'post');

    await expect(Registration.reconcile()).resolves.toBe(false);
    await Registration.processQueue();
    expect(storage.get(KEY)).toBe(ciphertext);
    expect(post).not.toHaveBeenCalled();
  });

  it('re-encrypts queued work on a password change and discards the old response', async () => {
    await Registration.reconcile();
    const initialSalt = storage.get(SALT);
    let respond!: (response: ReturnType<typeof acceptBatch>) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementationOnce(
      () => new Promise((resolve) => {
        respond = resolve;
        markStarted();
      }),
    );
    post.mockImplementation(async (_url, body) => acceptBatch(body));
    const processing = Registration.processQueue();
    await started;

    await EncryptedLocalStorageUtils.reencryptIdentitySettings(mk!, 'new-password');
    expect(storage.get(SALT)).not.toBe(initialSalt);
    await expect(Registration.reconcile()).resolves.toBe(false);
    mk = 'new-password';
    await expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
    respond(acceptBatch({ addresses: [ADDRESS_A], chainIds: [1], new: false }));
    await processing;
    expect(post).toHaveBeenCalledTimes(1);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
    now += 120_000;
    await Registration.processQueue();
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
  });

  it('does not apply an in-flight result to a removed and re-added pair', async () => {
    await Registration.reconcile();
    let respond!: (response: ReturnType<typeof acceptBatch>) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementationOnce(
      () => new Promise((resolve) => {
        respond = resolve;
        markStarted();
      }),
    ).mockResolvedValue({ results: [] });
    const processing = Registration.processQueue();
    await started;
    walletAddresses = [];
    await Registration.reconcile();
    walletAddresses = [ADDRESS_A];
    await Registration.reconcile();
    respond(acceptBatch({ addresses: [ADDRESS_A], chainIds: [1], new: false }));
    await processing;

    expect(post).toHaveBeenCalledTimes(2);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
  });

  it('does not recreate registration state when the wallet is reset during a request', async () => {
    await Registration.reconcile();
    jest.spyOn(chrome.storage.local, 'clear').mockImplementation(async () => {
      storage.clear();
    });
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => {
        await LocalStorageUtils.clearLocalStorage();
        mk = undefined;
        return acceptBatch(body);
      },
    );
    await Registration.processQueue();

    expect(post).toHaveBeenCalledTimes(1);
    expect(storage.has(KEY)).toBe(false);
  });

  it('admits reconciliation messages from separate extension pages and rejects content scripts', async () => {
    const addListener = jest.spyOn(chrome.runtime.onMessage, 'addListener');
    await import('@background/evm/evm-service-worker');
    const listener = addListener.mock.calls.at(-1)![0];
    jest.spyOn(chrome.runtime, 'getURL').mockReturnValue('chrome-extension://keychain/');
    const send = (url: string) =>
      new Promise((resolve) => {
        const handled = listener(
          { command: BackgroundCommand.RECONCILE_EVM_LIGHT_NODE_REGISTRATION },
          { id: chrome.runtime.id, url },
          resolve,
        );
        if (handled !== true) resolve(false);
      });
    const popupReply = send('chrome-extension://keychain/popup.html');
    const dialogReply = send('chrome-extension://keychain/dialog.html');
    walletAddresses = [ADDRESS_A, ADDRESS_B];
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => acceptBatch(body),
    );
    expect(await Promise.all([popupReply, dialogReply])).toEqual([
      { success: true },
      { success: true },
    ]);
    expect(await send('https://example.com/')).toBe(false);
    expect(EncryptUtils.isEncryptedJsonV2(storage.get(KEY) as string)).toBe(true);
    expect(Object.keys((await readQueue())?.entries)).toEqual([
      `1:${ADDRESS_A}`,
      `1:${ADDRESS_B}`,
    ]);
    expect(post).not.toHaveBeenCalled();
    await Promise.all([Registration.processQueue(), Registration.processQueue()]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('requests historical catchup even on the first submission and after an ambiguous result', async () => {
    const post = jest.spyOn(EvmLightNodeApi, 'post')
      .mockRejectedValueOnce(new Error('response was lost'))
      .mockImplementation(async (_url, body) => acceptBatch(body));
    await Registration.reconcile();
    now += 1000; // Activity may have occurred between wallet creation and acceptance.
    await Registration.processQueue();
    expect(post.mock.calls[0][1].new).toBe(false);
    now += 120_000;
    await Registration.processQueue();
    expect(post.mock.calls[1][1].new).toBe(false);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
  });

  it('queues a derived account across every public chain without resubmitting its seed siblings', async () => {
    walletAddresses = [...getAddresses(100), ADDRESS_A];
    chainIds = [1, 137];
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => acceptBatch(body),
    );
    await Registration.reconcile();
    await Registration.processQueue();
    await Registration.processQueue();
    post.mockClear();
    walletAddresses.push(ADDRESS_B);
    await Registration.reconcile();
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({
      chainIds: [1, 137],
      addresses: [ADDRESS_B],
      new: false,
    });
  });

  it('admits one EVM file import across all configured networks before replying', async () => {
    chainIds = [1, 137, 56];
    walletAddresses = [];
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk);
    jest.spyOn(EvmWalletUtils, 'importAccountsFromFileData').mockImplementation(
      async () => {
        walletAddresses = [ADDRESS_B, ADDRESS_C];
        return { hasLedger: false, accounts: [] };
      },
    );
    const reconcile = jest.spyOn(Registration, 'reconcile');
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => acceptBatch(body),
    );
    const reply = jest.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue(undefined);

    await AccountModule.sendBackImportedAccounts('evm-backup');

    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      command: BackgroundCommand.SEND_BACK_IMPORTED_ACCOUNTS,
      value: expect.objectContaining({ success: true, accountType: 'evm' }),
    }));
    expect(Object.keys((await readQueue())?.entries)).toHaveLength(6);
    expect(post).not.toHaveBeenCalled();
    await Registration.processQueue();
    expect(post.mock.calls[0][1]).toEqual({
      chainIds: [1, 137, 56],
      addresses: [ADDRESS_B, ADDRESS_C],
      new: false,
    });
  });

  it('keeps a 200-account import queued across 11 chains and reduces both batch dimensions after 413', async () => {
    walletAddresses = getAddresses(200);
    chainIds = Array.from({ length: 11 }, (_, index) => index + 1);
    await Registration.reconcile();
    expect(Object.keys((await readQueue())?.entries)).toHaveLength(2_200);
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockRejectedValueOnce(
      new EvmLightNodeApiError('register', 413, {
        code: 'REGISTRATION_LIMIT_EXCEEDED',
        limits: { addresses: 2, chains: 3, combinations: 6 },
      }),
    ).mockImplementation(async (_url, body) => acceptBatch(body));

    await Registration.processQueue();

    expect(post).toHaveBeenCalledTimes(5);
    expect(post.mock.calls[0][1].chainIds).toHaveLength(10);
    expect(post.mock.calls[0][1].addresses).toHaveLength(20);
    for (const [, body] of post.mock.calls.slice(1)) {
      expect(body.chainIds.length).toBeLessThanOrEqual(3);
      expect(body.addresses.length).toBeLessThanOrEqual(2);
    }
  });

  it('keeps a 500-account network addition incremental', async () => {
    walletAddresses = getAddresses(500);
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => acceptBatch(body),
    );
    await Registration.reconcile();
    for (let run = 0; run < 5; run++) await Registration.processQueue();
    post.mockClear();
    chainIds = [1, 137];
    await Registration.reconcile();
    expect(Object.values((await readQueue())?.entries).filter(
      (entry) => (entry as { status: string }).status === 'QUEUED',
    )).toHaveLength(500);
    await Registration.processQueue();
    expect(post.mock.calls.every(([, body]) => body.chainIds.join() === '137')).toBe(true);
  });

  it('applies partial 429 results and honors the longer Retry-After across new work and wakes', async () => {
    walletAddresses = getAddresses(21);
    const first = walletAddresses[0];
    const second = walletAddresses[1];
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockRejectedValueOnce(
      new EvmLightNodeApiError('register', 429, {
        code: 'ORIGIN_PENDING_LIMIT',
        retryAfterSeconds: 30,
        results: [
          getResult(1, first, 'REGISTERED'),
          getResult(1, second, 'PENDING'),
        ],
      }, new Date(now + 120_000).toUTCString()),
    ).mockImplementation(async (_url, body) => acceptBatch(body));
    await Registration.reconcile();
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(1);
    const paused = await readQueue();
    expect(paused.retryAt).toBeGreaterThan(now + 110_000);
    expect(paused.entries[`1:${first}`].status).toBe('REGISTERED');
    expect(paused.entries[`1:${second}`].status).toBe('PENDING');
    walletAddresses.push(ADDRESS_C);
    now += 90_000;
    await Registration.reconcile();
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(1);
    expect(chrome.alarms.create).toHaveBeenLastCalledWith(
      'evm-light-node-registration',
      { when: paused.retryAt },
    );
    now += 31_000;
    await Registration.processQueue();
    expect(post.mock.calls.slice(1).flatMap(([, body]) => body.addresses)).toContain(ADDRESS_C);
    expect(post.mock.calls.slice(1).flatMap(([, body]) => body.addresses)).not.toContain(second);
  });

  it('isolates an unknown chain from supported chains and retries it after cooldown', async () => {
    chainIds = [1, 999, 137];
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockImplementation(
      async (_url, body) => {
        if (body.chainIds.includes(999)) {
          throw new EvmLightNodeApiError('register', 400, { code: 'UNKNOWN_CHAIN_ID' });
        }
        return acceptBatch(body);
      },
    );
    await Registration.reconcile();
    await Registration.processQueue();
    expect(post.mock.calls.map(([, body]) => body.chainIds)).toEqual([
      [1, 999, 137], [1], [999], [137],
    ]);
    const paused = await readQueue();
    expect(paused.entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
    expect(paused.entries[`137:${ADDRESS_A}`].status).toBe('REGISTERED');
    expect(paused.entries[`999:${ADDRESS_A}`].status).toBe('QUEUED');
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(4);
    now = paused.chainProbes[999];
    post.mockImplementation(async (_url, body) => acceptBatch(body));
    await Registration.processQueue();
    expect((await readQueue())?.entries[`999:${ADDRESS_A}`].status).toBe('REGISTERED');
  });

  it('applies individual results and keeps missing, unaccepted, and temporarily rejected work', async () => {
    walletAddresses = [ADDRESS_A, ADDRESS_B, ADDRESS_C, ADDRESS_D, ADDRESS_E];
    await Registration.reconcile();
    jest.spyOn(EvmLightNodeApi, 'post').mockResolvedValue({
      results: [
        getResult(1, ADDRESS_A, undefined, { registrationStatus: undefined }),
        getResult(1, ADDRESS_B, 'PENDING'),
        getResult(1, ADDRESS_C, 'REJECTED', { code: 'ADDRESS_NOT_ELIGIBLE' }),
        getResult(1, ADDRESS_D, 'NOT_ACCEPTED', { retryAfterSeconds: 60 }),
        getResult(137, ADDRESS_E),
      ],
    });
    await Registration.processQueue();
    const { entries } = (await readQueue())!;
    expect(entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
    expect(entries[`1:${ADDRESS_B}`].status).toBe('PENDING');
    expect(entries[`1:${ADDRESS_C}`].status).toBe('REJECTED');
    expect(entries[`1:${ADDRESS_D}`].nextAttemptAt).toBe(now + 60_000);
    expect(entries[`1:${ADDRESS_E}`].status).toBe('QUEUED');
  });

  it('handles a single-pair HTTP 422 and later recovers from retry exhaustion', async () => {
    await Registration.reconcile();
    const post = jest.spyOn(EvmLightNodeApi, 'post').mockRejectedValueOnce(
      new EvmLightNodeApiError('register', 422, {
        code: 'REGISTRATION_RETRY_EXHAUSTED',
        retryAfterSeconds: 60,
      }),
    ).mockImplementation(async (_url, body) => acceptBatch(body));
    await Registration.processQueue();
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
    now += 60_000;
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(2);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('REGISTERED');
  });

  it('migrates matching plaintext state on unlock without trusting the legacy submitted-address list', async () => {
    storage.set(LocalStorageKeyEnum.EVM_LIGHT_NODE_REGISTERED_ADDRESSES, { '0x1': [ADDRESS_A, ADDRESS_B] });
    storage.set(KEY, { version: 2, identityScope: 'unscoped', entries: {} });
    await Registration.reconcile();
    const queue = await readQueue();
    expect(queue?.version).toBe(3);
    expect(queue?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
    expect(queue?.entries[`1:${ADDRESS_B}`]).toBeUndefined();
  });

  it.each([false, true])('replaces a legacy plaintext snapshot after unlock (serialized: %s)', async (serialized) => {
    const password = mk;
    const snapshot = { version: 1, entries: { [ADDRESS_B]: true } };
    const legacy = serialized ? JSON.stringify(snapshot) : snapshot;
    storage.set(KEY, legacy);
    mk = undefined;
    await expect(Registration.reconcile()).resolves.toBe(false);
    await Registration.processQueue();
    expect(storage.get(KEY)).toEqual(legacy);

    mk = password;
    await expect(Registration.reconcile()).resolves.toBe(true);
    expect(EncryptUtils.isEncryptedJsonV2(storage.get(KEY) as string)).toBe(true);
    expect(Object.keys((await readQueue())!.entries)).toEqual([`1:${ADDRESS_A}`]);
  });

  it.each([false, true])('keeps inaccessible ciphertext intact (object envelope: %s)', async (objectEnvelope) => {
    await Registration.reconcile();
    const ciphertext = objectEnvelope
      ? JSON.parse(storage.get(KEY) as string)
      : storage.get(KEY);
    storage.set(KEY, ciphertext);
    mk = 'wrong-identity-password';
    const post = jest.spyOn(EvmLightNodeApi, 'post');

    await expect(Registration.reconcile()).resolves.toBe(false);
    await Registration.processQueue();
    expect(storage.get(KEY)).toBe(ciphertext);
    expect(post).not.toHaveBeenCalled();
  });

  it('reconciles a confirmed pair when due and retries an unrecognized success', async () => {
    const post = jest.spyOn(EvmLightNodeApi, 'post')
      .mockResolvedValueOnce({ results: [getResult(1, ADDRESS_A)] })
      .mockResolvedValueOnce({});
    await Registration.reconcile();
    await Registration.processQueue();
    const confirmed = (await readQueue())?.entries[`1:${ADDRESS_A}`];
    now = confirmed.nextAttemptAt - 1;
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(1);

    now++;
    await Registration.processQueue();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].new).toBe(false);
    expect((await readQueue())?.entries[`1:${ADDRESS_A}`].status).toBe('QUEUED');
  });
});
