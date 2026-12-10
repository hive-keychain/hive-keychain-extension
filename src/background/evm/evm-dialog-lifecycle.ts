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
      const locator = requestHandler.getRequestLocator(requestData);
      if (!locator || !(await requestHandler.cancelApproval(locator, false))) {
        continue;
      }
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
    }
  }
};
