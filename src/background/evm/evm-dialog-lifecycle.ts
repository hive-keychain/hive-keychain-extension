import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { isEvmDialogVisibleRequest } from '@background/multichain/dialog-request.utils';
import {
  ProviderRpcError,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';

/* istanbul ignore next */
export const onRemoveEvm = async (winId: number) => {
  const requestHandler = await EvmRequestHandler.getFromLocalStorage();
  if (!requestHandler || winId !== requestHandler.windowId) {
    return;
  }

  for (const requestData of [...requestHandler.requestsData]) {
    if (
      requestData.tab &&
      requestData.request &&
      (await isEvmDialogVisibleRequest(requestData))
    ) {
      DocumentResponseUtils.send(
        requestData.dappInfo?.requestSource,
        {
          command: BackgroundCommand.SEND_EVM_ERROR,
          value: {
            requestId: requestData.request.request_id,
            error: ProviderRpcErrorList.userReject as ProviderRpcError,
          },
        },
      );
      if (requestData.dappInfo?.origin) {
        await requestHandler.removeRequestByLocator(
          {
            requestId: requestData.request.request_id,
            tab: requestData.tab,
            origin: requestData.dappInfo.origin,
            frameId: requestData.dappInfo?.requestSource?.frameId,
            documentId: requestData.dappInfo?.requestSource?.documentId,
            documentIdentity:
              requestData.dappInfo?.requestSource?.documentIdentity,
            lifecycleId: requestData.dappInfo?.requestSource?.lifecycleId,
          },
          false,
        );
      }
    }
  }
};
