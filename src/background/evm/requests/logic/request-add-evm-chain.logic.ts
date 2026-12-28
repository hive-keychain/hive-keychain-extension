import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { resolveRequestChainId } from '@background/evm/requests/logic/resolve-request-chain-id.logic';
import { createOrUpdateDialog } from '@background/multichain/dialog-lifecycle';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import { EvmDappInfo, EvmRequest } from '@interfaces/evm-provider.interface';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';

export const requestAddEvmChain = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  dappInfo: EvmDappInfo,
) => {
  const chainId = resolveRequestChainId(request);
  const requestedChain = await ChainUtils.getChainFromDefaultChains<EvmChain>(
    chainId!,
  );
  const source = dappInfo.requestSource;
  if (source?.lifecycleId) {
    if (!PendingRequestLifecycle.isCurrent(source)) return;
    const locator = { ...source, requestId: request.request_id };
    await requestHandler.setRequestDialogByLocator(
      locator, DialogCommand.REQUEST_ADD_EVM_CHAIN, { requestedChainId: chainId },
    );
    if (!(await requestHandler.transitionApproval(locator, undefined, 'add-chain'))) return;
  }

  /* istanbul ignore next */
  createOrUpdateDialog(async () => {
    CommunicationUtils.runtimeSendMessage({
      command: DialogCommand.REQUEST_ADD_EVM_CHAIN,
      msg: {
        chain: requestedChain,
        request: request,
        dappInfo: dappInfo,
      },
      // @ts-ignore
      tab,
      dappInfo,
    });
  }, requestHandler);
};
