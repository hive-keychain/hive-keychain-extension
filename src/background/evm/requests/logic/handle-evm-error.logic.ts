import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { BackgroundMessage } from '@background/multichain/background-message.interface';
import { createOrUpdateDialog } from '@background/multichain/dialog-lifecycle';
import {
  getRequestHandlers,
  willCloseDialogWindowAfterRemovingRequest,
} from '@background/multichain/dialog-request.utils';
import {
  EvmRequest,
  ProviderRpcErrorItem,
} from '@interfaces/evm-provider.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import {
  DIALOG_FEEDBACK_DISPLAY_MS,
  delayMs,
} from '@reference-data/dialog-feedback.constants';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
export const handleEvmError = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  providerError: ProviderRpcErrorItem,
  errorMessage: string,
  errorMessageParams: string[],
  origin: string,
  hideDialog = false,
  source?: PendingRequestSource,
) => {
  const message: BackgroundMessage = {
    command: BackgroundCommand.SEND_EVM_ERROR,
    value: {
      requestId: request.request_id,
      error: { code: providerError.code, message: providerError.message },
    },
  };
  await DocumentResponseUtils.send(source, message);

  if (!hideDialog) {
    const callback = async () => {
      CommunicationUtils.runtimeSendMessage({
        command: DialogCommand.SEND_DIALOG_ERROR,
        msg: {
          display_msg: await I18nUtils.getMessage(
            errorMessage,
            errorMessageParams,
          ),
          tab,
          request_id: request.request_id,
        },
        ...(source ? { requestSource: source } : {}),
      });
      const handlers = await getRequestHandlers();
      if (
        await willCloseDialogWindowAfterRemovingRequest(
          handlers,
          request.request_id,
          tab,
          origin,
        )
      ) {
        await delayMs(DIALOG_FEEDBACK_DISPLAY_MS);
      }
      await requestHandler.removeRequestByLocator({
        requestId: request.request_id,
        tab,
        origin,
        frameId: source?.frameId,
        documentId: source?.documentId,
        documentIdentity: source?.documentIdentity,
        lifecycleId: source?.lifecycleId,
      });
    };
    createOrUpdateDialog(callback, requestHandler);
  } else {
    await requestHandler.removeRequestByLocator({
      requestId: request.request_id,
      tab,
      origin,
      frameId: source?.frameId,
      documentId: source?.documentId,
      documentIdentity: source?.documentIdentity,
      lifecycleId: source?.lifecycleId,
    });
  }
};
