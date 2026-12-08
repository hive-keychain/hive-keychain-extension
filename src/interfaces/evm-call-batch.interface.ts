import type { EvmCallReceipt } from 'hive-keychain-commons/lib/evm/transaction-submission.interface';
export type {
  EvmCallReceipt,
  EvmSubmissionTransaction,
  EvmTransactionSubmission,
} from 'hive-keychain-commons/lib/evm/transaction-submission.interface';

export interface EvmCallCapability {
  optional?: boolean;
  [key: string]: unknown;
}

export interface EvmCall {
  to?: string;
  data?: string;
  value?: string;
  capabilities?: Record<string, EvmCallCapability>;
}

export interface EvmSendCallsParams {
  version: '2.0.0';
  id?: string;
  from?: string;
  chainId: string;
  atomicRequired: boolean;
  calls: EvmCall[];
  capabilities?: Record<string, EvmCallCapability>;
}

export interface EvmCallFees {
  gasLimit: string;
  type: number;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
}

export interface EvmPreparedCall extends EvmCall, EvmCallFees {}

export interface EvmCallBatchPreview {
  from: string;
  chainId: string;
  symbol: string;
  chainName: string;
  calls: EvmPreparedCall[];
  maxFee: string;
  value: string;
  balance: string;
}

export interface EvmCallsStatus {
  version: '2.0.0';
  id: string;
  chainId: string;
  atomic: false;
  status: number;
  receipts: EvmCallReceipt[];
}
