import { onRemoveEvm } from '@background/evm/evm-dialog-lifecycle';
import { onRemoveHive } from '@background/hive/hive-dialog-lifecycle';
import MkModule from '@background/hive/modules/mk.module';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';

var mockWaitUntilDialogIsReady = jest.fn();
var mockGetValueFromLocalStorage = jest.fn();
var mockSaveValueInLocalStorage = jest.fn();
const dialogUrl = 'chrome-extension://keychain/dialog.html';

jest.mock('@background/utils/window.utils', () => {
  mockWaitUntilDialogIsReady = jest.fn(async () => true);
  return {
    waitUntilDialogIsReady: (...args: any[]) =>
      mockWaitUntilDialogIsReady(...args),
  };
});

jest.mock('src/utils/localStorage.utils', () => {
  mockGetValueFromLocalStorage = jest.fn();
  mockSaveValueInLocalStorage = jest.fn();
  return {
    __esModule: true,
    default: {
      getValueFromLocalStorage: (...args: any[]) =>
        mockGetValueFromLocalStorage(...args),
      removeFromLocalStorage: jest.fn(),
      saveValueInLocalStorage: (...args: any[]) =>
        mockSaveValueInLocalStorage(...args),
    },
  };
});

jest.mock('@background/evm/evm-dialog-lifecycle', () => ({
  onRemoveEvm: jest.fn(),
}));

jest.mock('@background/hive/hive-dialog-lifecycle', () => ({
  onRemoveHive: jest.fn(),
}));

jest.mock('@background/multichain/pending-request-lifecycle', () => ({
  PendingRequestLifecycle: {
    ready: jest.fn(async () => undefined),
  },
}));

describe('multichain dialog lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWaitUntilDialogIsReady.mockResolvedValue(true);
    jest.spyOn(chrome.runtime, 'getURL').mockImplementation(
      (path) => `chrome-extension://keychain/${path}`,
    );
    jest.spyOn(chrome.windows, 'get').mockImplementation(
      (id, _options, callback) => {
        callback({ id, type: 'popup', tabs: [{ url: dialogUrl } as chrome.tabs.Tab] });
      },
    );
    jest.spyOn(chrome.windows, 'create').mockImplementation(
      (_options, callback) => {
        callback?.({ id: 456 });
      },
    );
    jest.spyOn(chrome.windows, 'remove').mockImplementation((_id, callback) => {
      callback?.();
    });
    jest.spyOn(chrome.windows, 'getCurrent').mockImplementation((callback) => {
      callback({ id: 1, left: 0, top: 0, width: 1280 } as chrome.windows.Window);
    });
    jest.spyOn(chrome.windows, 'update').mockImplementation(
      (
        _windowId,
        _updateInfo,
        callback?: (window: chrome.windows.Window) => void,
      ) => {
        callback?.({ id: 123 } as chrome.windows.Window);
      },
    );
  });

  it('uses a short READY retry interval before sending dialog data', async () => {
    const { createOrUpdateDialog } = await import(
      '@background/multichain/dialog-lifecycle'
    );
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    const callback = jest.fn();

    await createOrUpdateDialog(callback);

    expect(mockGetValueFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    expect(chrome.windows.get).toHaveBeenCalledWith(
      123, { populate: true }, expect.any(Function),
    );
    expect(chrome.windows.update).toHaveBeenCalledWith(
      123, expect.objectContaining({ focused: true }), expect.any(Function),
    );
    expect(mockWaitUntilDialogIsReady).toHaveBeenCalledWith(
      25,
      DialogCommand.READY,
      callback,
      expect.any(Function),
      false,
      5_000,
    );
  });

  it('reuses an existing approval window without a focus request during recovery', async () => {
    const { createOrUpdateDialog } = await import(
      '@background/multichain/dialog-lifecycle'
    );
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    const callback = jest.fn();

    await createOrUpdateDialog(callback, undefined, 'dialog.html', 600, {
      focus: false,
    });

    expect(chrome.windows.get).toHaveBeenCalledWith(
      123, { populate: true }, expect.any(Function),
    );
    expect(chrome.windows.update).not.toHaveBeenCalled();
    expect(mockWaitUntilDialogIsReady).toHaveBeenCalledWith(
      25,
      DialogCommand.READY,
      callback,
      expect.any(Function),
      true,
      5_000,
    );
  });

  it('cancels approvals when the saved window closed while the worker was unavailable', async () => {
    const { createOrUpdateDialog } = await import(
      '@background/multichain/dialog-lifecycle'
    );
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    jest.mocked(chrome.windows.get).mockImplementationOnce((_id, _options, callback) => {
      callback({});
    });

    await createOrUpdateDialog(jest.fn(), undefined, 'dialog.html', 600, {
      focus: false,
    });

    expect(onRemoveEvm).toHaveBeenCalledWith(123);
    expect(onRemoveHive).toHaveBeenCalledWith(123);
    expect(LocalStorageUtils.removeFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    expect(chrome.windows.create).not.toHaveBeenCalled();
    expect(mockWaitUntilDialogIsReady).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', {}],
    ['a different popup', {
      id: 123,
      type: 'popup',
      tabs: [{ url: 'https://example.com/' } as chrome.tabs.Tab],
    }],
    ['the legacy wallet picker', {
      id: 123,
      type: 'popup',
      tabs: [{ url: `${dialogUrl}?legacyWalletPicker=abc` } as chrome.tabs.Tab],
    }],
  ] as [string, chrome.windows.Window][])('opens a new dialog for a fresh request when the saved window is %s', async (_description, savedWindow) => {
    const { createOrUpdateDialog } = await import(
      '@background/multichain/dialog-lifecycle'
    );
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    jest.mocked(chrome.windows.get).mockImplementationOnce((_id, _options, callback) => {
      callback(savedWindow);
    });
    const dispatch = jest.fn();
    mockWaitUntilDialogIsReady.mockImplementationOnce(async (_ms, _command, ready) => {
      ready();
      return true;
    });

    await createOrUpdateDialog(dispatch);

    expect(LocalStorageUtils.removeFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    expect(mockSaveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID, 456,
    );
    expect(chrome.windows.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: dialogUrl }),
      expect.any(Function),
    );
    expect(chrome.windows.update).not.toHaveBeenCalledWith(123, expect.anything(), expect.anything());
    expect(chrome.windows.remove).not.toHaveBeenCalled();
    expect(onRemoveHive).not.toHaveBeenCalled();
    expect(onRemoveEvm).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('clears a stale saved id without closing the unrelated window during cleanup', async () => {
    const { removeWindow } = await import('@background/multichain/dialog-lifecycle');
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    jest.mocked(chrome.windows.get).mockImplementationOnce((id, _options, callback) => {
      callback({ id, type: 'normal' });
    });

    await removeWindow(123);

    expect(LocalStorageUtils.removeFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    expect(chrome.windows.remove).not.toHaveBeenCalled();
  });

  it('cancels approvals and closes a confirmation window that fails to initialize', async () => {
    const { createOrUpdateDialog, getDialogWindowId } = await import(
      '@background/multichain/dialog-lifecycle'
    );
    mockGetValueFromLocalStorage.mockResolvedValue(123);
    mockWaitUntilDialogIsReady.mockResolvedValueOnce(false);
    const callback = jest.fn();

    await createOrUpdateDialog(callback, undefined, 'dialog.html', 600, {
      focus: false,
    });
    await getDialogWindowId();

    expect(onRemoveEvm).toHaveBeenCalledWith(123);
    expect(onRemoveHive).toHaveBeenCalledWith(123);
    expect(chrome.windows.remove).toHaveBeenCalledWith(123, expect.any(Function));
    expect(callback).not.toHaveBeenCalled();
  });

  it('stops sending READY messages after the deadline without a response', async () => {
    const { waitUntilDialogIsReady } = jest.requireActual<
      typeof import('@background/utils/window.utils')
    >('@background/utils/window.utils');
    jest.useFakeTimers();
    try {
      const callback = jest.fn();
      const waiting = waitUntilDialogIsReady(
        25, DialogCommand.READY, callback, () => true, true, 100,
      );

      await jest.advanceTimersByTimeAsync(100);
      await expect(waiting).resolves.toBe(false);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(4);
      expect(callback).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  const lastWindowListener = async () => {
    await import('@background/multichain/dialog-lifecycle');
    const event = chrome.windows.onRemoved as typeof chrome.windows.onRemoved & {
      getListeners?: () => Set<(windowId: number) => Promise<void>>;
    };
    const listener = [...(event.getListeners?.() ?? [])].find((candidate) =>
      candidate.toString().includes('default.lock()'),
    );
    if (!listener) {
      throw new Error('last-window lock listener was not registered');
    }
    return listener;
  };

  it('locks through MkModule when the last browser window closes', async () => {
    const listener = await lastWindowListener();
    const lock = jest.spyOn(MkModule, 'lock').mockResolvedValue(undefined);
    const getAll = jest
      .spyOn(chrome.windows, 'getAll')
      .mockImplementation((callback: any) => {
        callback([]);
      });
    try {
      await listener(4);
      expect(lock).toHaveBeenCalledTimes(1);
    } finally {
      lock.mockRestore();
      getAll.mockRestore();
    }
  });

  it('does not lock while another browser window is open', async () => {
    const listener = await lastWindowListener();
    const lock = jest.spyOn(MkModule, 'lock').mockResolvedValue(undefined);
    const getAll = jest
      .spyOn(chrome.windows, 'getAll')
      .mockImplementation((callback: any) => {
        callback([{ id: 1 }]);
      });
    try {
      await listener(4);
      expect(lock).not.toHaveBeenCalled();
    } finally {
      lock.mockRestore();
      getAll.mockRestore();
    }
  });

  it('logs a failed last-window lock', async () => {
    const listener = await lastWindowListener();
    const error = new Error('Unable to lock the wallet');
    const lock = jest.spyOn(MkModule, 'lock').mockRejectedValue(error);
    const logged = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    const getAll = jest
      .spyOn(chrome.windows, 'getAll')
      .mockImplementation((callback: any) => {
        callback([]);
      });
    try {
      await listener(4);
      await Promise.resolve();
      expect(logged).toHaveBeenCalledWith('Unable to lock the wallet', error);
    } finally {
      lock.mockRestore();
      logged.mockRestore();
      getAll.mockRestore();
    }
  });
});
