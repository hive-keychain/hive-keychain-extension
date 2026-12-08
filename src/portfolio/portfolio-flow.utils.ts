import { evmChainIdToDecimalPathSegment } from '@popup/evm/utils/evm-light-node.utils';
import {
  Chain,
  ChainType,
  EvmChain,
} from '@popup/multichain/interfaces/chains.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import Decimal from 'decimal.js';
import { SVGIcons } from 'src/common-ui/icons.enum';
import {
  PortfolioCanonicalAsset,
  PortfolioChainDisplay,
  PortfolioChainDisplayRecord,
  PortfolioMode,
} from 'src/portfolio/portfolio-api.interface';
import { PortfolioHiveEngineBalanceBreakdown } from 'src/portfolio/portfolio.interface';
import { EvmAddressUtils } from 'src/utils/evm/evm-address.utils';
import {
  createPortfolioRecipientValidation,
  filterActionableSwapSourceAssets as filterSharedActionableSwapSourceAssets,
  isDestinationOnlyPortfolioEcosystem as isSharedDestinationOnlyPortfolioEcosystem,
  isHivePortfolioEcosystem as isSharedHivePortfolioEcosystem,
  normalizePortfolioRecipientAddress as normalizeSharedPortfolioRecipientAddress,
  PORTFOLIO_RECIPIENT_OTHER_VALUE as SHARED_PORTFOLIO_RECIPIENT_OTHER_VALUE,
  requiresPortfolioRecipientAddress as requiresSharedPortfolioRecipientAddress,
  requiresPortfolioRecipientAddressForMode as requiresSharedPortfolioRecipientAddressForMode,
  resolvePortfolioFlowAccountKindForAsset as resolveSharedPortfolioFlowAccountKindForAsset,
  resolvePortfolioQuotePlaceholderAddress as resolveSharedPortfolioQuotePlaceholderAddress,
  resolvePortfolioRecipientAccountKind as resolveSharedPortfolioRecipientAccountKind,
  resolvePortfolioRecipientAddressKind as resolveSharedPortfolioRecipientAddressKind,
  resolvePortfolioRecipientAddressLabelKey as resolveSharedPortfolioRecipientAddressLabelKey,
  resolvePortfolioRecipientFromAsset as resolveSharedPortfolioRecipientFromAsset,
} from 'hive-keychain-commons/lib/portfolio/portfolio-recipient.utils';
import {
  EVM_CHAIN_FILTER_PREFIX,
  HIVE_CHAIN_FILTER_VALUE,
  HIVE_ENGINE_CHAIN_FILTER_VALUE,
  buildCanonicalAssetChainFilterValue,
  filterCanonicalAssets as filterSharedCanonicalAssets,
  filterToAssetsByFromAsset,
  getCanonicalAssetChainFilterIdentity,
  getPortfolioChainDisplayRankScore,
  isEligibleToAssetForFromAsset,
  isPortfolioSwapExcludedAsset,
  isPortfolioSwapExcludedSymbol,
  normalizePortfolioChainId as normalizeChainId,
  resolveCanonicalAssetNetworkLabel as resolveSharedCanonicalAssetNetworkLabel,
  resolvePortfolioChainDisplay,
  sortCanonicalAssetsByPriceUsd,
  sortCanonicalAssetsByRank,
} from 'hive-keychain-commons/lib/portfolio/portfolio-asset-picker.utils';
import {
  getHiveEngineBalanceBreakdownItems,
  hasHiveEngineBalanceBreakdown,
} from 'hive-keychain-commons/lib/portfolio/hive-engine-breakdown.utils';
import FormatUtils from 'src/utils/format.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

const HIVE_CORE_SYMBOLS = new Set(['HIVE', 'HBD', 'HP']);
const HIVE_KEYCHAIN_SWAP_TARGET_SYMBOLS = new Set(['HIVE', 'HBD']);
const HIVE_EXTERNAL_BRIDGE_TARGET_SYMBOLS = new Set(['HIVE']);
const HIVE_SWAP_EXCLUDED_SYMBOLS = new Set(['HP']);
const FIAT_QUOTE_AMOUNT_DECIMALS = 2;
const EVM_NATIVE_TOKEN_DECIMALS = 18;
const HIVE_CORE_TOKEN_DECIMALS = 3;
const DEFAULT_HIVE_ENGINE_TOKEN_DECIMALS = 8;
const FALLBACK_TOKEN_DECIMALS = 18;

export type PortfolioFlowRow = {
  key: string;
  symbol: string;
  network: string;
  balance: string;
  /** Spendable amount when it differs from the displayed holding, such as HIVE/HBD without savings. */
  spendableBalance?: string;
  usdValue?: number | null;
  decimals?: number;
  chainId?: string | null;
  isTestnet?: boolean;
  logoUrl?: string | null;
  networkLogoUrl?: string | null;
  isHive?: boolean;
};

export type PortfolioFlowSelectOption = {
  value: string;
  label: string;
};

export const getHiveTokenIcon = (symbol: string): SVGIcons | undefined => {
  switch (symbol.toUpperCase()) {
    case 'HBD':
      return SVGIcons.WALLET_HBD_LOGO;
    case 'HIVE':
      return SVGIcons.WALLET_HIVE_LOGO;
    case 'HP':
      return SVGIcons.WALLET_HP_LOGO;
    default:
      return undefined;
  }
};

export const hasPositivePortfolioBalance = (balance: string): boolean => {
  const amount = Number(balance.replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0;
};

export const getPortfolioRowAvailableBalance = (
  row: Pick<PortfolioFlowRow, 'balance' | 'spendableBalance'>,
): string => row.spendableBalance ?? row.balance;

export const formatPortfolioTokenBalance = (
  balance: string,
  decimals?: number | null,
): string => {
  const normalized = balance.replace(/,/g, '').trim();
  if (!normalized || !Number.isFinite(Number(normalized))) {
    return balance;
  }

  const fractionLength = normalized.split('.')[1]?.length ?? 0;
  const hasValidDecimals =
    decimals !== undefined && decimals !== null && Number.isFinite(decimals);
  const displayDecimals = hasValidDecimals
    ? Math.min(Math.max(Math.trunc(decimals), 0), 18)
    : Math.min(fractionLength, 18);
  const displayValue = hasValidDecimals
    ? new Decimal(normalized)
        .toDecimalPlaces(displayDecimals, Decimal.ROUND_HALF_UP)
        .toFixed(displayDecimals)
    : normalized;

  return FormatUtils.withCommas(displayValue, displayDecimals, true);
};

export type { PortfolioHiveEngineBalanceBreakdown };

export type PortfolioHiveEngineBreakdownLabels = {
  liquid: string;
  staked: string;
  delegatedIn: string;
  delegatedOut: string;
  unstaking: string;
  undelegating: string;
};

export const hasPortfolioHiveEngineBalanceBreakdown =
  hasHiveEngineBalanceBreakdown;

export type PortfolioHiveEngineBreakdownItem = {
  key: string;
  label: string;
  amount: number;
};

export const getPortfolioHiveEngineBalanceBreakdownItems =
  getHiveEngineBalanceBreakdownItems;

export const formatPortfolioHiveEngineBalanceBreakdown = (
  breakdown: PortfolioHiveEngineBalanceBreakdown,
  labels: PortfolioHiveEngineBreakdownLabels,
): string | null => {
  const items = getPortfolioHiveEngineBalanceBreakdownItems(breakdown, labels);
  if (items.length === 0) {
    return null;
  }

  return items
    .map(
      (item) =>
        `${formatPortfolioTokenBalance(String(item.amount))} ${item.label}`,
    )
    .join(' · ');
};

export const resolveHiveTokenDecimals = (
  symbol: string,
  tokens: ReadonlyArray<{ symbol: string; precision: number }> = [],
): number => {
  if (HIVE_CORE_SYMBOLS.has(symbol.toUpperCase())) {
    return HIVE_CORE_TOKEN_DECIMALS;
  }

  const token = tokens.find(
    (item) => item.symbol.toUpperCase() === symbol.toUpperCase(),
  );
  return token?.precision ?? DEFAULT_HIVE_ENGINE_TOKEN_DECIMALS;
};

export const formatPortfolioQuoteFromAmount = (
  amount: string,
  decimals: number,
): string => {
  const normalizedAmount = amount.replace(/,/g, '').trim();
  if (!normalizedAmount) {
    return normalizedAmount;
  }

  try {
    const decimalAmount = new Decimal(normalizedAmount);
    if (!decimalAmount.isFinite() || decimalAmount.isNegative()) {
      return normalizedAmount;
    }

    return decimalAmount
      .toDecimalPlaces(decimals, Decimal.ROUND_DOWN)
      .toFixed()
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
  } catch {
    return normalizedAmount;
  }
};

export const formatPortfolioAvailableBalance = (
  balance: string,
  decimals?: number | null,
): string => {
  const hasValidDecimals =
    decimals !== undefined && decimals !== null && Number.isFinite(decimals);
  const normalizedBalance = hasValidDecimals
    ? formatPortfolioQuoteFromAmount(balance, Math.trunc(decimals))
    : balance;

  return formatPortfolioTokenBalance(
    normalizedBalance,
    hasValidDecimals ? Math.trunc(decimals) : undefined,
  );
};

const USD_DISPLAY_DECIMALS = 2;

export const formatPortfolioUsdValue = (
  value: number | string | Decimal,
): string => {
  let decimalValue: Decimal;
  try {
    decimalValue = new Decimal(value);
  } catch {
    return '—';
  }

  if (!decimalValue.isFinite()) {
    return '—';
  }

  const rounded = decimalValue.toDecimalPlaces(
    USD_DISPLAY_DECIMALS,
    Decimal.ROUND_HALF_UP,
  );
  if (rounded.isZero() && !decimalValue.isZero()) {
    return '~$0.00';
  }

  return `$${FormatUtils.formatCurrencyValue(
    rounded.toNumber(),
    USD_DISPLAY_DECIMALS,
  )}`;
};

const formatPortfolioAmountUsdHint = (
  amount: string | null | undefined,
  ...priceUsdCandidates: Array<number | null | undefined>
): string | null => {
  const priceUsd = priceUsdCandidates.find(
    (price): price is number =>
      typeof price === 'number' && Number.isFinite(price) && price > 0,
  );
  if (priceUsd === undefined || !amount?.trim()) {
    return null;
  }

  let tokenAmount: Decimal;
  try {
    tokenAmount = new Decimal(amount.replace(/,/g, '').trim());
  } catch {
    return null;
  }

  if (!tokenAmount.isFinite() || tokenAmount.lte(0)) {
    return null;
  }

  const usdValue = tokenAmount.mul(priceUsd);
  if (!usdValue.isFinite() || usdValue.lte(0)) {
    return null;
  }

  return formatPortfolioUsdValue(usdValue);
};

export const resolvePortfolioQuoteFromAmountDecimals = (options: {
  mode: PortfolioMode;
  fromAssetId: string;
  rows: PortfolioFlowRow[];
  assets: PortfolioCanonicalAsset[];
  chains?: EvmChain[];
}): number => {
  if (options.mode === 'buy') {
    return FIAT_QUOTE_AMOUNT_DECIMALS;
  }

  const row = options.rows.find((item) => item.key === options.fromAssetId);
  if (row?.decimals !== undefined) {
    return row.decimals;
  }

  const asset =
    options.assets.find((item) => item.assetId === options.fromAssetId) ??
    (row
      ? resolvePortfolioRowToCanonicalAsset(
          row,
          options.assets,
          options.chains ?? [],
        )
      : undefined);

  if (!asset) {
    return FALLBACK_TOKEN_DECIMALS;
  }

  if (asset.ecosystem === 'hive') {
    return HIVE_CORE_TOKEN_DECIMALS;
  }

  if (asset.ecosystem === 'hive_engine') {
    return DEFAULT_HIVE_ENGINE_TOKEN_DECIMALS;
  }

  return getContractAddressFromAssetId(asset.assetId)
    ? FALLBACK_TOKEN_DECIMALS
    : EVM_NATIVE_TOKEN_DECIMALS;
};

const chainIdsMatch = (
  left: string | null | undefined,
  right: string | null | undefined,
): boolean => {
  const normalizedLeft = normalizeChainId(left);
  const normalizedRight = normalizeChainId(right);
  if (!normalizedLeft || !normalizedRight) {
    return false;
  }

  return normalizedLeft === normalizedRight;
};

const EVM_CONTRACT_ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/i;

type ParsedPortfolioEvmRowKey = {
  chainReference: string;
  contractAddress: string | null;
};

const parsePortfolioEvmRowKey = (
  row: PortfolioFlowRow,
): ParsedPortfolioEvmRowKey | null => {
  if (row.key.startsWith('hive:')) {
    return null;
  }

  const parts = row.key.split(':');
  if (parts.length < 3) {
    return null;
  }

  const chainReference = row.chainId ?? parts[0];
  const tail = parts[parts.length - 1]?.toLowerCase() ?? '';
  const contractAddress =
    tail === 'native'
      ? null
      : EVM_CONTRACT_ADDRESS_PATTERN.test(tail)
        ? tail
        : null;

  return {
    chainReference,
    contractAddress,
  };
};

const getContractAddressFromAssetId = (
  assetId: string,
): string | null => {
  const tail = assetId.split(':').pop()?.toLowerCase() ?? '';
  return EVM_CONTRACT_ADDRESS_PATTERN.test(tail) ? tail : null;
};

const getChainSlugFromAssetId = (assetId: string): string | null => {
  const parts = assetId.split(':');
  if (parts[0] !== 'evm') {
    return null;
  }

  const slug = parts[2]?.trim().toLowerCase() ?? '';
  if (
    !slug ||
    EVM_CONTRACT_ADDRESS_PATTERN.test(slug) ||
    /^\d+$/.test(slug)
  ) {
    return null;
  }

  if (parts[1] === 'native' && parts.length === 3) {
    return slug;
  }

  if (parts.length < 4) {
    return null;
  }

  return slug;
};

const getChainReferencesFromAsset = (
  asset: PortfolioCanonicalAsset,
): string[] => {
  const references = new Set<string>();

  if (asset.chainId) {
    references.add(asset.chainId);
  }

  const chainSlug = getChainSlugFromAssetId(asset.assetId);
  if (chainSlug) {
    references.add(chainSlug);
  }

  const parts = asset.assetId.split(':');
  if (parts[0] !== 'evm') {
    return [...references];
  }

  for (const part of parts.slice(1)) {
    if (/^\d+$/.test(part)) {
      references.add(part);
      references.add(`0x${BigInt(part).toString(16)}`);
    }
  }

  return [...references];
};

const resolveAssetEvmChain = (
  asset: PortfolioCanonicalAsset,
  chains: EvmChain[],
): EvmChain | undefined => {
  for (const chainReference of getChainReferencesFromAsset(asset)) {
    const chain = resolveEvmChainForChainReference(chainReference, chains);
    if (chain) {
      return chain;
    }
  }

  return undefined;
};

const resolveChainNumericId = (
  chainReference: string | null | undefined,
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | null => {
  if (!chainReference) {
    return null;
  }

  const resolvedChain = resolveEvmChainForChainReference(chainReference, chains);
  if (resolvedChain?.chainId) {
    const normalizedChainId = normalizeChainId(resolvedChain.chainId);
    if (normalizedChainId) {
      return normalizedChainId;
    }
  }

  const portfolioChain =
    resolvePortfolioChainDisplay(chainReference, portfolioChains) ??
    Object.values(portfolioChains).find(
      (chain) =>
        chain.numericChainId !== null &&
        chainIdsMatch(String(chain.numericChainId), chainReference),
    );
  if (portfolioChain?.numericChainId != null) {
    return String(portfolioChain.numericChainId);
  }

  return normalizeChainId(chainReference);
};

const assetChainMatchesRow = (
  asset: PortfolioCanonicalAsset,
  rowChainReference: string,
  chains: EvmChain[],
  portfolioChains: PortfolioChainDisplayRecord = {},
): boolean => {
  const rowNumericChainId = resolveChainNumericId(
    rowChainReference,
    chains,
    portfolioChains,
  );
  if (rowNumericChainId) {
    const assetMatchesNumericChainId = getChainReferencesFromAsset(asset).some(
      (chainReference) =>
        resolveChainNumericId(chainReference, chains, portfolioChains) ===
        rowNumericChainId,
    );
    if (assetMatchesNumericChainId) {
      return true;
    }
  }

  const rowChain = resolveEvmChainForChainReference(rowChainReference, chains);
  const assetChain = resolveAssetEvmChain(asset, chains);

  if (rowChain && assetChain) {
    return chainIdsMatch(rowChain.chainId, assetChain.chainId);
  }

  return getChainReferencesFromAsset(asset).some((chainReference) =>
    chainIdsMatch(chainReference, rowChainReference),
  );
};

const isNativeCanonicalAsset = (asset: PortfolioCanonicalAsset): boolean => {
  if (asset.isNative) {
    return true;
  }

  const parts = asset.assetId.split(':');
  return parts[0] === 'evm' && parts[1] === 'native';
};

export const portfolioRowMatchesCanonicalAsset = (
  row: PortfolioFlowRow,
  asset: PortfolioCanonicalAsset,
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): boolean => {
  const parsedRow = parsePortfolioEvmRowKey(row);
  if (!parsedRow || asset.ecosystem !== 'evm') {
    return false;
  }

  const normalizedSymbol = row.symbol.toUpperCase();
  if (asset.symbol.toUpperCase() !== normalizedSymbol) {
    return false;
  }

  if (parsedRow.contractAddress) {
    const assetContractAddress = getContractAddressFromAssetId(asset.assetId);
    if (assetContractAddress !== parsedRow.contractAddress) {
      return false;
    }

    return assetChainMatchesRow(
      asset,
      parsedRow.chainReference,
      chains,
      portfolioChains,
    );
  }

  if (!isNativeCanonicalAsset(asset)) {
    return false;
  }

  if (getContractAddressFromAssetId(asset.assetId)) {
    return false;
  }

  return assetChainMatchesRow(
    asset,
    parsedRow.chainReference,
    chains,
    portfolioChains,
  );
};

type CanonicalAssetLookup = {
  firstByEcosystemAndSymbol: Map<string, PortfolioCanonicalAsset>;
  evmBySymbol: Map<string, PortfolioCanonicalAsset[]>;
  evmByContract: Map<string, PortfolioCanonicalAsset[]>;
  assetIds: Set<string>;
};

const canonicalAssetLookups = new WeakMap<
  readonly PortfolioCanonicalAsset[],
  CanonicalAssetLookup
>();

const pushCanonicalAssetBucket = (
  buckets: Map<string, PortfolioCanonicalAsset[]>,
  key: string,
  asset: PortfolioCanonicalAsset,
) => {
  const bucket = buckets.get(key);
  if (bucket) {
    bucket.push(asset);
    return;
  }

  buckets.set(key, [asset]);
};

/**
 * Indexes one catalog array in source order. Later calls with the same array
 * reuse it, and the first matching asset still wins.
 */
const getCanonicalAssetLookup = (
  assets: readonly PortfolioCanonicalAsset[],
): CanonicalAssetLookup => {
  const cached = canonicalAssetLookups.get(assets);
  if (cached) {
    return cached;
  }

  const lookup: CanonicalAssetLookup = {
    firstByEcosystemAndSymbol: new Map(),
    evmBySymbol: new Map(),
    evmByContract: new Map(),
    assetIds: new Set(),
  };

  for (const asset of assets) {
    const ecosystemAndSymbol = `${asset.ecosystem}:${asset.symbol.toUpperCase()}`;
    if (!lookup.firstByEcosystemAndSymbol.has(ecosystemAndSymbol)) {
      lookup.firstByEcosystemAndSymbol.set(ecosystemAndSymbol, asset);
    }

    lookup.assetIds.add(asset.assetId);

    if (asset.ecosystem !== 'evm') {
      continue;
    }

    pushCanonicalAssetBucket(
      lookup.evmBySymbol,
      asset.symbol.toUpperCase(),
      asset,
    );

    const contractAddress = getContractAddressFromAssetId(asset.assetId);
    if (contractAddress) {
      pushCanonicalAssetBucket(lookup.evmByContract, contractAddress, asset);
    }
  }

  canonicalAssetLookups.set(assets, lookup);
  return lookup;
};

export const resolvePortfolioRowToSwapFromAssetId = (
  row: PortfolioFlowRow,
  swapFromAssets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | undefined => {
  const candidates = getCanonicalAssetLookup(swapFromAssets).evmBySymbol.get(
    row.symbol.toUpperCase(),
  );
  return candidates?.find((asset) =>
    portfolioRowMatchesCanonicalAsset(row, asset, chains, portfolioChains),
  )?.assetId;
};

const resolveEvmPortfolioRowToCanonicalAsset = (
  row: PortfolioFlowRow,
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[],
  portfolioChains: PortfolioChainDisplayRecord = {},
): PortfolioCanonicalAsset | undefined => {
  const parsedRow = parsePortfolioEvmRowKey(row);
  if (!parsedRow) {
    return undefined;
  }

  const lookup = getCanonicalAssetLookup(assets);

  if (parsedRow.contractAddress) {
    return lookup.evmByContract
      .get(parsedRow.contractAddress)
      ?.find((asset) =>
        assetChainMatchesRow(
          asset,
          parsedRow.chainReference,
          chains,
          portfolioChains,
        ),
      );
  }

  return lookup.evmBySymbol.get(row.symbol.toUpperCase())?.find((asset) => {
    if (!isNativeCanonicalAsset(asset)) {
      return false;
    }

    if (getContractAddressFromAssetId(asset.assetId)) {
      return false;
    }

    return assetChainMatchesRow(
      asset,
      parsedRow.chainReference,
      chains,
      portfolioChains,
    );
  });
};

export const getHivePortfolioRowEcosystem = (
  symbol: string,
): 'hive' | 'hive_engine' =>
  HIVE_CORE_SYMBOLS.has(symbol.toUpperCase()) ? 'hive' : 'hive_engine';

export const resolveHivePortfolioRowNetworkLogoUrl = (
  symbol: string,
): string =>
  getHivePortfolioRowEcosystem(symbol) === 'hive'
    ? HIVE_CHAIN_LOGO
    : HIVE_ENGINE_CHAIN_LOGO;

const normalizeChainReference = (
  value: string | null | undefined,
): string | null => {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed.toLowerCase() : null;
};

export const resolveEvmChainForChainReference = (
  chainReference: string | null | undefined,
  chains: EvmChain[],
): EvmChain | undefined => {
  if (!chainReference) {
    return undefined;
  }

  const chainById = chains.find((chain) =>
    chainIdsMatch(chain.chainId, chainReference),
  );
  if (chainById) {
    return chainById;
  }

  const normalizedReference = normalizeChainReference(chainReference);
  if (!normalizedReference) {
    return undefined;
  }

  return chains.find((chain) => {
    const references = [chain.name, chain.network, chain.openSeaChainId];

    return references.some(
      (reference) => normalizeChainReference(reference) === normalizedReference,
    );
  });
};

export const resolveEvmChainLogoUrl = (
  chainId: string | null | undefined,
  chains: EvmChain[],
): string | null =>
  resolveEvmChainForChainReference(chainId, chains)?.logo ?? null;

export const resolvePortfolioRowToCanonicalAsset = (
  row: PortfolioFlowRow,
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): PortfolioCanonicalAsset | undefined => {
  const parsedEvmRow = parsePortfolioEvmRowKey(row);
  if (parsedEvmRow) {
    return resolveEvmPortfolioRowToCanonicalAsset(
      row,
      assets,
      chains,
      portfolioChains,
    );
  }

  const normalizedSymbol = row.symbol.toUpperCase();
  const ecosystem = getHivePortfolioRowEcosystem(row.symbol);
  return getCanonicalAssetLookup(assets).firstByEcosystemAndSymbol.get(
    `${ecosystem}:${normalizedSymbol}`,
  );
};

export const resolvePortfolioRowToCanonicalAssetId = (
  row: PortfolioFlowRow,
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | undefined =>
  resolvePortfolioRowToCanonicalAsset(row, assets, chains, portfolioChains)
    ?.assetId;

export const buildPortfolioFromSelectOptions = (
  rows: PortfolioFlowRow[],
  options: { retainedRowKey?: string } = {},
): PortfolioFlowSelectOption[] =>
  rows
    .filter((row) =>
      hasPositivePortfolioBalance(getPortfolioRowAvailableBalance(row)) ||
      row.key === options.retainedRowKey,
    )
    .filter((row) => !row.isTestnet)
    .filter((row) => !isPortfolioSwapExcludedSymbol(row.symbol))
    .map((row) => {
      const formattedBalance = formatPortfolioAvailableBalance(
        getPortfolioRowAvailableBalance(row),
        row.decimals,
      );
      return {
        value: row.key,
        label: row.network
          ? `${row.symbol} - ${row.network} (${formattedBalance})`
          : `${row.symbol} (${formattedBalance})`,
      };
    });

export const resolveCanonicalAssetNetworkLabel = (
  asset: PortfolioCanonicalAsset,
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string =>
  resolveSharedCanonicalAssetNetworkLabel(asset, portfolioChains, (chainId) =>
    resolveEvmChainForChainReference(chainId, chains)?.name ?? null,
  );

export const resolveCanonicalAssetNetworkLogoUrl = (
  asset: PortfolioCanonicalAsset,
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | null => {
  if (asset.ecosystem === 'hive') {
    return HIVE_CHAIN_LOGO;
  }

  if (asset.ecosystem === 'hive_engine') {
    return HIVE_ENGINE_CHAIN_LOGO;
  }

  const portfolioChain = resolvePortfolioChainDisplay(
    asset.chainId,
    portfolioChains,
  );
  if (portfolioChain?.logoUrl) {
    return portfolioChain.logoUrl;
  }

  return resolveEvmChainForChainReference(asset.chainId, chains)?.logo ?? null;
};

export const buildCanonicalAssetSelectOptions = (
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): PortfolioFlowSelectOption[] =>
  assets.map((asset) => ({
    value: asset.assetId,
    label: `${asset.symbol} - ${resolveCanonicalAssetNetworkLabel(asset, chains, portfolioChains)}`,
  }));

export type PortfolioAssetChainFilterOption = {
  value: string;
  label: string;
  /** Three-character abbreviation of the chain name for compact chips. */
  chipLabel: string;
  key: string;
  img?: string;
  imgChip?: SVGIcons;
};

const HIVE_CHAIN_LOGO = '/assets/images/wallet/hive-logo.svg';
const HIVE_ENGINE_CHAIN_LOGO = '/assets/images/wallet/hive-engine.svg';

const isDestinationOnlyChainFilterValue = (filterValue: string): boolean =>
  filterValue.startsWith('utxo:') ||
  filterValue.startsWith('svm:') ||
  filterValue.startsWith('mvm:') ||
  filterValue.startsWith('tvm:') ||
  filterValue.startsWith('external:');

const shouldReplaceChainFilterOption = (
  currentValue: string,
  incomingValue: string,
): boolean =>
  isDestinationOnlyChainFilterValue(incomingValue) &&
  !isDestinationOnlyChainFilterValue(currentValue);

export const abbreviatePortfolioChainFilterChipLabel = (label: string): string => {
  const normalized = label.replace(/[^a-zA-Z0-9]/g, '');
  if (!normalized) {
    return label.trim().slice(0, 3).toUpperCase();
  }

  return normalized.slice(0, 3).toUpperCase();
};

export const buildCanonicalAssetChainFilterOptions = (
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): PortfolioAssetChainFilterOption[] => {
  const optionsByIdentity = new Map<
    string,
    Omit<PortfolioAssetChainFilterOption, 'chipLabel'> & { rankScore: number }
  >();

  for (const asset of assets) {
    const value = buildCanonicalAssetChainFilterValue(asset);
    if (!value) {
      continue;
    }

    const identity = getCanonicalAssetChainFilterIdentity(value);
    const existing = optionsByIdentity.get(identity);
    if (existing && !shouldReplaceChainFilterOption(existing.value, value)) {
      continue;
    }

    if (value === HIVE_CHAIN_FILTER_VALUE) {
      optionsByIdentity.set(identity, {
        value,
        label: 'Hive',
        key: value,
        img: HIVE_CHAIN_LOGO,
        rankScore: getPortfolioChainDisplayRankScore(
          resolvePortfolioChainDisplay(HIVE_CHAIN_FILTER_VALUE, portfolioChains),
        ),
      });
      continue;
    }

    if (value === HIVE_ENGINE_CHAIN_FILTER_VALUE) {
      optionsByIdentity.set(identity, {
        value,
        label: 'Hive Engine',
        key: value,
        img: HIVE_ENGINE_CHAIN_LOGO,
        rankScore: getPortfolioChainDisplayRankScore(
          resolvePortfolioChainDisplay(
            HIVE_ENGINE_CHAIN_FILTER_VALUE,
            portfolioChains,
          ),
        ),
      });
      continue;
    }

    if (isDestinationOnlyChainFilterValue(value)) {
      const [ecosystem, chainId] = value.split(':');
      const portfolioChain = resolvePortfolioChainDisplay(chainId, portfolioChains);
      optionsByIdentity.set(identity, {
        value,
        label:
          portfolioChain?.name ??
          (chainId ? chainId.charAt(0).toUpperCase() + chainId.slice(1) : ecosystem),
        key: value,
        img: portfolioChain?.logoUrl ?? undefined,
        rankScore: getPortfolioChainDisplayRankScore(portfolioChain),
      });
      continue;
    }

    const chainId = value.slice(EVM_CHAIN_FILTER_PREFIX.length);
    const portfolioChain = resolvePortfolioChainDisplay(chainId, portfolioChains);
    const chain = resolveEvmChainForChainReference(chainId, chains);
    optionsByIdentity.set(identity, {
      value,
      label: portfolioChain?.name ?? chain?.name ?? asset.chainId ?? chainId,
      key: value,
      img: portfolioChain?.logoUrl ?? chain?.logo,
      imgChip: chain?.testnet ? SVGIcons.EVM_CHAIN_TESTNET : undefined,
      rankScore: getPortfolioChainDisplayRankScore(portfolioChain),
    });
  }

  return [...optionsByIdentity.values()]
    .sort((left, right) => {
      const rankDiff = right.rankScore - left.rankScore;
      if (rankDiff !== 0) {
        return rankDiff;
      }

      return left.label.localeCompare(right.label);
    })
    .map(({ rankScore: _rankScore, ...option }) => ({
      ...option,
      chipLabel:
        option.value === HIVE_ENGINE_CHAIN_FILTER_VALUE
          ? 'HE'
          : abbreviatePortfolioChainFilterChipLabel(option.label),
    }));
};

/**
 * Quick chips pin Keychain-supported networks first. Swap-catalog chain ids are often
 * slugs (`ethereum`) while wallet defaults use hex/decimal ids (`0x1` / `1`), so matching
 * goes through {@link resolveEvmChainForChainReference} rather than raw identity equality.
 */
export const buildQuickPortfolioChainFilterOptions = (
  chainOptions: PortfolioAssetChainFilterOption[],
  supportedEvmChains: EvmChain[],
  maxCount: number,
): PortfolioAssetChainFilterOption[] => {
  const pinned: PortfolioAssetChainFilterOption[] = [];
  const pinnedValues = new Set<string>();

  const pinOption = (
    option: PortfolioAssetChainFilterOption | undefined,
  ): void => {
    if (!option || pinnedValues.has(option.value)) {
      return;
    }

    pinned.push(option);
    pinnedValues.add(option.value);
  };

  const optionsByIdentity = new Map(
    chainOptions.map((option) => [
      getCanonicalAssetChainFilterIdentity(option.value),
      option,
    ]),
  );

  pinOption(optionsByIdentity.get(HIVE_CHAIN_FILTER_VALUE));
  pinOption(optionsByIdentity.get(HIVE_ENGINE_CHAIN_FILTER_VALUE));

  const activeSupportedChains = supportedEvmChains.filter(
    (chain) => chain.active !== false,
  );

  for (const supportedChain of activeSupportedChains) {
    const matchingOption = chainOptions.find((option) => {
      if (pinnedValues.has(option.value)) {
        return false;
      }

      const identity = getCanonicalAssetChainFilterIdentity(option.value);
      if (
        identity === HIVE_CHAIN_FILTER_VALUE ||
        identity === HIVE_ENGINE_CHAIN_FILTER_VALUE
      ) {
        return false;
      }

      const resolved = resolveEvmChainForChainReference(
        identity,
        activeSupportedChains,
      );
      return (
        !!resolved && chainIdsMatch(resolved.chainId, supportedChain.chainId)
      );
    });

    pinOption(matchingOption);
  }

  const remainder = chainOptions.filter(
    (option) => !pinnedValues.has(option.value),
  );

  return [...pinned, ...remainder].slice(0, maxCount);
};

export const filterCanonicalAssets = (
  assets: PortfolioCanonicalAsset[],
  options: {
    textFilter?: string;
    chainFilter?: string;
    maxResults?: number;
    chains?: EvmChain[];
    portfolioChains?: PortfolioChainDisplayRecord;
  } = {},
): { assets: PortfolioCanonicalAsset[]; totalMatches: number } =>
  filterSharedCanonicalAssets(assets, options, (chainId) =>
    resolveEvmChainForChainReference(chainId, options.chains ?? [])?.name ?? null,
  );

export type PortfolioSwapLastUsedAssets = {
  fromAssetId: string;
  toAssetId: string;
};

export const getDefaultSelectOptionValue = (
  options: PortfolioFlowSelectOption[],
  preferredValue?: string | null,
): string => {
  if (
    preferredValue &&
    options.some((option) => option.value === preferredValue)
  ) {
    return preferredValue;
  }

  return options[0]?.value ?? '';
};

const isHivePortfolioRow = (row: PortfolioFlowRow): boolean =>
  row.isHive === true || row.key.startsWith('hive:');

const isHiveNativeGasRow = (row: PortfolioFlowRow): boolean =>
  isHivePortfolioRow(row) && row.symbol.toUpperCase() === 'HIVE';

const getPortfolioRowUsdValue = (row: PortfolioFlowRow): number =>
  typeof row.usdValue === 'number' && Number.isFinite(row.usdValue)
    ? row.usdValue
    : 0;

const pickHighestUsdPortfolioRow = (
  rows: PortfolioFlowRow[],
): PortfolioFlowRow | undefined => {
  if (rows.length === 0) {
    return undefined;
  }

  return rows.reduce((highest, row) =>
    getPortfolioRowUsdValue(row) > getPortfolioRowUsdValue(highest)
      ? row
      : highest,
  );
};

const rowMatchesActiveChain = (
  row: PortfolioFlowRow,
  activeChain: Pick<Chain, 'type' | 'chainId'>,
): boolean => {
  if (activeChain.type === ChainType.HIVE) {
    return isHivePortfolioRow(row);
  }

  if (activeChain.type !== ChainType.EVM) {
    return false;
  }

  const parsedRow = parsePortfolioEvmRowKey(row);
  if (!parsedRow) {
    return false;
  }

  return chainIdsMatch(parsedRow.chainReference, activeChain.chainId);
};

const hasNativeGasBalanceForRow = (
  row: PortfolioFlowRow,
  allRows: PortfolioFlowRow[],
): boolean => {
  if (isHivePortfolioRow(row)) {
    return allRows.some(
      (item) =>
        isHiveNativeGasRow(item) && hasPositivePortfolioBalance(item.balance),
    );
  }

  const parsedRow = parsePortfolioEvmRowKey(row);
  if (!parsedRow) {
    return false;
  }

  return allRows.some((item) => {
    const parsedItem = parsePortfolioEvmRowKey(item);
    return (
      parsedItem !== null &&
      parsedItem.contractAddress === null &&
      chainIdsMatch(parsedItem.chainReference, parsedRow.chainReference) &&
      hasPositivePortfolioBalance(item.balance)
    );
  });
};

export const resolveDefaultSwapFromSelectOptionValue = (
  options: PortfolioFlowSelectOption[],
  rows: PortfolioFlowRow[],
  activeChain?: Pick<Chain, 'type' | 'chainId'> | null,
): string | undefined => {
  const optionValues = new Set(options.map((option) => option.value));
  const eligibleRows = rows.filter((row) => optionValues.has(row.key));
  const gasCapableRows = eligibleRows.filter((row) =>
    hasNativeGasBalanceForRow(row, rows),
  );

  if (
    activeChain &&
    (activeChain.type === ChainType.HIVE || activeChain.type === ChainType.EVM)
  ) {
    const activeChainRows = gasCapableRows.filter((row) =>
      rowMatchesActiveChain(row, activeChain),
    );
    if (activeChainRows.some((row) => getPortfolioRowUsdValue(row) > 0)) {
      return pickHighestUsdPortfolioRow(activeChainRows)?.key;
    }
  }

  return pickHighestUsdPortfolioRow(gasCapableRows)?.key;
};

const HIVE_CORE_SWAP_SYMBOLS = new Set(['HIVE', 'HBD']);

export const resolveRequestedSwapToAssetId = (
  request: {
    symbol: string;
    ecosystem: 'hive' | 'evm';
    chainId?: string;
    contractAddress?: string;
  },
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | undefined => {
  const symbol = request.symbol.trim().toUpperCase();
  if (!symbol) {
    return undefined;
  }

  const contractAddress = request.contractAddress?.trim().toLowerCase();
  const match = assets.find((asset) => {
    if (
      isPortfolioSwapExcludedAsset(asset) ||
      asset.symbol.toUpperCase() !== symbol
    ) {
      return false;
    }

    if (request.ecosystem === 'hive') {
      const ecosystem = HIVE_CORE_SWAP_SYMBOLS.has(symbol)
        ? 'hive'
        : 'hive_engine';
      return asset.ecosystem === ecosystem;
    }

    if (asset.ecosystem !== 'evm') {
      return false;
    }

    if (
      request.chainId &&
      !assetChainMatchesRow(asset, request.chainId, chains, portfolioChains)
    ) {
      return false;
    }

    const assetAddress = (
      asset.address ??
      getContractAddressFromAssetId(asset.assetId) ??
      ''
    ).toLowerCase();
    if (contractAddress) {
      return assetAddress === contractAddress;
    }

    return isNativeCanonicalAsset(asset);
  });

  return match?.assetId;
};

export const resolveSwapFromOptionAssetId = (
  optionValue: string,
  rows: PortfolioFlowRow[],
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
  swapSourceAssets: PortfolioCanonicalAsset[] = [],
): string | undefined => {
  const row = rows.find((item) => item.key === optionValue);
  if (row && swapSourceAssets.length > 0) {
    const swapFromAssetId = resolvePortfolioRowToSwapFromAssetId(
      row,
      swapSourceAssets,
      chains,
      portfolioChains,
    );
    if (swapFromAssetId) {
      return swapFromAssetId;
    }
  }

  return resolveFromRowKeyToCanonicalAssetId(
    optionValue,
    rows,
    assets,
    chains,
    portfolioChains,
  );
};

export const isSwapFromTokenReadyToSelect = ({
  hasLoadedLastUsedSwapAssets,
  lastUsedFromOptionValue,
  fromAssetOptions,
  rows,
  activeChain,
  finishedEvmChainIds,
  hasLoadedAllPortfolioBalances,
}: {
  hasLoadedLastUsedSwapAssets: boolean;
  lastUsedFromOptionValue?: string;
  fromAssetOptions: PortfolioFlowSelectOption[];
  rows: PortfolioFlowRow[];
  activeChain?: Pick<Chain, 'type' | 'chainId'> | null;
  finishedEvmChainIds: string[];
  hasLoadedAllPortfolioBalances: boolean;
}): boolean => {
  if (!hasLoadedLastUsedSwapAssets) {
    return false;
  }

  if (lastUsedFromOptionValue) {
    return true;
  }

  if (hasLoadedAllPortfolioBalances) {
    return true;
  }

  if (
    !activeChain ||
    activeChain.type !== ChainType.EVM ||
    !finishedEvmChainIds.some((chainId) =>
      chainIdsMatch(chainId, activeChain.chainId),
    )
  ) {
    return false;
  }

  const optionValues = new Set(fromAssetOptions.map((option) => option.value));
  return rows.some(
    (row) =>
      optionValues.has(row.key) && rowMatchesActiveChain(row, activeChain),
  );
};

export const getLastUsedSwapAssets =
  async (): Promise<PortfolioSwapLastUsedAssets | null> => {
    const lastUsed = await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.PORTFOLIO_SWAP_LAST_USED_ASSETS,
    );
    if (
      !lastUsed ||
      typeof lastUsed.fromAssetId !== 'string' ||
      typeof lastUsed.toAssetId !== 'string' ||
      !lastUsed.fromAssetId ||
      !lastUsed.toAssetId
    ) {
      return null;
    }

    return {
      fromAssetId: lastUsed.fromAssetId,
      toAssetId: lastUsed.toAssetId,
    };
  };

export const saveLastUsedSwapAssets = async (
  fromAssetId: string,
  toAssetId: string,
): Promise<void> => {
  if (!fromAssetId || !toAssetId) {
    return;
  }

  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.PORTFOLIO_SWAP_LAST_USED_ASSETS,
    { fromAssetId, toAssetId },
  );
};

export const resolveFromSelectOptionValueForAssetId = (
  preferredAssetId: string | null | undefined,
  options: PortfolioFlowSelectOption[],
  rows: PortfolioFlowRow[],
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
  swapSourceAssets: PortfolioCanonicalAsset[] = [],
): string | undefined => {
  if (!preferredAssetId) {
    return undefined;
  }

  if (options.some((option) => option.value === preferredAssetId)) {
    return preferredAssetId;
  }

  for (const option of options) {
    const row = rows.find((item) => item.key === option.value);
    if (!row) {
      continue;
    }

    const swapFromAssetId =
      swapSourceAssets.length > 0
        ? resolvePortfolioRowToSwapFromAssetId(
            row,
            swapSourceAssets,
            chains,
            portfolioChains,
          )
        : undefined;
    const resolvedAssetId =
      swapFromAssetId ??
      resolvePortfolioRowToCanonicalAssetId(
        row,
        assets,
        chains,
        portfolioChains,
      );

    if (resolvedAssetId === preferredAssetId) {
      return option.value;
    }
  }

  return undefined;
};

export const resolveFromRowKeyToCanonicalAssetId = (
  rowKey: string,
  rows: PortfolioFlowRow[],
  assets: PortfolioCanonicalAsset[],
  chains: EvmChain[] = [],
  portfolioChains: PortfolioChainDisplayRecord = {},
): string | undefined => {
  const row = rows.find((item) => item.key === rowKey);
  if (!row) {
    return getCanonicalAssetLookup(assets).assetIds.has(rowKey)
      ? rowKey
      : undefined;
  }

  return resolvePortfolioRowToCanonicalAssetId(
    row,
    assets,
    chains,
    portfolioChains,
  );
};

export type {
  PortfolioFlowAccountKind,
  PortfolioRecipientAddressKind,
} from 'hive-keychain-commons/lib/portfolio/portfolio-recipient.utils';

const {
  isValidPortfolioRecipientAddress,
  resolvePortfolioToAddress,
  resolvePortfolioQuoteToAddress,
} = createPortfolioRecipientValidation((address) =>
  EvmAddressUtils.isValidEvmAddress(address),
);

export const isDestinationOnlyPortfolioEcosystem =
  isSharedDestinationOnlyPortfolioEcosystem;
export const filterActionableSwapSourceAssets =
  filterSharedActionableSwapSourceAssets;
export const isHivePortfolioEcosystem = isSharedHivePortfolioEcosystem;
export const resolvePortfolioFlowAccountKindForAsset =
  resolveSharedPortfolioFlowAccountKindForAsset;
export const PORTFOLIO_RECIPIENT_OTHER_VALUE =
  SHARED_PORTFOLIO_RECIPIENT_OTHER_VALUE;
export const resolvePortfolioRecipientFromAsset =
  resolveSharedPortfolioRecipientFromAsset;
export const requiresPortfolioRecipientAddress =
  requiresSharedPortfolioRecipientAddress;
export const requiresPortfolioRecipientAddressForMode =
  requiresSharedPortfolioRecipientAddressForMode;
export const resolvePortfolioRecipientAddressKind =
  resolveSharedPortfolioRecipientAddressKind;
export const resolvePortfolioRecipientAccountKind =
  resolveSharedPortfolioRecipientAccountKind;
export const resolvePortfolioRecipientAddressLabelKey =
  resolveSharedPortfolioRecipientAddressLabelKey;
export const normalizePortfolioRecipientAddress =
  normalizeSharedPortfolioRecipientAddress;
export const resolvePortfolioQuotePlaceholderAddress =
  resolveSharedPortfolioQuotePlaceholderAddress;

export {
  isValidPortfolioRecipientAddress,
  resolvePortfolioToAddress,
  resolvePortfolioQuoteToAddress,
};

export const PortfolioFlowUtils = {
  abbreviatePortfolioChainFilterChipLabel,
  buildCanonicalAssetChainFilterOptions,
  buildCanonicalAssetChainFilterValue,
  buildCanonicalAssetSelectOptions,
  buildQuickPortfolioChainFilterOptions,
  buildPortfolioFromSelectOptions,
  filterActionableSwapSourceAssets,
  filterCanonicalAssets,
  filterToAssetsByFromAsset,
  isDestinationOnlyPortfolioEcosystem,
  isEligibleToAssetForFromAsset,
  isHivePortfolioEcosystem,
  resolvePortfolioFlowAccountKindForAsset,
  isPortfolioSwapExcludedAsset,
  isPortfolioSwapExcludedSymbol,
  isValidPortfolioRecipientAddress,
  formatPortfolioQuoteFromAmount,
  formatPortfolioAvailableBalance,
  getPortfolioRowAvailableBalance,
  formatPortfolioAmountUsdHint,
  formatPortfolioUsdValue,
  formatPortfolioHiveEngineBalanceBreakdown,
  formatPortfolioTokenBalance,
  getDefaultSelectOptionValue,
  resolveDefaultSwapFromSelectOptionValue,
  resolveRequestedSwapToAssetId,
  resolveSwapFromOptionAssetId,
  isSwapFromTokenReadyToSelect,
  getHivePortfolioRowEcosystem,
  getHiveTokenIcon,
  getLastUsedSwapAssets,
  getPortfolioHiveEngineBalanceBreakdownItems,
  resolveHivePortfolioRowNetworkLogoUrl,
  hasPortfolioHiveEngineBalanceBreakdown,
  hasPositivePortfolioBalance,
  resolveCanonicalAssetNetworkLabel,
  resolveCanonicalAssetNetworkLogoUrl,
  resolveEvmChainForChainReference,
  resolveEvmChainLogoUrl,
  portfolioRowMatchesCanonicalAsset,
  resolvePortfolioRowToSwapFromAssetId,
  resolveFromRowKeyToCanonicalAssetId,
  resolveFromSelectOptionValueForAssetId,
  resolveHiveTokenDecimals,
  resolvePortfolioQuoteFromAmountDecimals,
  normalizePortfolioRecipientAddress,
  requiresPortfolioRecipientAddress,
  requiresPortfolioRecipientAddressForMode,
  resolvePortfolioQuotePlaceholderAddress,
  resolvePortfolioRecipientFromAsset,
  resolvePortfolioQuoteToAddress,
  resolvePortfolioRecipientAccountKind,
  resolvePortfolioRecipientAddressKind,
  resolvePortfolioRecipientAddressLabelKey,
  resolvePortfolioRowToCanonicalAsset,
  resolvePortfolioRowToCanonicalAssetId,
  resolvePortfolioToAddress,
  saveLastUsedSwapAssets,
  sortCanonicalAssetsByPriceUsd,
  sortCanonicalAssetsByRank,
};
