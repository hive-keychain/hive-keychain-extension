import { EvmTransactionType } from '@popup/evm/interfaces/evm-transactions.interface';
import Decimal from 'decimal.js';
import { SVGIcons } from 'src/common-ui/icons.enum';

import type {
  FullGasFeeEstimation as SharedFullGasFeeEstimation,
  GasFeeAmounts,
} from 'hive-keychain-commons/lib/evm/gas-fee.interface';
export type { GasFeeEstimationExtraInfo } from 'hive-keychain-commons/lib/evm/gas-fee.interface';
export { EvmFeeTrend } from 'hive-keychain-commons/lib/evm/gas-fee.interface';

export interface GasFeeEstimationBase
  extends GasFeeAmounts<Decimal, EvmTransactionType> {
  deactivated?: boolean;
  icon: SVGIcons;
  name: string;
}

export type FullGasFeeEstimation = SharedFullGasFeeEstimation<
  GasFeeEstimationBase,
  Decimal
>;

export interface CustomGasFeeForm {
  maxBaseFeeInGwei: string;
  maxBaseFeeInEth?: Decimal;
  priorityFeeInGwei: string;
  priorityFeeInEth?: Decimal;
  gasPriceInGwei: string;
  gasPriceInEth?: Decimal;
  gasLimit: string;
  type?: EvmTransactionType;
}
