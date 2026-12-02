import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { BackgroundMessage } from '@background/multichain/background-message.interface';
import {
  EvmDappInfo,
  EvmRequest,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import Logger from 'src/utils/logger.utils';

export const handleDeprecatedMethods = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  dappInfo: EvmDappInfo,
  errorMessage: string = 'dialog_evm_unsupported_method',
) => {
  Logger.warn(`${request.method} is not supported, rawError: ${errorMessage}`);

  const message: BackgroundMessage = {
    command: BackgroundCommand.SEND_EVM_ERROR,
    value: {
      requestId: request.request_id,
      error: ProviderRpcErrorList.unsupportedMethod,
    },
  };
  await DocumentResponseUtils.send(dappInfo.requestSource, message);
  await requestHandler.removeRequestByLocator({
    requestId: request.request_id,
    tab,
    origin: dappInfo.origin,
    frameId: dappInfo.requestSource?.frameId,
    documentId: dappInfo.requestSource?.documentId,
    documentIdentity: dappInfo.requestSource?.documentIdentity,
    lifecycleId: dappInfo.requestSource?.lifecycleId,
  });
};
