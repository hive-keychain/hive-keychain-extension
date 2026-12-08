import {
  coerceWalletTransactionType,
  EvmTransactionType,
  ProviderTransactionData,
} from '@popup/evm/interfaces/evm-transactions.interface';
import {
  FullGasFeeEstimation,
  GasFeeEstimationBase,
} from '@popup/evm/interfaces/gas-fee.interface';
import { EthersUtils } from '@popup/evm/utils/ethers.utils';
import { fetchGasOracle } from '@popup/evm/utils/evm-gas-oracle.utils';
import { EvmRequestsUtils } from '@popup/evm/utils/evm-requests.utils';
import {
  RpcGasFeeEstimator,
  RpcGasOracleEstimates,
} from '@popup/evm/utils/rpc-gas-fee-estimator.utils';
import { Chain, EvmChain } from '@popup/multichain/interfaces/chains.interface';
import Decimal from 'decimal.js';
import { SVGIcons } from 'src/common-ui/icons.enum';
import FormatUtils from 'src/utils/format.utils';
import Logger from 'src/utils/logger.utils';

import {
  isPlausibleGasLimit,
  resolveGasLimit,
  isGasFeeEstimateInvalid,
  isLegacyFeeType,
} from 'hive-keychain-commons/lib/evm/gas-fee.utils';
import { gasFeeCalculator } from './gas-fee-calculator.utils';

const {
  applyChainMinGasPrice,
  getChainMinGasPriceInGwei,
  getCappedLegacyGasPriceInWei,
} = gasFeeCalculator;

const getGasFeeEstimations = async (chain: Chain) => {
  if (chain.isCustom) {
    return null;
  }
  return fetchGasOracle(chain.chainId) as Promise<any>;
};

const resolveGasLimitForEstimate = async (
  chain: EvmChain,
  fromAddress: string,
  transactionData: ProviderTransactionData | undefined,
  providedGasLimit: number | undefined,
): Promise<number> => {
  let estimatedGasLimit: number | undefined;
  try {
    estimatedGasLimit = Number(
      await EthersUtils.getGasLimit(
        chain,
        fromAddress,
        transactionData?.abi,
        transactionData?.signature ?? transactionData?.method,
        transactionData?.args,
        transactionData?.data,
        transactionData?.to,
        transactionData?.value,
      ),
    );
  } catch (error) {
    Logger.warn(
      `On-chain gas limit estimation failed for chain ${chain.chainId}; using fallback limit`,
    );
    estimatedGasLimit = undefined;
  }

  return resolveGasLimit(
    providedGasLimit,
    Number(transactionData?.gasLimit),
    estimatedGasLimit,
    transactionData?.data,
  );
};

const hasDisplayableEstimatedFee = (fee: GasFeeEstimationBase) =>
  fee.estimatedFeeInEth.gt(0);

const hasDisplayableMaxFee = (fee: GasFeeEstimationBase) =>
  fee.maxFeeInEth.gt(0);

const hasDisplayableDuration = (fee: GasFeeEstimationBase) =>
  fee.estimatedMaxDuration.gt(0);

type GasFeeDisplayMode = 'compact' | 'full';

const formatGasFeeValue = (
  value: Decimal,
  decimals = 8,
  mode: GasFeeDisplayMode = 'full',
): string => {
  const formattedValue = FormatUtils.formatCurrencyValue(
    value.toFixed(),
    decimals,
  );
  if (value.gt(0) && new Decimal(formattedValue.replace(/,/g, '')).isZero()) {
    if (mode === 'compact') {
      return '~0';
    }
    const minimumDisplayableValue = new Decimal(1).div(
      new Decimal(10).pow(decimals),
    );
    return `< ${FormatUtils.formatCurrencyValue(
      minimumDisplayableValue.toFixed(),
      decimals,
    )}`;
  }
  return formattedValue;
};

const buildFullEstimationFromEstimates = (
  estimates: RpcGasOracleEstimates,
  type: EvmTransactionType,
  gasLimit: number,
  price: Decimal,
): FullGasFeeEstimation => {
  const { low, medium, aggressive, extraInfo, minGasPriceInGwei } =
    gasFeeCalculator.buildEstimation(estimates, type, gasLimit, price);
  const suggested = {
    ...low,
    icon: SVGIcons.EVM_GAS_FEE_LOW,
    name: 'popup_html_evm_custom_gas_fee_low',
  };
  return {
    suggested,
    low: { ...suggested },
    medium: {
      ...medium,
      icon: SVGIcons.EVM_GAS_FEE_MEDIUM,
      name: 'popup_html_evm_custom_gas_fee_medium',
    },
    aggressive: {
      ...aggressive,
      icon: SVGIcons.EVM_GAS_FEE_HIGH,
      name: 'popup_html_evm_custom_gas_fee_aggressive',
    },
    custom: {
      type: type,
      estimatedFeeInEth: new Decimal(0),
      maxFeeInEth: new Decimal(0),
      estimatedFeeUSD: new Decimal(0),
      maxFeeUSD: new Decimal(0),
      estimatedMaxDuration: new Decimal(0),
      priorityFeeInGwei: new Decimal(0),
      maxFeePerGasInGwei: new Decimal(0),
      gasPriceInGwei: new Decimal(0),
      gasLimit: new Decimal(gasLimit),
      icon: SVGIcons.EVM_GAS_FEE_CUSTOM,
      name: 'popup_html_evm_custom_gas_fee_custom',
    },
    extraInfo,
    minGasPriceInGwei,
  };
};

const buildRpcFallbackCustomFee = async (
  chain: EvmChain,
  type: EvmTransactionType,
  gasLimit: number,
  price: Decimal,
): Promise<FullGasFeeEstimation> => {
  const provider = await EthersUtils.getProvider(chain);
  const feeDataResult = await provider.getFeeData();
  const feeData = feeDataResult.toJSON();

  let maxPriorityFeePerGasWei = feeData.maxPriorityFeePerGas
    ? BigInt(feeData.maxPriorityFeePerGas)
    : BigInt(0);

  if (maxPriorityFeePerGasWei <= BigInt(0)) {
    try {
      const rpcResult = await provider.send('eth_maxPriorityFeePerGas', []);
      if (rpcResult != null && rpcResult !== '0x0') {
        maxPriorityFeePerGasWei = BigInt(rpcResult);
      }
    } catch {
      // Use gas price fraction below.
    }
  }

  const minGasPriceInGwei = getChainMinGasPriceInGwei(chain, type);
  const block = await provider.getBlock('latest');
  const custom = gasFeeCalculator.buildRpcFallback(
    {
      gasPrice: BigInt(feeData.gasPrice || 0),
      maximum: BigInt(feeData.maxFeePerGas || 0),
      priority: maxPriorityFeePerGasWei,
      base: block?.baseFeePerGas,
    },
    type,
    gasLimit,
    price,
    minGasPriceInGwei,
  );
  return {
    custom: {
      ...custom,
      icon: SVGIcons.EVM_GAS_FEE_CUSTOM,
      name: 'popup_html_evm_custom_gas_fee_custom',
    },
    minGasPriceInGwei,
  };
};

const attachDAppSuggestion = async (
  feeResult: FullGasFeeEstimation,
  transactionData: ProviderTransactionData | undefined,
  gasLimit: number,
  price: Decimal,
) => {
  if (
    !transactionData ||
    (!transactionData.gasPrice &&
      !transactionData.maxFeePerGas &&
      !transactionData.maxPriorityFeePerGas)
  ) {
    return feeResult;
  }

  feeResult.suggestedByDApp = await createDAppSuggestionFromTransactionData(
    transactionData,
    gasLimit,
    feeResult,
    price,
  );
  return feeResult;
};

const estimate = async (
  chain: EvmChain,
  fromAddress: string,
  type: EvmTransactionType,
  mainTokenPrice: number,
  gasLimit?: number,
  transactionData?: ProviderTransactionData,
): Promise<FullGasFeeEstimation> => {
  type = coerceWalletTransactionType(type);
  let estimates;
  try {
    estimates = await getGasFeeEstimations(chain);
  } catch (error) {
    Logger.error('Error in gas fee estimation', error);
  }

  const price = new Decimal(mainTokenPrice);
  const resolvedGasLimit = await resolveGasLimitForEstimate(
    chain,
    fromAddress,
    transactionData,
    gasLimit,
  );

  if (!estimates || !estimates.low) {
    const provider = await EthersUtils.getProvider(chain);
    const rpcEstimates = await RpcGasFeeEstimator.fetchTiers(provider, type);

    if (rpcEstimates) {
      const estimatesWithChainMinimum = applyChainMinGasPrice(
        rpcEstimates,
        chain,
        type,
      );
      const fullEstimation = buildFullEstimationFromEstimates(
        estimatesWithChainMinimum,
        type,
        resolvedGasLimit,
        price,
      );
      return attachDAppSuggestion(
        fullEstimation,
        transactionData,
        resolvedGasLimit,
        price,
      );
    }

    const feeResult = await buildRpcFallbackCustomFee(
      chain,
      type,
      resolvedGasLimit,
      price,
    );
    return attachDAppSuggestion(
      feeResult,
      transactionData,
      resolvedGasLimit,
      price,
    );
  }

  const fullEstimation = buildFullEstimationFromEstimates(
    estimates as RpcGasOracleEstimates,
    type,
    resolvedGasLimit,
    price,
  );
  return attachDAppSuggestion(
    fullEstimation,
    transactionData,
    resolvedGasLimit,
    price,
  );
};

const createDAppSuggestionFromTransactionData = async (
  transactionData: ProviderTransactionData,
  gasLimit: number,
  estimates: FullGasFeeEstimation,
  mainTokenPrice: Decimal,
) => {
  const dappGasRaw =
    transactionData.gasLimit != null
      ? Number(transactionData.gasLimit)
      : undefined;
  if (transactionData.gasLimit == null || !isPlausibleGasLimit(dappGasRaw)) {
    transactionData.gasLimit = gasLimit;
  }
  const gasLimitToUse = Number(transactionData.gasLimit);
  const transactionType = coerceWalletTransactionType(transactionData.type);

  if (isLegacyFeeType(transactionType)) {
    if (!transactionData.gasPrice) {
      transactionData.gasPrice = (
        await EvmRequestsUtils.getGasPrice()
      ).toString();
    }
    transactionData.gasPrice = getCappedLegacyGasPriceInWei(
      transactionData.gasPrice,
      estimates.minGasPriceInGwei,
    );
  }
  return {
    ...gasFeeCalculator.buildDappSuggestion(
      transactionData,
      transactionType,
      gasLimitToUse,
      mainTokenPrice,
      estimates.extraInfo?.baseFee?.estimated,
      estimates,
    ),
    icon: SVGIcons.EVM_GAS_FEE_SUGGESTED,
    name: 'popup_html_evm_suggested_by_dapp_gas_fee_custom',
  };
};

export const GasFeeUtils = {
  estimate,
  isGasFeeEstimateInvalid,
  hasDisplayableEstimatedFee,
  hasDisplayableMaxFee,
  hasDisplayableDuration,
  formatGasFeeValue,
};
