import { onRemoveEvm } from '@background/evm/evm-dialog-lifecycle';
import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { onRemoveHive } from '@background/hive/hive-dialog-lifecycle';
import MkModule from '@background/hive/modules/mk.module';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { waitUntilDialogIsReady } from '@background/utils/window.utils';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import Logger from 'src/utils/logger.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

const DIALOG_WIDTH = 435;
const DIALOG_PAGE = 'dialog.html';
const DIALOG_READY_RETRY_MS = 25;
const DIALOG_READY_TIMEOUT_MS = 5_000;
let dialogWindowActions: Promise<void> = Promise.resolve();
let dialogReadiness: { windowId: number; attempt: number } | undefined;

const enqueueDialogWindowAction = (action: () => Promise<void>) => {
  const result = dialogWindowActions.then(action);
  dialogWindowActions = result.catch(() => undefined);
  return result;
};

const getCurrentWindow = () =>
  new Promise<chrome.windows.Window>((resolve) => {
    chrome.windows.getCurrent((window) => resolve(window));
  });

const isApprovalDialogWindow = (windowId: number, popupHtml = DIALOG_PAGE) =>
  new Promise<boolean>((resolve) => {
    const dialogUrl = chrome.runtime.getURL(popupHtml);
    chrome.windows.get(windowId, { populate: true }, (window) => {
      resolve(
        !chrome.runtime.lastError &&
          window?.id === windowId &&
          window.type === 'popup' &&
          window.tabs?.length === 1 &&
          (window.tabs[0].pendingUrl ?? window.tabs[0].url) === dialogUrl,
      );
    });
  });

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

const cancelClosedDialog = async (windowId: number) => {
  if (dialogReadiness?.windowId === windowId) dialogReadiness = undefined;
  if ((await readDialogWindowId()) !== windowId) return;
  await Promise.all([onRemoveEvm(windowId), onRemoveHive(windowId)]);
  await clearDialogWindowId();
};

const closeDialogWindow = async (windowId: number, popupHtml?: string) => {
  if (!(await isApprovalDialogWindow(windowId, popupHtml))) return;
  await new Promise<void>((resolve) => {
    chrome.windows.remove(windowId, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
};

const waitForDialogReady = (
  windowId: number,
  callback: () => void,
  focus: boolean,
  popupHtml: string,
) => {
  if (dialogReadiness?.windowId !== windowId) {
    dialogReadiness = { windowId, attempt: 0 };
  }
  const readiness = dialogReadiness;
  const attempt = ++readiness.attempt;
  void waitUntilDialogIsReady(
    DIALOG_READY_RETRY_MS,
    DialogCommand.READY,
    callback,
    () => dialogReadiness === readiness,
    !focus,
    DIALOG_READY_TIMEOUT_MS,
  )
    .then(async (ready) => {
      if (ready || dialogReadiness !== readiness) return;
      await enqueueDialogWindowAction(async () => {
        if (dialogReadiness !== readiness || readiness.attempt !== attempt) {
          return;
        }
        await cancelClosedDialog(windowId);
        await closeDialogWindow(windowId, popupHtml);
      });
    })
    .catch((error) =>
      Logger.error('Unable to prepare the approval dialog', error),
    );
};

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
  popupHtml = DIALOG_PAGE,
  height = 600,
  options?: CreateOrUpdateDialogOptions,
) =>
  enqueueDialogWindowAction(async () => {
    const focus = options?.focus !== false;
    const windowId = await readDialogWindowId();

    if (windowId) {
      if (await isApprovalDialogWindow(windowId, popupHtml)) {
        try {
          if (focus) {
            await updateExistingDialog(windowId, height, true);
          }
          requestHandler?.setWindowId(windowId);
          waitForDialogReady(windowId, callback, focus, popupHtml);
          return;
        } catch (error) {
          Logger.error('error in update window', error);
        }
      } else if (!focus) {
        await cancelClosedDialog(windowId);
        return;
      }

      // The new request is already queued. Forget the stale window without
      // treating it as a user closing the approval for that request.
      if (dialogReadiness?.windowId === windowId) dialogReadiness = undefined;
      await clearDialogWindowId();
    }

    await createDialog(callback, requestHandler, popupHtml, height, focus);
  });

const createDialog = async (
  callback: () => void,
  requestHandler?: HiveRequestsHandler | EvmRequestHandler,
  popupHtml = DIALOG_PAGE,
  height = 600,
  focus = true,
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
  waitForDialogReady(windowId, callback, focus, popupHtml);
};

/* istanbul ignore next */
export const removeWindow = (windowId: number) =>
  enqueueDialogWindowAction(async () => {
    if (dialogReadiness?.windowId === windowId) dialogReadiness = undefined;
    if ((await readDialogWindowId()) === windowId) {
      await clearDialogWindowId();
    }
    await closeDialogWindow(windowId);
  });

chrome.windows.onRemoved.addListener(async (id: number) => {
  if (dialogReadiness?.windowId === id) dialogReadiness = undefined;
  await PendingRequestLifecycle.ready().catch(() => undefined);
  await enqueueDialogWindowAction(() => cancelClosedDialog(id));

  chrome.windows.getAll((windows) => {
    if (windows.length === 0) {
      void MkModule.lock().catch((error) => {
        Logger.error('Unable to lock the wallet', error);
      });
    }
  });
});
