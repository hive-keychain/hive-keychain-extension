import {
  createOrUpdateDialog,
  getDialogWindowId,
  removeWindow,
} from '@background/multichain/dialog-lifecycle';
import {
  ConfirmDialogMessage,
  getCurrentDialogItem,
  getRequestHandlers,
  isEquivalentDialogDispatch,
  isQueueGrowthOnlyDispatch,
  RequestHandlers,
} from '@background/multichain/dialog-request.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

let lastDispatchedDialogMessage: ConfirmDialogMessage | null = null;
let dialogRequestOrderMutationQueue: Promise<void> = Promise.resolve();
let dialogSyncQueue: Promise<void> = Promise.resolve();
let dialogDispatchVersion = 0;

const enqueueDialogRequestOrderMutation = <T>(mutation: () => Promise<T>) => {
  const runMutation = dialogRequestOrderMutationQueue.then(
    mutation,
    mutation,
  );
  dialogRequestOrderMutationQueue = runMutation.then(
    () => undefined,
    () => undefined,
  );
  return runMutation;
};

export const getNextDialogRequestOrder = async () => {
  return enqueueDialogRequestOrderMutation(async () => {
    const currentOrder =
      (await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.DIALOG_REQUEST_ORDER,
      )) ?? 0;
    const nextOrder = currentOrder + 1;

    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.DIALOG_REQUEST_ORDER,
      nextOrder,
    );

    return nextOrder;
  });
};

const updateSharedDialogWindow = async (
  overrides?: Partial<RequestHandlers>,
) => {
  const handlers = overrides
    ? {
        ...(await getRequestHandlers()),
        ...overrides,
      }
    : undefined;

  const { message, height, visibleRequests } = await getCurrentDialogItem(
    handlers,
  );
  if (!visibleRequests.length) {
    dialogDispatchVersion += 1;
    lastDispatchedDialogMessage = null;
    const windowId = await getDialogWindowId();
    if (windowId) {
      await removeWindow(windowId);
    }
    return;
  }

  if (!message) return;

  const windowId = await getDialogWindowId();
  const confirmMessage = message as ConfirmDialogMessage;

  if (
    windowId &&
    isEquivalentDialogDispatch(lastDispatchedDialogMessage, confirmMessage)
  ) {
    return;
  }

  const queueGrowthOnly = isQueueGrowthOnlyDispatch(
    lastDispatchedDialogMessage,
    confirmMessage,
  );

  const dispatchVersion = ++dialogDispatchVersion;
  await createOrUpdateDialog(
    () => {
      if (dispatchVersion !== dialogDispatchVersion) return;
      CommunicationUtils.runtimeSendMessage(message);
      lastDispatchedDialogMessage = confirmMessage;
    },
    undefined,
    'dialog.html',
    height,
    { focus: !queueGrowthOnly },
  );
};

export const syncSharedDialogWindow = (overrides?: Partial<RequestHandlers>) => {
  const sync = dialogSyncQueue.then(() => updateSharedDialogWindow(overrides));
  dialogSyncQueue = sync.catch(() => undefined);
  return sync;
};
