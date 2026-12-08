import { EvmTransactionType } from '@popup/evm/interfaces/evm-transactions.interface';
import { ethers } from 'ethers';
import type { RpcGasOracleEstimates } from 'hive-keychain-commons/lib/evm/gas-fee.interface';
import {
  EIP1559_TIER_SETTINGS,
  fallbackPriorityFeeWei,
  LEGACY_TIER_MULTIPLIERS,
  MIN_SUGGESTED_PRIORITY_FEE_GWEI,
} from 'hive-keychain-commons/lib/evm/rpc-gas-tiers.utils';
import { gasFeeCalculator } from './gas-fee-calculator.utils';
import Logger from 'src/utils/logger.utils';

export type { RpcGasOracleEstimates } from 'hive-keychain-commons/lib/evm/gas-fee.interface';

const tiers = gasFeeCalculator.rpcTiers;

const getMaxPriorityFeePerGasWei = async (
  provider: ethers.JsonRpcApiProvider,
  gasPriceWei?: bigint,
): Promise<bigint> => {
  try {
    const result = await provider.send('eth_maxPriorityFeePerGas', []);
    if (result != null && result !== '0x0') {
      return BigInt(result);
    }
  } catch {
    // Fall through to gas price fraction.
  }

  return fallbackPriorityFeeWei(gasPriceWei);
};

const fetchEip1559Tiers = async (
  provider: ethers.JsonRpcApiProvider,
): Promise<RpcGasOracleEstimates | null> => {
  const block = await provider.getBlock('latest');
  if (!block?.baseFeePerGas) {
    return null;
  }

  const feeData = await provider.getFeeData();
  const gasPriceWei = feeData.gasPrice ?? undefined;
  const priorityFeeWei = await getMaxPriorityFeePerGasWei(
    provider,
    gasPriceWei,
  );
  return tiers.fromBaseFee(block.baseFeePerGas, priorityFeeWei);
};

const fetchLegacyTiers = async (
  provider: ethers.JsonRpcApiProvider,
): Promise<RpcGasOracleEstimates | null> => {
  const feeData = await provider.getFeeData();
  const gasPriceWei = feeData.gasPrice;
  if (!gasPriceWei || gasPriceWei <= BigInt(0)) {
    return null;
  }

  return tiers.fromGasPrice(gasPriceWei);
};

const fetchTiers = async (
  provider: ethers.JsonRpcApiProvider,
  txType: EvmTransactionType,
): Promise<RpcGasOracleEstimates | null> => {
  try {
    if (txType === EvmTransactionType.EIP_1559) {
      const eip1559Tiers = await fetchEip1559Tiers(provider);
      if (eip1559Tiers) {
        return eip1559Tiers;
      }
    }

    return await fetchLegacyTiers(provider);
  } catch (error) {
    Logger.error('RpcGasFeeEstimator.fetchTiers failed', error);
    return null;
  }
};

export const RpcGasFeeEstimator = {
  fetchTiers,
  MIN_SUGGESTED_PRIORITY_FEE_GWEI,
  EIP1559_TIER_SETTINGS,
  LEGACY_TIER_MULTIPLIERS,
};
