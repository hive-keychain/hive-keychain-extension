import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { SVGIcons } from 'src/common-ui/icons.enum';
import {
  PortfolioCanonicalAsset,
  PortfolioFailureAction,
  PortfolioFailureCode,
  PortfolioHistoryItem,
} from 'src/portfolio/portfolio-api.interface';
import { PortfolioApiUtils } from 'src/portfolio/portfolio-api.utils';
import { resolveEvmChainForChainReference } from 'src/portfolio/portfolio-flow.utils';
import FormatUtils from 'src/utils/format.utils';
import {
  createPortfolioHistoryAssetSymbols,
  createPortfolioHistoryMailto,
  getPortfolioHistoryHiveEngineAssetSymbol,
  getPortfolioHistoryStatusKind,
  getPortfolioHistoryStatusMessageKey,
  isCreatedOrExpiredHistoryStatus,
  isPortfolioHistoryVerificationRequired,
  resolvePortfolioAssetById,
  resolvePortfolioHistoryDisplayStatus,
  resolvePortfolioHistoryDisplayToAmount,
  resolvePortfolioHistoryExplorerUrl as resolveSharedPortfolioHistoryExplorerUrl,
  resolvePortfolioHistoryFailureActionMessageKey,
  resolvePortfolioHistoryFailureCodeMessageKey,
  resolvePortfolioHistoryStatusLabelKey,
  resolvePortfolioHistoryStatusLink as resolveSharedPortfolioHistoryStatusLink,
  resolvePortfolioHistorySupportActionUrl as resolveSharedPortfolioHistorySupportActionUrl,
} from 'hive-keychain-commons/lib/portfolio/portfolio-history.utils';

export type {
  PortfolioHistoryStatusKind,
  PortfolioHistoryStatusLink,
  PortfolioHistoryStatusLinkKind,
  PortfolioHistorySupportMailtoContext,
} from 'hive-keychain-commons/lib/portfolio/portfolio-history.utils';

const STATUS_ICONS: Record<
  ReturnType<typeof getPortfolioHistoryStatusKind>,
  SVGIcons
> = {
  completed: SVGIcons.SWAPS_STATUS_FINISHED,
  failed: SVGIcons.SWAPS_STATUS_CANCELED,
  pending: SVGIcons.SWAPS_STATUS_PROCESSING,
  verification_required: SVGIcons.SWAPS_STATUS_WARNING,
};

const { getPortfolioHistoryAssetSymbol, doesPortfolioHistoryItemMatchTextFilter } =
  createPortfolioHistoryAssetSymbols((value) => FormatUtils.shortenString(value, 4));

const { buildPortfolioHistorySupportMailtoUrl } =
  createPortfolioHistoryMailto(URLSearchParams);

const MAILTO_SCHEME = 'mailto:';

const resolveExplorerBaseUrl = (
  chainReference: string,
  chains: EvmChain[],
): string | null =>
  resolveEvmChainForChainReference(chainReference, chains)?.blockExplorer?.url?.trim() ||
  null;

const getPortfolioHistoryStatusIcon = (
  status: Parameters<typeof getPortfolioHistoryStatusKind>[0],
): SVGIcons => STATUS_ICONS[getPortfolioHistoryStatusKind(status)];

const resolvePortfolioHistoryFailureCodeMessageKeyForItem = (
  failureCode: PortfolioFailureCode | null,
): string | null => resolvePortfolioHistoryFailureCodeMessageKey(failureCode);

const resolvePortfolioHistoryFailureActionMessageKeyForItem = (
  failureAction: PortfolioFailureAction | null,
): string | null => resolvePortfolioHistoryFailureActionMessageKey(failureAction);

const resolvePortfolioHistorySupportActionUrl = (
  item: Pick<PortfolioHistoryItem, 'failureAction' | 'supportUrl'>,
): string | null =>
  resolveSharedPortfolioHistorySupportActionUrl(
    item,
    PortfolioApiUtils.resolveSafePortfolioExternalUrl,
  );

const resolvePortfolioHistoryExplorerUrl = (
  item: Pick<PortfolioHistoryItem, 'txHash'>,
  fromAsset: PortfolioCanonicalAsset | undefined,
  toAsset: PortfolioCanonicalAsset | undefined,
  chains: EvmChain[],
): string | null =>
  resolveSharedPortfolioHistoryExplorerUrl(item, fromAsset, toAsset, (chainReference) =>
    resolveExplorerBaseUrl(chainReference, chains),
  );

const resolvePortfolioHistoryStatusLink = (
  item: Pick<PortfolioHistoryItem, 'providerStatusUrl' | 'txHash'>,
  fromAsset: PortfolioCanonicalAsset | undefined,
  toAsset: PortfolioCanonicalAsset | undefined,
  chains: EvmChain[],
): ReturnType<typeof resolveSharedPortfolioHistoryStatusLink> =>
  resolveSharedPortfolioHistoryStatusLink(
    item,
    fromAsset,
    toAsset,
    PortfolioApiUtils.resolveSafePortfolioExternalUrl,
    (chainReference) => resolveExplorerBaseUrl(chainReference, chains),
  );

const formatPortfolioHistoryAmount = (amount: string | null): string => {
  if (!amount) return '';
  const normalized = amount.replace(/,/g, '').trim();
  if (!normalized || !Number.isFinite(Number(normalized))) return amount;
  return FormatUtils.withCommas(normalized, 6, true);
};

const openPortfolioHistorySupportUrl = (
  url: string,
  context?: Parameters<typeof buildPortfolioHistorySupportMailtoUrl>[1],
): void => {
  const safeUrl = PortfolioApiUtils.resolveSafePortfolioExternalUrl(url, true);
  if (!safeUrl) return;
  const resolvedUrl =
    context && safeUrl.toLowerCase().startsWith(MAILTO_SCHEME)
      ? buildPortfolioHistorySupportMailtoUrl(safeUrl, context)
      : safeUrl;
  if (resolvedUrl.toLowerCase().startsWith(MAILTO_SCHEME)) {
    window.open(resolvedUrl);
    return;
  }
  chrome.tabs.create({ url: resolvedUrl });
};

export const PortfolioHistoryDisplayUtils = {
  resolvePortfolioHistoryDisplayStatus,
  isPortfolioHistoryVerificationRequired,
  getPortfolioHistoryStatusKind,
  getPortfolioHistoryStatusIcon,
  getPortfolioHistoryStatusMessageKey,
  resolvePortfolioHistoryFailureCodeMessageKey:
    resolvePortfolioHistoryFailureCodeMessageKeyForItem,
  resolvePortfolioHistoryFailureActionMessageKey:
    resolvePortfolioHistoryFailureActionMessageKeyForItem,
  resolvePortfolioHistorySupportActionUrl,
  buildPortfolioHistorySupportMailtoUrl,
  openPortfolioHistorySupportUrl,
  resolvePortfolioHistoryStatusLabelKey,
  isCreatedOrExpiredHistoryStatus,
  formatPortfolioHistoryAmount,
  resolvePortfolioHistoryDisplayToAmount,
  resolvePortfolioAssetById,
  getPortfolioHistoryHiveEngineAssetSymbol,
  getPortfolioHistoryAssetSymbol,
  doesPortfolioHistoryItemMatchTextFilter,
  resolvePortfolioHistoryExplorerUrl,
  resolvePortfolioHistoryStatusLink,
};
