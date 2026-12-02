import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { syncSharedDialogWindow } from '@background/multichain/dialog-coordinator';
import { EvmDappInfo, EvmRequest } from '@interfaces/evm-provider.interface';

export const evmRequestWithConfirmation = async (
  requestHandler: EvmRequestHandler,
  _tab: number,
  request: EvmRequest,
  dappInfo: EvmDappInfo,
) => {
  const source = dappInfo.requestSource;
  if (
    source?.lifecycleId &&
    !(await requestHandler.transitionApproval(
      { ...source, requestId: request.request_id }, undefined, 'confirm',
    ))
  ) return;
  await syncSharedDialogWindow({ evmRequestHandler: requestHandler });
};

/* istanbul ignore next */
