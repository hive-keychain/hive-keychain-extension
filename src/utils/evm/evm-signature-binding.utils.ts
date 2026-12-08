import {
  compareChainIds,
  toDecimalChainId,
  toHexChainId,
} from 'hive-keychain-commons/lib/evm/chain-id.utils';
import {
  createSiweBindingUtils,
  isSpendingPermitPrimaryType,
} from 'hive-keychain-commons/lib/evm/siwe-binding.utils';

export type {
  ChainIdBinding,
} from 'hive-keychain-commons/lib/evm/chain-id.utils';
export type {
  ParsedSiweMessage,
  SiweBindingContext,
  SiweBindingIssue,
} from 'hive-keychain-commons/lib/evm/siwe-binding.utils';

const { parseSiweMessage, getSiweBindingIssues } = createSiweBindingUtils(URL);

export const EvmSignatureBindingUtils = {
  compareChainIds,
  toHexChainId,
  toDecimalChainId,
  isSpendingPermitPrimaryType,
  parseSiweMessage,
  getSiweBindingIssues,
};
