import MkModule from '@background/hive/modules/mk.module';
import Logger from 'src/utils/logger.utils';

describe('hive service worker last-window lock', () => {
  const originalOffscreen = chrome.offscreen;

  afterEach(() => {
    (chrome as any).offscreen = originalOffscreen;
    jest.restoreAllMocks();
  });

  const lastWindowListener = async () => {
    await import('@background/hive/hive-service-worker');
    const event = chrome.windows.onRemoved as typeof chrome.windows.onRemoved & {
      getListeners?: () => Set<() => void>;
    };
    const listener = [...(event.getListeners?.() ?? [])].find((candidate) =>
      candidate.toString().includes('hasDocument'),
    );
    if (!listener) {
      throw new Error('last-window lock listener was not registered');
    }
    return listener;
  };

  const runRemoved = async (
    listener: () => void,
    windows: chrome.windows.Window[],
    hasDocument: boolean,
  ) => {
    const hasDocumentMock = jest.fn().mockResolvedValue(hasDocument);
    (chrome as any).offscreen = { hasDocument: hasDocumentMock };
    let pending: Promise<unknown> = Promise.resolve();
    jest.spyOn(chrome.windows, 'getAll').mockImplementation(((callback: (
      windows: chrome.windows.Window[],
    ) => void) => {
      pending = Promise.resolve(callback(windows));
    }) as typeof chrome.windows.getAll);
    listener();
    await pending;
    return hasDocumentMock;
  };

  it('locks through MkModule when the last window closes and the vault document exists', async () => {
    const listener = await lastWindowListener();
    const lock = jest.spyOn(MkModule, 'lock').mockResolvedValue(undefined);

    await runRemoved(listener, [], true);

    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('does not lock while another browser window is open', async () => {
    const listener = await lastWindowListener();
    const lock = jest.spyOn(MkModule, 'lock').mockResolvedValue(undefined);

    const hasDocument = await runRemoved(
      listener,
      [{ id: 2 } as chrome.windows.Window],
      true,
    );

    expect(lock).not.toHaveBeenCalled();
    expect(hasDocument).not.toHaveBeenCalled();
  });

  it('does not lock when the offscreen vault document is absent', async () => {
    const listener = await lastWindowListener();
    const lock = jest.spyOn(MkModule, 'lock').mockResolvedValue(undefined);

    await runRemoved(listener, [], false);

    expect(lock).not.toHaveBeenCalled();
  });

  it('logs a failed lock instead of leaving the removal unhandled', async () => {
    const listener = await lastWindowListener();
    const error = new Error('Unable to lock the wallet');
    jest.spyOn(MkModule, 'lock').mockRejectedValue(error);
    const logged = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);

    await runRemoved(listener, [], true);

    expect(logged).toHaveBeenCalledWith('Unable to lock the wallet', error);
  });
});
