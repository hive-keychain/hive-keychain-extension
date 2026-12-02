import { onRemoveEvm } from '@background/evm/evm-dialog-lifecycle';
import { onRemoveHive } from '@background/hive/hive-dialog-lifecycle';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import LocalStorageUtils from 'src/utils/localStorage.utils';

var mockWaitUntilDialogIsReady = jest.fn();
var mockGetValueFromLocalStorage = jest.fn();
var mockSaveValueInLocalStorage = jest.fn();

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

describe('multichain dialog lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWaitUntilDialogIsReady.mockResolvedValue(true);
    jest.spyOn(chrome.windows, 'get').mockImplementation((id, callback) => {
      callback({ id });
    });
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
    expect(mockSaveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
      123,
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

    expect(chrome.windows.get).toHaveBeenCalledWith(123, expect.any(Function));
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
    jest.mocked(chrome.windows.get).mockImplementationOnce((_id, callback) => {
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
});
