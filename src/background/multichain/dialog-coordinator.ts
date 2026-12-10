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
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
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
  options?: { focus?: boolean },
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

  const confirmMessage =
    message.command === DialogCommand.SEND_DIALOG_CONFIRM ||
    message.command === DialogCommand.SEND_DIALOG_CONFIRM_EVM ||
    message.command === DialogCommand.REQUEST_ADD_CUSTOM_EVM_CHAIN
      ? message
      : null;
  const windowId = await getDialogWindowId();

  if (
    windowId &&
    options?.focus !== false &&
    confirmMessage &&
    isEquivalentDialogDispatch(lastDispatchedDialogMessage, confirmMessage)
  ) {
    return;
  }

  const queueGrowthOnly = !!confirmMessage && isQueueGrowthOnlyDispatch(
    lastDispatchedDialogMessage,
    confirmMessage,
  );

  const dispatchVersion = ++dialogDispatchVersion;
  await createOrUpdateDialog(
    () => {
      if (dispatchVersion !== dialogDispatchVersion) return;
      const dispatch = options?.focus === false ? { ...message, restored: true } : message;
      CommunicationUtils.runtimeSendMessage(dispatch);
      lastDispatchedDialogMessage = confirmMessage;
    },
    undefined,
    'dialog.html',
    height,
    { focus: options?.focus ?? !queueGrowthOnly },
  );
};

export const syncSharedDialogWindow = (
  overrides?: Partial<RequestHandlers>,
  options?: { focus?: boolean },
) => {
  const sync = dialogSyncQueue.then(() => updateSharedDialogWindow(overrides, options));
  dialogSyncQueue = sync.catch(() => undefined);
  return sync;
};
