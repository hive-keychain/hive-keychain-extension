import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { handleEvmError } from '@background/evm/requests/logic/handle-evm-error.logic';
import { getPendingRequestMessageOptions } from '@background/multichain/pending-request.interface';
import {
  EvmRequest,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { EVMSmartContractType } from '@popup/evm/interfaces/evm-tokens.interface';
import { EvmTokensUtils } from '@popup/evm/utils/evm-tokens.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { ethers } from 'ethers';
import { createWatchAssetValidation } from 'hive-keychain-commons/lib/evm/watch-asset-validation.utils';
import { CommunicationUtils } from 'src/utils/communication.utils';
import { ImageUrlUtils } from 'src/utils/image-url.utils';

const {
  WATCH_ASSET_INVALID_PARAMS_ERROR,
  isValidWatchAssetRequest,
  getWatchAssetAddress,
} = createWatchAssetValidation({
  isValidEvmAddress: (address) =>
    typeof address === 'string' && ethers.isAddress(address),
  getSafeImageUrl: ImageUrlUtils.getSafeImageUrl,
});

const isWatchAssetRequest = (request: EvmRequest) =>
  request.method === EvmRequestMethod.WALLET_WATCH_ASSETS ||
  request.method === EvmRequestMethod.MM_WATCH_ASSET;

const isTokenAlreadyWatched = async (chain: EvmChain, request: EvmRequest) => {
  const address = getWatchAssetAddress(request);
  if (!address) {
    return false;
  }

  const customTokens = await EvmTokensUtils.getCustomTokens(chain, '');
  return customTokens.some(
    (token) =>
      token.type === EVMSmartContractType.ERC20 &&
      token.address.toLowerCase() === address.toLowerCase(),
  );
};

const acceptWatchAssetRequest = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  origin: string,
  source?: PendingRequestSource,
) => {
  await requestHandler.removeRequestByLocator({
    requestId: request.request_id,
    tab,
    origin,
    frameId: source?.frameId,
    documentId: source?.documentId,
  });
  CommunicationUtils.tabsSendMessage(
    tab,
    {
      command: BackgroundCommand.SEND_EVM_RESPONSE,
      value: {
        requestId: request.request_id,
        result: true,
      },
    },
    getPendingRequestMessageOptions(source),
  );
};

const rejectWatchAssetRequest = async (
  requestHandler: EvmRequestHandler,
  tab: number,
  request: EvmRequest,
  origin: string,
  message: string,
  source?: PendingRequestSource,
) => {
  await handleEvmError(
    requestHandler,
    tab,
    request,
    {
      ...ProviderRpcErrorList.invalidMethodParams,
      message,
    },
    message,
    [],
    origin,
    true,
    source,
  );
};

export const EvmWatchAssetUtils = {
  rejectWatchAssetRequest,
  acceptWatchAssetRequest,
  isTokenAlreadyWatched,
  isValidWatchAssetRequest,
  isWatchAssetRequest,
  WATCH_ASSET_INVALID_PARAMS_ERROR,
};
