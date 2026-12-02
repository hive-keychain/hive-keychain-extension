import { onRemoveEvm } from '@background/evm/evm-dialog-lifecycle';
import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { onRemoveHive } from '@background/hive/hive-dialog-lifecycle';
import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { waitUntilDialogIsReady } from '@background/utils/window.utils';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import Logger from 'src/utils/logger.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import VaultUtils from 'src/utils/vault.utils';

const DIALOG_WIDTH = 435;
const DIALOG_READY_RETRY_MS = 25;
let dialogWindowActions: Promise<void> = Promise.resolve();
let readyDialogWindowId: number | undefined;

const enqueueDialogWindowAction = (action: () => Promise<void>) => {
  const result = dialogWindowActions.then(action);
  dialogWindowActions = result.catch(() => undefined);
  return result;
};

const getCurrentWindow = () =>
  new Promise<chrome.windows.Window>((resolve) => {
    chrome.windows.getCurrent((window) => resolve(window));
  });

const waitForDialogReady = (windowId: number, callback: () => void) => {
  readyDialogWindowId = windowId;
  void waitUntilDialogIsReady(
    DIALOG_READY_RETRY_MS,
    DialogCommand.READY,
    callback,
    () => readyDialogWindowId === windowId,
  );
};

const saveDialogWindowId = async (windowId?: number) => {
  if (windowId === undefined) {
    await LocalStorageUtils.removeFromLocalStorage(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    return;
  }

  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    windowId,
  );
};

export const clearDialogWindowId = async () => {
  await LocalStorageUtils.removeFromLocalStorage(
    LocalStorageKeyEnum.DIALOG_WINDOW_ID,
  );
};

const readDialogWindowId = () =>
  LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.DIALOG_WINDOW_ID,
  );

export const getDialogWindowId = async () => {
  await dialogWindowActions;
  return readDialogWindowId();
};

export type CreateOrUpdateDialogOptions = {
  /** When false, skip chrome.windows.update so the dialog does not steal focus (e.g. queue-only refresh). */
  focus?: boolean;
};

const updateExistingDialog = async (
  windowId: number,
  height: number,
  focus: boolean,
) => {
  const currentWindow = await getCurrentWindow();

  return new Promise<void>((resolve, reject) => {
    chrome.windows.update(
      windowId,
      {
        focused: focus,
        height,
        width: DIALOG_WIDTH,
        left: currentWindow.width! - DIALOG_WIDTH + currentWindow.left!,
        top: currentWindow.top,
      } as chrome.windows.UpdateInfo,
      (window) => {
        if (chrome.runtime.lastError || !window) {
          reject(chrome.runtime.lastError);
          return;
        }
        resolve();
      },
    );
  });
};

export const createOrUpdateDialog = (
  callback: () => void,
  requestHandler?: HiveRequestsHandler | EvmRequestHandler,
  popupHtml = 'dialog.html',
  height = 600,
  options?: CreateOrUpdateDialogOptions,
) =>
  enqueueDialogWindowAction(async () => {
    const focus = options?.focus !== false;
    const windowId = await readDialogWindowId();

    if (windowId) {
      try {
        if (focus) {
          await updateExistingDialog(windowId, height, true);
        }
        requestHandler?.setWindowId(windowId);
        await saveDialogWindowId(windowId);
        waitForDialogReady(windowId, callback);
        return;
      } catch (error) {
        Logger.error('error in update window', error);
      }
    }

    await createDialog(callback, requestHandler, popupHtml, height);
  });

const createDialog = async (
  callback: () => void,
  requestHandler?: HiveRequestsHandler | EvmRequestHandler,
  popupHtml = 'dialog.html',
  height = 600,
) => {
  const currentWindow = await getCurrentWindow();

  const windowId = await new Promise<number | undefined>((resolve) => {
    chrome.windows.create(
      {
        url: chrome.runtime.getURL(popupHtml),
        type: 'popup',
        height,
        width: DIALOG_WIDTH,
        left: currentWindow.width! - DIALOG_WIDTH + currentWindow.left!,
        top: currentWindow.top,
        focused: false,
      },
      (window) => {
        void chrome.runtime.lastError;
        resolve(window?.id);
      },
    );
  });
  if (!windowId) return;

  await new Promise<void>((resolve) => {
    chrome.windows.update(
      windowId,
      {
        height,
        width: DIALOG_WIDTH,
        top: currentWindow.top,
        left: currentWindow.width! - DIALOG_WIDTH + currentWindow.left!,
      },
      () => {
        void chrome.runtime.lastError;
        resolve();
      },
    );
  });
  requestHandler?.setWindowId(windowId);
  await saveDialogWindowId(windowId);
  waitForDialogReady(windowId, callback);
};

/* istanbul ignore next */
export const removeWindow = (windowId: number) =>
  enqueueDialogWindowAction(async () => {
    if (readyDialogWindowId === windowId) readyDialogWindowId = undefined;
    if ((await readDialogWindowId()) === windowId) {
      await clearDialogWindowId();
    }
    await new Promise<void>((resolve) => {
      chrome.windows.remove(windowId, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  });

chrome.windows.onRemoved.addListener(async (id: number) => {
  if (readyDialogWindowId === id) readyDialogWindowId = undefined;
  const dialogWindowId = await getDialogWindowId();
  if (dialogWindowId && id === dialogWindowId) {
    await Promise.all([onRemoveEvm(id), onRemoveHive(id)]);
    await enqueueDialogWindowAction(async () => {
      if ((await readDialogWindowId()) === id) await clearDialogWindowId();
    });
  }

  chrome.windows.getAll((windows) => {
    if (windows.length === 0) {
      VaultUtils.removeFromVault(VaultKey.__MK);
    }
  });
});
