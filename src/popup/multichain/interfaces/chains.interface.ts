import type { EvmTransactionType } from '@popup/evm/interfaces/evm-transactions.interface';
import type {
  Chain,
  ChainType,
  EvmChain as SharedEvmChain,
} from 'hive-keychain-commons/lib/evm/chains.interface';

export {
  BlockExplorerType,
  ChainType,
} from 'hive-keychain-commons/lib/evm/chains.interface';
export type {
  BlockExplorer,
  Chain,
  EvmMainToken,
  MultichainRpc,
} from 'hive-keychain-commons/lib/evm/chains.interface';

export interface HiveMainTokens {
  hbd: string;
  hive: string;
  hp: string;
}

export interface EvmChain extends SharedEvmChain {
  providers?: EvmProviders;
  defaultTransactionType: EvmTransactionType;
  onlyCustomFee?: boolean;
  customMinGasPriceInGwei?: string;
  addTokensManually?: boolean;
  disableTokensAndHistoryAutoLoading?: boolean;
  manualDiscoverAvailable?: boolean;
  openSeaChainId?: string;
  manualLoadHistory?: boolean;
}

export interface EvmProviders {}

export interface HiveChain extends Chain {
  type: ChainType.HIVE;
  mainTokens: HiveMainTokens;
}
