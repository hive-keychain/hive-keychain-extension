import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { initEvmRequestHandler } from '@background/evm/requests/init';
import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { initHiveRequestHandler } from '@background/hive/requests/init';
import { syncSharedDialogWindow } from '@background/multichain/dialog-coordinator';
import { getDialogWindowId, removeWindow } from '@background/multichain/dialog-lifecycle';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import { PendingRequestAdmission } from '@background/multichain/pending-request-admission';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import { getPendingRequestSource } from '@background/multichain/pending-request.interface';
import { KeychainRequestTypes } from '@interfaces/keychain.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import LocalStorageUtils from 'src/utils/localStorage.utils';

jest.mock('@background/hive/requests/init', () => ({
  initHiveRequestHandler: jest.fn(),
}));
jest.mock('@background/evm/requests/init', () => ({
  initEvmRequestHandler: jest.fn(),
}));
jest.mock('@background/multichain/dialog-coordinator', () => ({
  syncSharedDialogWindow: jest.fn(),
}));
jest.mock('@background/multichain/dialog-lifecycle', () => ({
  getDialogWindowId: jest.fn(),
  removeWindow: jest.fn(),
}));
jest.mock('@background/multichain/document-response.utils', () => ({
  DocumentResponseUtils: { send: jest.fn() },
}));
jest.mock('src/utils/vault.utils', () => ({
  __esModule: true,
  default: { getValueFromVault: jest.fn() },
}));

const hiveKey = LocalStorageKeyEnum.__REQUEST_HANDLER;
const evmKey = LocalStorageKeyEnum.__EVM_REQUEST_HANDLER;
const makeSender = (
  tab: number,
  frameId: number,
  documentId?: string,
): chrome.runtime.MessageSender => ({
  id: chrome.runtime.id,
  url: 'https://example.app/frame',
  tab: { id: tab } as chrome.tabs.Tab,
  frameId,
  documentId,
});

const requestHive = (
  sender: chrome.runtime.MessageSender,
  documentIdentity: string,
  lifecycleId: string | undefined,
  id: number,
) =>
  new HiveRequestsHandler().sendRequest(sender, {
    request: {
      type: KeychainRequestTypes.transfer,
      request_id: id,
      username: 'alice',
      to: 'bob',
      amount: '1.000',
      currency: 'HIVE',
      memo: '',
    },
    request_id: id,
    domain: 'example.app',
    documentIdentity,
    lifecycleId,
  });

const requestEvm = (
  sender: chrome.runtime.MessageSender,
  documentIdentity: string,
  lifecycleId: string | undefined,
  id: number,
) =>
  new EvmRequestHandler().sendRequest(sender, {
    command: BackgroundCommand.SEND_EVM_REQUEST,
    request: { method: EvmRequestMethod.GET_CHAIN, request_id: id, params: [] },
    dappInfo: { origin: 'https://example.app', domain: 'example.app', protocol: 'https:', logo: '' },
    request_id: id,
    documentIdentity,
    lifecycleId,
  });

const waitForCleanup = () => PendingRequestAdmission.enqueue(async () => {});

describe('pending request document lifecycle', () => {
  const storage = new Map<string, { requestsData: { request_id: number }[] }>();
  let onConnect: (port: chrome.runtime.Port) => void;
  let onTabRemoved: (tab: number) => void;
  let releaseStartup: () => void;
  const openPorts: { disconnect: () => void }[] = [];
  const readIds = (key: string) => storage.get(key)?.requestsData.map((r) => r.request_id) ?? [];

  const connect = (
    sender: chrome.runtime.MessageSender,
    documentIdentity: string,
    name = DOCUMENT_LIFECYCLE_PORT_NAME,
  ) => {
    const onMessage = jest.fn();
    const onDisconnect = jest.fn();
    const postMessage = jest.fn();
    const port = {
      name,
      sender,
      onDisconnect: { addListener: onDisconnect },
      onMessage: { addListener: onMessage, removeListener: jest.fn() },
      postMessage,
      // A background-initiated disconnect leaves the receiving event delayed.
      disconnect: jest.fn(),
    };
    onConnect(port as unknown as chrome.runtime.Port);
    onMessage.mock.calls[0]?.[0]({ documentIdentity, origin: 'https://forged.app', frameId: 99 });
    const disconnect = () => onDisconnect.mock.calls[0]?.[0]();
    openPorts.push({ disconnect });
    return {
      port,
      disconnect,
      lifecycleId: postMessage.mock.calls[0]?.[0].lifecycleId as string | undefined,
    };
  };

  beforeAll(() => {
    jest.mocked(getDialogWindowId).mockResolvedValue(13);
    jest.spyOn(chrome.runtime.onConnect, 'addListener').mockImplementation((listener) => {
      onConnect = listener;
    });
    jest.spyOn(chrome.tabs.onRemoved, 'addListener').mockImplementation((listener) => {
      onTabRemoved = (tab) => listener(tab, { windowId: 1, isWindowClosing: false });
    });
    jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockImplementation(async (key) => storage.get(key));
    jest.spyOn(LocalStorageUtils, 'saveValueInLocalStorage').mockImplementation(async (key, value) => {
      storage.set(key, value);
    });
    const startupPaused = new Promise<void>((resolve) => { releaseStartup = resolve; });
    jest.mocked(LocalStorageUtils.getValueFromLocalStorage).mockImplementationOnce(async (key) => {
      await startupPaused;
      return storage.get(key);
    });
    const source = getPendingRequestSource(makeSender(11, 0), 'surviving-document', 'old-worker')!;
    storage.set(hiveKey, { requestsData: [{ request_id: 1, source }] } as never);
    storage.set(evmKey, { requestsData: [{
      request_id: 2,
      request: { method: EvmRequestMethod.CALL },
      dappInfo: { requestSource: source },
    }] } as never);
    PendingRequestLifecycle.register();
  });

  afterEach(async () => {
    for (const port of openPorts.splice(0)) port.disconnect();
    await waitForCleanup();
    storage.clear();
    jest.clearAllMocks();
  });

  it('purges a previous worker’s queue without replay and admits the surviving document after startup', async () => {
    const sender = makeSender(11, 0);
    const connection = connect(sender, 'surviving-document');
    expect(connection.lifecycleId).toBeTruthy();
    const admitted = requestEvm(sender, 'surviving-document', connection.lifecycleId, 2);
    expect(PendingRequestLifecycle.isCurrent(getPendingRequestSource(sender, 'surviving-document', 'old-worker')!)).toBe(false);
    expect(initEvmRequestHandler).not.toHaveBeenCalled();
    releaseStartup();
    await admitted;

    expect(readIds(hiveKey)).toEqual([]);
    expect(readIds(evmKey)).toEqual([2]);
    expect(initHiveRequestHandler).not.toHaveBeenCalled();
    expect(initEvmRequestHandler).toHaveBeenCalledTimes(1);
    expect(removeWindow).toHaveBeenCalledWith(13);
    expect(DocumentResponseUtils.send).toHaveBeenCalledTimes(2);
  });

  it('validates browser sender metadata and ignores the subscription port', async () => {
    const sender = makeSender(13, 2, 'native-document');
    const valid = connect(sender, 'isolated');
    expect(PendingRequestLifecycle.isCurrent(getPendingRequestSource(sender, 'isolated', valid.lifecycleId)!)).toBe(true);
    for (const changed of [
      { ...sender, frameId: 99 },
      { ...sender, url: 'https://forged.app' },
      { ...sender, documentId: 'replacement' },
      makeSender(14, 2, 'native-document'),
    ]) {
      expect(PendingRequestLifecycle.isCurrent(getPendingRequestSource(changed, 'isolated', valid.lifecycleId)!)).toBe(false);
    }
    await requestHive(sender, 'isolated', undefined, 1);
    await requestEvm(sender, 'another-context', valid.lifecycleId, 2);
    expect(readIds(hiveKey)).toEqual([]);
    expect(readIds(evmKey)).toEqual([]);
    expect(connect({ ...sender, id: 'another-extension' }, 'isolated').port.disconnect).toHaveBeenCalled();
    expect(connect(sender, '').port.disconnect).toHaveBeenCalled();
    const subscription = connect(sender, 'isolated', 'evm-subscription');
    expect(subscription.port.onMessage.addListener).not.toHaveBeenCalled();
    expect(subscription.port.disconnect).not.toHaveBeenCalled();
  });

  it('removes every request from the exact frame context and synchronizes both queues once', async () => {
    const sender = makeSender(21, 2, 'frame-a');
    const hive = connect(sender, 'hive');
    const evm = connect(sender, 'evm');
    const otherFrame = makeSender(21, 3, 'frame-b');
    const other = connect(otherFrame, 'other');
    await Promise.all([
      requestHive(sender, 'hive', hive.lifecycleId, 1),
      requestHive(sender, 'hive', hive.lifecycleId, 2),
      requestEvm(sender, 'evm', evm.lifecycleId, 3),
      requestHive(otherFrame, 'other', other.lifecycleId, 4),
    ]);

    hive.disconnect();
    await waitForCleanup();
    expect(readIds(hiveKey)).toEqual([4]);
    expect(readIds(evmKey)).toEqual([3]);
    expect(syncSharedDialogWindow).toHaveBeenCalledTimes(1);

    onTabRemoved(21);
    await waitForCleanup();
    expect(readIds(hiveKey)).toEqual([]);
    expect(readIds(evmKey)).toEqual([]);
    expect(syncSharedDialogWindow).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('retains a new request when an older port disconnects, same document %s', async (sameDocument) => {
    const oldSender = makeSender(31, 0, 'old-native');
    const old = connect(oldSender, 'old-isolated');
    await requestEvm(oldSender, 'old-isolated', old.lifecycleId, 1);

    const sender = sameDocument ? oldSender : makeSender(31, 0, 'new-native');
    const documentIdentity = sameDocument ? 'old-isolated' : 'new-isolated';
    const next = connect(sender, documentIdentity);
    expect(next.lifecycleId).not.toBe(old.lifecycleId);
    await requestEvm(sender, documentIdentity, next.lifecycleId, 1);
    old.disconnect();
    await waitForCleanup();
    expect(readIds(evmKey)).toEqual([1]);
    expect(storage.get(evmKey)?.requestsData[0]).toMatchObject({
      dappInfo: { requestSource: { lifecycleId: next.lifecycleId } },
    });
    const handler = await EvmRequestHandler.getFromLocalStorage();
    expect(handler.getRequestDataByLocator({
      ...getPendingRequestSource(oldSender, 'old-isolated', old.lifecycleId)!,
      requestId: 1,
    })).toBeUndefined();
  });

  it('cancels admission when a port disconnects before the queue reaches it', async () => {
    const sender = makeSender(41, 0);
    const connection = connect(sender, 'hive');
    const admission = requestHive(sender, 'hive', connection.lifecycleId, 1);
    connection.disconnect();
    await admission;
    await waitForCleanup();
    expect(readIds(hiveKey)).toEqual([]);
    expect(initHiveRequestHandler).not.toHaveBeenCalled();
  });

  it('removes the persisted entry when a port disconnects during the storage write', async () => {
    const sender = makeSender(51, 0);
    const old = connect(sender, 'restored');
    let finishWrite!: () => void;
    const writing = new Promise<void>((resolve) => {
      jest.mocked(LocalStorageUtils.saveValueInLocalStorage).mockImplementationOnce(
        async (key, value) => {
          resolve();
          await new Promise<void>((finish) => { finishWrite = finish; });
          storage.set(key, value);
        },
      );
    });
    const admission = requestHive(sender, 'restored', old.lifecycleId, 1);
    await writing;
    old.disconnect();
    const restored = connect(sender, 'restored');
    const newAdmission = requestHive(sender, 'restored', restored.lifecycleId, 1);
    finishWrite();
    await Promise.all([admission, newAdmission]);

    expect(initHiveRequestHandler).toHaveBeenCalledTimes(1);
    expect(readIds(hiveKey)).toEqual([1]);
    expect(storage.get(hiveKey)?.requestsData[0]).toMatchObject({
      source: { lifecycleId: restored.lifecycleId },
    });
  });
});
