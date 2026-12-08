import { EvmLightNodeApi } from '@api/evm-light-node';
import {
  EvmLightNodeContractResponse,
  EvmLightNodeSecurityCheck,
} from '@popup/evm/interfaces/evm-light-node.interface';
import {
  EvmLpV2Pair,
  EvmSmartContractInfo,
  EvmSmartContractInfoErc1155,
  EvmSmartContractInfoErc20,
  EvmSmartContractInfoErc721,
  EvmSmartContractInfoNative,
} from '@popup/evm/interfaces/evm-tokens.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { evmChainIdToDecimalPathSegment } from 'hive-keychain-commons/lib/evm/chain-id.utils';
import {
  createNormalizeDomainForLightNode,
  normalizeCoingeckoIdFromPayload,
  normalizeContractFields,
  normalizeSecurityCheck,
} from 'hive-keychain-commons/lib/evm/light-node-normalize.utils';
import {
  CatchupStatus,
  PricingStatus,
  isCatchupStatusPending,
} from 'hive-keychain-commons/lib/evm/light-node-status.utils';
import { BaseApi } from 'src/api/base';
import { CommunicationUtils } from 'src/utils/communication.utils';
import Logger from 'src/utils/logger.utils';
import { fetchGasOracle } from '@popup/evm/utils/evm-gas-oracle.utils';

export { evmChainIdToDecimalPathSegment } from 'hive-keychain-commons/lib/evm/chain-id.utils';
export {
  CatchupStatus,
  PricingStatus,
  isCatchupStatusPending,
};

const normalizeContract = (
  contract: EvmLightNodeContractResponse,
): EvmLightNodeContractResponse =>
  normalizeContractFields(contract) as EvmLightNodeContractResponse;

/** Aligns with evm-light-node `normalizeDomainInput` for GET /domain/:domain */
export const normalizeDomainForLightNode =
  createNormalizeDomainForLightNode(URL);

const getLightNodeSecurity = async (
  path: string,
): Promise<EvmLightNodeSecurityCheck | undefined> => {
  const sanitizedPath = path.replace(/^\/+/, '');
  const baseUrl = (
    process.env.EVM_LIGHT_NODE_API_URL || 'https://evm.hive-keychain.com'
  ).replace(/\/+$/, '');
  const url = `${baseUrl}/${sanitizedPath}`;

  try {
    const response = await BaseApi.getWithResponse(url);
    if (response.status !== 200) {
      return undefined;
    }
    return normalizeSecurityCheck(response.data);
  } catch (error) {
    Logger.error('Light-node security request failed', error);
    return undefined;
  }
};

const getReceiverSecurity = async (
  receiver: string,
): Promise<EvmLightNodeSecurityCheck | undefined> =>
  getLightNodeSecurity(`address/${encodeURIComponent(receiver)}`);

const getDomainSecurity = async (
  domainOrUrl: string,
): Promise<EvmLightNodeSecurityCheck | undefined> => {
  const hostname = normalizeDomainForLightNode(domainOrUrl);
  if (!hostname) {
    return undefined;
  }
  return getLightNodeSecurity(`domain/${encodeURIComponent(hostname)}`);
};

type HistoryDetailItem = {
  txId: string;
  blockNumber: number;
  blockTime: string; // ISO
  opIndex: string;
  opName: string;

  in: HistoryFlowWithMeta[];
  out: HistoryFlowWithMeta[];

  fromAddress: string | null;
  toAddress: string | null;
  action?: string;

  txStatus: 'SUCCESS' | 'REVERTED' | null;
  feeWei: string | null;
  gasUsed: string | null;
  effectiveGasPrice: string | null;
  status: number; // numeric status from operations row
};

type HistoryFlowWithMeta =
  | HistoryFlow
  | {
      kind: 'ERC20';
      tokenAddress: string;
      symbol: string | null;
      amount: string;
      infinite?: boolean;
      verified: boolean;
      possibleSpam: boolean;
      token?: {
        name: string | null;
        decimals: number | null;
        logoUrl: string | null;
      };
    }
  | {
      kind: 'ERC721' | 'ERC1155';
      collectionAddress: string;
      collectionName: string | null;
      name?: string | null;
      tokenId: string;
      quantity: string;
      imageUrl?: string | null;
      verified: boolean;
      possibleSpam: boolean;
      collection?: {
        name: string | null;
        symbol: string | null;
        verifiedContract: boolean;
        possibleSpam: boolean;
      };
      nft?: {
        name: string | null;
        imageUrl: string | null;
        traits: Record<string, unknown> | null;
      };
    };

type HistoryItem = {
  txId: string;
  blockNumber: number;
  blockTime: string; // ISO
  opIndex: string; // bigint as string
  opName: string; // derived from OpType enum key
  direction: 'NEUTRAL' | 'IN' | 'OUT' | 'SELF';
  confirmationStatus: 'UNCONFIRMED' | 'CONFIRMED';
  confirmations: number;
  confirmationsRequired: number;
  in: HistoryFlowWithMeta[];
  out: HistoryFlowWithMeta[];
  status: 'SUCCESS' | 'REVERTED' | null;
  fromAddress: string | null;
  toAddress: string | null;
  action?: string; // currently always null in DB unless populated elsewhere
};

type HistoryFlow =
  | {
      kind: 'NATIVE';
      amountWei: string;
      amount: string;
      verified: boolean;
      possibleSpam: boolean;
    } // amountWei raw; amount parsed at 18 decimals
  | {
      kind: 'ERC20';
      tokenAddress: string;
      symbol: string | null;
      amount: string;
      infinite?: boolean;
      verified: boolean;
      possibleSpam: boolean;
    } // amountRaw raw; amount parsed with token decimals, fallback 18
  | {
      kind: 'ERC721';
      collectionAddress: string;
      collectionName: string | null;
      tokenId: string;
      quantity: '1';
      imageUrl?: string | null;
      verified: boolean;
      possibleSpam: boolean;
    }
  | {
      kind: 'ERC1155';
      collectionAddress: string;
      collectionName: string | null;
      tokenId: string;
      quantity: string;
      imageUrl?: string | null;
      verified: boolean;
      possibleSpam: boolean;
    };

export type LightNodeHistoryDetailItem = HistoryDetailItem;
export type LightNodeHistoryFlow = HistoryFlow;
export type LightNodeHistoryFlowWithMeta = HistoryFlowWithMeta;
export type LightNodeHistoryItem = HistoryItem;

export type DiscoveredErc20Token = EvmSmartContractInfoErc20 & {
  balance?: string;
  formattedBalance?: string;
  balanceUsd?: string;
  isNativeWrapped?: boolean;
  lpV2?: EvmLpV2Pair;
};

export type DiscoveredToken =
  | EvmSmartContractInfoNative
  | DiscoveredErc20Token
  | EvmSmartContractInfoErc721
  | EvmSmartContractInfoErc1155;

export type DiscoveredTokensResponse = {
  address: string;
  chainId: string;
  tokens: DiscoveredToken[];
  catchupStatus: CatchupStatus;
  pricingStatus: PricingStatus;
};

export type DiscoveryChainMetadata = {
  chainId: number;
  name: string;
  logoUrl: string | null;
  backgroundColor: string | null;
  nativeToken: string | null;
  explorerBaseUrl: string | null;
  testnet: boolean;
  isPopular: boolean;
};

export type DiscoveredTokensChainGroup = {
  chainId: number;
  catchupStatus: string | null;
  chain: DiscoveryChainMetadata;
  pricingStatus: PricingStatus;
  tokens: DiscoveredToken[];
};

export type DiscoveredTokensAllChainsResponse = {
  address: string;
  chains: DiscoveredTokensChainGroup[];
};

export type DiscoveredNftsResponse = {
  chainId: number;
  address: string;
  catchupStatus: string | null;
  collections: NftDiscoveryCollectionResponse[];
};

export type NftDiscoveryCollectionResponse = {
  contractAddress: string;
  contractType: 'ERC721' | 'ERC1155' | 'UNKNOWN';
  name: string | null;
  symbol: string | null;
  verifiedContract: boolean;
  possibleSpam: boolean;
  nfts: NftDiscoveryItemResponse[];
};

export type NftDiscoveryItemResponse = {
  tokenId: string;
  balance: string;
  name: string | null;
  imageUrl: string | null;
};

const buildHistoryQuery = (query: string) => {
  if (!query || query.length === 0) {
    return '';
  }

  const source = new URLSearchParams(query);
  const allowed = new URLSearchParams();
  for (const key of ['cursor', 'limit', 'showPossibleSpam', 'showUnverified']) {
    const value = source.get(key);
    if (value != null && value.length > 0) {
      allowed.set(key, value);
    }
  }

  const normalizedQuery = allowed.toString();
  return normalizedQuery ? `?${normalizedQuery}` : '';
};

// Done
const getDiscoveredTokens = async (
  chainId: string | number,
  address: string,
): Promise<DiscoveredTokensResponse> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const reponse: DiscoveredTokensResponse = await EvmLightNodeApi.get(
    `discovery/tokens/${id}/${encodeURIComponent(address)}`,
  );

  return reponse;
};

const getDiscoveredTokensForAllRegisteredChains = async (
  address: string,
): Promise<DiscoveredTokensAllChainsResponse> => {
  return await EvmLightNodeApi.get(
    `discovery/tokens/address/${encodeURIComponent(address)}`,
  );
};

const getDiscoveredNfts = async (
  chainId: string | number,
  address: string,
): Promise<DiscoveredNftsResponse> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const response: DiscoveredNftsResponse = await EvmLightNodeApi.get(
    `discovery/nfts/${id}/${encodeURIComponent(address)}`,
  );
  return response;
};

const getNftDetail = async (
  collectionAddress: string,
  tokenId: string,
): Promise<unknown> => {
  return EvmLightNodeApi.get(
    `nft/detail/${encodeURIComponent(collectionAddress)}/${encodeURIComponent(
      tokenId,
    )}`,
  );
};

const getHistory = async (
  chainId: string | number,
  address: string,
  query: string,
): Promise<{
  items: HistoryItem[];
  nextCursor: string | null;
  catchupStatus?: CatchupStatus | null;
}> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  return await EvmLightNodeApi.get(
    `history/${id}/${encodeURIComponent(address)}${buildHistoryQuery(query)}`,
  );
};

const getHistoryDetail = async (
  chainId: string | number,
  txId: string,
): Promise<unknown> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  return EvmLightNodeApi.get(
    `history/detail/${id}/${encodeURIComponent(txId)}`,
  );
};

const contractInflight = new Map<
  string,
  Promise<EvmLightNodeContractResponse>
>();

const getContractCacheKey = (
  chainId: string | number,
  contractAddress: string,
) =>
  `${evmChainIdToDecimalPathSegment(chainId)}:${contractAddress.toLowerCase()}`;

const getContract = async (
  chainId: string | number,
  contractAddress: string,
): Promise<EvmLightNodeContractResponse> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const key = getContractCacheKey(chainId, contractAddress);
  let pending = contractInflight.get(key);
  if (!pending) {
    pending = EvmLightNodeApi.get(
      `contract/${id}/${encodeURIComponent(contractAddress)}`,
    )
      .then((response) =>
        normalizeContract(response as EvmLightNodeContractResponse),
      )
      .finally(() => {
        contractInflight.delete(key);
      });
    contractInflight.set(key, pending);
  }
  return pending;
};

const getGasFee = fetchGasOracle;

const getCoingeckoNativeCoinId = async (
  chainId: string | number,
): Promise<string | undefined> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const response = await EvmLightNodeApi.get(`coingecko/${id}`);
  return normalizeCoingeckoIdFromPayload(response, [
    'native_coin_id',
    'nativeCoinId',
    'coingeckoId',
  ]);
};

const getCoingeckoTokenId = async (
  chainId: string | number,
  tokenAddress: string,
): Promise<string | undefined> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const response = await EvmLightNodeApi.get(
    `coingecko/${id}/${encodeURIComponent(tokenAddress)}`,
  );
  return normalizeCoingeckoIdFromPayload(response, [
    'coingeckoId',
    'coingecko_id',
  ]);
};

const getPrice = async (
  chainId: string | number,
  tokenAddress?: string,
): Promise<number> => {
  const id = evmChainIdToDecimalPathSegment(chainId);
  const response = await EvmLightNodeApi.get(
    tokenAddress
      ? `price/${id}/${encodeURIComponent(tokenAddress)}`
      : `price/${id}`,
  );
  return response.priceUsd ?? 0;
};

const getAbi = async (
  chainId: string,
  contractAddress: string,
  /** When callers already fetched `contract/...` (e.g. send-transaction + getTokenInfo); avoids duplicate light-node contract GET */
  preFetchedContract?: EvmLightNodeContractResponse | null,
) => {
  const contractInfo =
    preFetchedContract ?? (await getContract(chainId, contractAddress));
  if (!contractInfo) {
    return null;
  }

  if (
    contractInfo.isProxy &&
    contractInfo.proxyTarget &&
    contractInfo.proxyTarget.toLowerCase() !== contractAddress.toLowerCase()
  ) {
    const proxyTargetInfo = await getContract(
      chainId,
      contractInfo.proxyTarget,
    );
    return proxyTargetInfo?.abi ?? null;
  }

  return contractInfo.abi;
};

const getMetadata = async (
  chainId: string,
  contractAddress: string,
): Promise<EvmSmartContractInfo> => {
  return {} as EvmSmartContractInfo;
};
const REGISTRATION_ADMISSION_TIMEOUT_MS = 2_000;

const reconcileRegistrationState = async (): Promise<void> => {
  let cancelTimeout: (() => void) | undefined;
  try {
    const response = await Promise.race([
      CommunicationUtils.sendRuntimeMessageForResponse({
        command: BackgroundCommand.RECONCILE_EVM_LIGHT_NODE_REGISTRATION,
      }),
      new Promise<undefined>((resolve) => {
        const timer = setTimeout(resolve, REGISTRATION_ADMISSION_TIMEOUT_MS);
        cancelTimeout = () => clearTimeout(timer);
      }),
    ]);
    if (!response?.success) {
      Logger.warn('EVM light-node registration was not admitted');
    }
  } catch {
    Logger.warn('Unable to schedule EVM light-node registration');
  } finally {
    cancelTimeout?.();
  }
};

export const EvmLightNodeUtils = {
  getDiscoveredTokens,
  getDiscoveredTokensForAllRegisteredChains,
  getDiscoveredNfts,
  getNftDetail,
  getHistory,
  getHistoryDetail,
  getContract,
  getReceiverSecurity,
  getDomainSecurity,
  getGasFee,
  getCoingeckoNativeCoinId,
  getCoingeckoTokenId,
  getPrice,
  getAbi,
  getMetadata,
  reconcileRegistrationState,
};
