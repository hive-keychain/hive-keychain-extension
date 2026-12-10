import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';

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
    getLifecycleId: () => port.postMessage.mock.calls[0][0].lifecycleId as string,
    acknowledge: () => onMessage.mock.calls[0][0]({
      lifecycleId: port.postMessage.mock.calls[0][0].lifecycleId,
    }),
    disconnect: () => onDisconnect.mock.calls[0][0](),
  };
};

describe('content-script document lifecycle', () => {
  let lifecycle: import('src/content-scripts/document-lifecycle.utils').DocumentLifecycle;
  let connect: jest.SpiedFunction<typeof chrome.runtime.connect>;
  let listeners: Record<string, (event: Partial<PageTransitionEvent>) => void>;
  let recover: (identity: string, lifecycleId: string, challenge: string) => void;

  beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    listeners = {};
    const addListener = jest.spyOn(window, 'addEventListener').mockImplementation(
      (type, listener) => { listeners[type] = listener as typeof listeners[string]; },
    );
    connect = jest.spyOn(chrome.runtime, 'connect');
    connect.mockReset();
    const registration = jest.spyOn(chrome.runtime.onMessage, 'addListener');
    const listenerIndex = registration.mock.calls.length;
    const { createDocumentLifecycle } = await import('src/content-scripts/document-lifecycle.utils');
    lifecycle = createDocumentLifecycle('isolated-document');
    const listener = registration.mock.calls[listenerIndex][0];
    recover = (documentIdentity, lifecycleId, value) => listener(
      { command: BackgroundCommand.RECOVER_DOCUMENT_APPROVALS, documentIdentity, lifecycleId, value },
      { id: chrome.runtime.id },
      jest.fn(),
    );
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
      lifecycleId: expect.any(String),
    });
    connection.acknowledge();
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    const id = connection.getLifecycleId();
    expect(send.mock.calls).toEqual([[id], [id]]);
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
    original.acknowledge();
    await expect(first).resolves.toBe(false);
    await expect(lifecycle.sendWithConnection(send)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();

    listeners.pageshow({ isTrusted: true, persisted: true });
    recover('isolated-document', original.getLifecycleId(), 'old-challenge');
    expect(connect).toHaveBeenCalledTimes(1);
    const next = lifecycle.sendWithConnection(send);
    original.disconnect();
    restored.acknowledge();
    await expect(next).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith(restored.getLifecycleId());
    expect(restored.getLifecycleId()).not.toBe(original.getLifecycleId());
    expect(original.port.postMessage).toHaveBeenLastCalledWith({ departed: true });
  });

  it('resumes the same lifecycle across transport loss without replaying requests', async () => {
    const original = createPort();
    const resumed = createPort();
    connect.mockReturnValueOnce(original.port as unknown as chrome.runtime.Port)
      .mockReturnValueOnce(resumed.port as unknown as chrome.runtime.Port);
    const send = jest.fn();
    const request = lifecycle.sendWithConnection(send);
    original.acknowledge();
    await request;
    const id = original.getLifecycleId();
    original.disconnect();
    recover('wrong-bridge', id, 'challenge');
    recover('isolated-document', 'wrong-lifecycle', 'challenge');
    expect(connect).toHaveBeenCalledTimes(1);

    recover('isolated-document', id, 'challenge');
    expect(resumed.port.postMessage).toHaveBeenCalledWith({
      documentIdentity: 'isolated-document', lifecycleId: id, challenge: 'challenge',
    });
    resumed.acknowledge();
    expect(send).toHaveBeenCalledTimes(1);
    await expect(lifecycle.sendWithConnection(send)).resolves.toBe(true);
    expect(send.mock.calls).toEqual([[id], [id]]);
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
