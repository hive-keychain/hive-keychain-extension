import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { BackgroundMessage } from '@background/multichain/background-message.interface';
import { createOrUpdateDialog } from '@background/multichain/dialog-lifecycle';
import {
  getRequestHandlers,
  willCloseDialogWindowAfterRemovingRequest,
} from '@background/multichain/dialog-request.utils';
import {
  EvmRequest,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import {
  DIALOG_FEEDBACK_DISPLAY_MS,
  delayMs,
} from '@reference-data/dialog-feedback.constants';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import Logger from 'src/utils/logger.utils';
import { PendingRequestSource } from '@interfaces/pending-request.interface';

import { I18nUtils } from 'src/utils/i18n.utils';
export const handleNonSupportedChain = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  chainId: string,
  origin: string,
  errorMessage: string = 'evm_chain_non_supported',
  source?: PendingRequestSource,
) => {
  Logger.warn(`Chain ${chainId} is not supported, rawError: ${errorMessage}`);

  const message: BackgroundMessage = {
    command: BackgroundCommand.SEND_EVM_ERROR,
    value: {
      requestId: request.request_id,
      error: ProviderRpcErrorList.invalidMethodParams,
    },
  };
  await DocumentResponseUtils.send(source, message);

  const callback = async () => {
    CommunicationUtils.runtimeSendMessage({
      command: DialogCommand.SEND_DIALOG_ERROR,
      msg: {
        display_msg: await I18nUtils.getMessage(errorMessage, [chainId]),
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
};
