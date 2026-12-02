import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';

const createPort = () => {
  const onMessage = jest.fn();
  const onDisconnect = jest.fn();
  const port = {
    postMessage: jest.fn(),
    onMessage: { addListener: onMessage },
    onDisconnect: { addListener: onDisconnect },
    disconnect: jest.fn(),
  };
  return {
    port,
    acknowledge: (lifecycleId: string) => onMessage.mock.calls[0][0]({ lifecycleId }),
    disconnect: () => onDisconnect.mock.calls[0][0](),
  };
};

describe('content-script document lifecycle', () => {
  let lifecycle: import('src/content-scripts/document-lifecycle.utils').DocumentLifecycle;
  let connect: jest.SpiedFunction<typeof chrome.runtime.connect>;
  let listeners: Record<string, (event: Partial<PageTransitionEvent>) => void>;

  beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    listeners = {};
    const addListener = jest.spyOn(window, 'addEventListener').mockImplementation(
      (type, listener) => { listeners[type] = listener as typeof listeners[string]; },
    );
    connect = jest.spyOn(chrome.runtime, 'connect');
    connect.mockReset();
    const { createDocumentLifecycle } = await import('src/content-scripts/document-lifecycle.utils');
    lifecycle = createDocumentLifecycle('isolated-document');
    addListener.mockRestore();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('connects lazily, waits for registration, and reuses the same port across requests', async () => {
    const connection = createPort();
    connect.mockReturnValue(connection.port as unknown as chrome.runtime.Port);
    const send = jest.fn();
    expect(connect).not.toHaveBeenCalled();
    const first = lifecycle.sendWithConnection(send);
    const second = lifecycle.sendWithConnection(send);
    expect(send).not.toHaveBeenCalled();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith({ name: DOCUMENT_LIFECYCLE_PORT_NAME });
    expect(connection.port.postMessage).toHaveBeenCalledWith({
      documentIdentity: 'isolated-document',
    });
    connection.acknowledge('connection-a');
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(send.mock.calls).toEqual([['connection-a'], ['connection-a']]);
  });

  it('abandons the old connection on trusted pagehide and reconnects lazily after BFCache restore', async () => {
    const original = createPort();
    const restored = createPort();
    connect.mockReturnValueOnce(original.port as unknown as chrome.runtime.Port)
      .mockReturnValueOnce(restored.port as unknown as chrome.runtime.Port);
    const send = jest.fn();
    const first = lifecycle.sendWithConnection(send);
    listeners.pagehide({ isTrusted: false, persisted: true });
    expect(original.port.disconnect).not.toHaveBeenCalled();
    listeners.pagehide({ isTrusted: true, persisted: true });
    original.acknowledge('connection-a');
    await expect(first).resolves.toBe(false);
    await expect(lifecycle.sendWithConnection(send)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();

    listeners.pageshow({ isTrusted: true, persisted: true });
    expect(connect).toHaveBeenCalledTimes(1);
    const next = lifecycle.sendWithConnection(send);
    original.disconnect();
    restored.acknowledge('connection-b');
    await expect(next).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith('connection-b');
    expect(restored.port.postMessage.mock.calls).toEqual(original.port.postMessage.mock.calls);
  });

  it('retries registration only on a subsequent request after disconnect or timeout', async () => {
    const broken = createPort();
    const unresponsive = createPort();
    connect.mockReturnValueOnce(broken.port as unknown as chrome.runtime.Port)
      .mockReturnValueOnce(unresponsive.port as unknown as chrome.runtime.Port);
    const send = jest.fn();
    const first = lifecycle.sendWithConnection(send);
    broken.disconnect();
    await expect(first).resolves.toBe(false);
    expect(connect).toHaveBeenCalledTimes(1);
    const next = lifecycle.sendWithConnection(send);
    jest.runOnlyPendingTimers();
    await expect(next).resolves.toBe(false);
    expect(unresponsive.port.disconnect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
  });
});
