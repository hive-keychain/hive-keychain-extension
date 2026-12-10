import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequestPermission } from '@background/evm/evm-methods/evm-permission.list';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
export type { ProviderRpcErrorItem } from 'hive-keychain-commons/lib/evm/provider-errors.utils';
export {
  ProviderRpcErrorList,
  getErrorFromEtherJS,
  getEvmProviderRpcError,
  getEvmProviderRpcFullError,
  getUnrecognizedChainIdError,
} from 'hive-keychain-commons/lib/evm/provider-errors.utils';

export interface RequestArguments {
  id?: string;
  method: EvmRequestMethod;
  params?: unknown[] | object;
}

export interface EIP6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

export interface EvmRequest<T = any> {
  request_id: number;
  method: EvmRequestMethod;
  params: T[];
  chainId?: string;
}

export const EVM_SUBSCRIPTION_PORT_NAME = 'evm-subscription';

export enum EvmEventName {
  REQUEST = 'evmRequest',
  INITIALIZED = '_initialized',
  ACCOUNT_CHANGED = 'accountsChanged',
  CHAIN_CHANGED = 'chainChanged',
  GET_CHAIN_FROM_PROVIDER = 'getChainFromProvider',
  SEND_BACK_CHAIN_TO_BACKGROUND = 'sendBackChainToBackground',
  INITIALIZE_PROVIDER_REQUEST = 'initializeProviderRequest',
  INITIALIZE_PROVIDER_RESPONSE = 'initializeProviderResponse',
  ETH_SUBSCRIPTION = 'ethSubscription',
  ETH_SUBSCRIPTION_HOLD = 'ethSubscriptionHold',
  ETH_SUBSCRIPTION_RELEASE = 'ethSubscriptionRelease',
}

export type EvmEventScope =
  | { kind: 'tab'; tabId: number }
  | { kind: 'origin'; origin: string; tabId?: number }
  | { kind: 'global' };

export interface RoutedEvmEvent {
  eventType: EvmEventName;
  args?: any;
  scope: EvmEventScope;
}

export interface EvmDappInfo {
  origin: string;
  domain: string;
  protocol: string;
  logo: string;
  requestSource?: PendingRequestSource;
}
export interface KeychainEvmRequestWrapper {
  command: BackgroundCommand;
  dappInfo: EvmDappInfo;
  request: EvmRequest;
  request_id: number;
  documentIdentity: string;
  lifecycleId?: string;
}

export interface ProviderRpcError extends Error {
  message: string;
  code: number;
  data?: unknown;
}

export interface EvmWalletPermissions {
  [origin: string]: EvmWalletOriginPermissions;
}

export type EvmWalletOriginPermissions = {
  [key in EvmRequestPermission]?: string[];
};
