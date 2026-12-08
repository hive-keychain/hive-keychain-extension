import Decimal from 'decimal.js';
import { createGasFeeCalculator } from 'hive-keychain-commons/lib/evm/gas-fee.utils';

export const gasFeeCalculator = createGasFeeCalculator<Decimal>(Decimal);
