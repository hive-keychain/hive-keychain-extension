export type PendingRequestChain = 'hive' | 'evm';

export type PendingApprovalStage =
  | 'unlock'
  | 'register'
  | 'confirm'
  | 'keyless'
  | 'add-chain'
  | 'applying'
  | 'executing';

export interface PendingApprovalState {
  approvalSessionId?: string;
  // An absent stage means the request is still being prepared.
  approvalStage?: PendingApprovalStage;
}

export type PendingRequestSource = {
  tab: number;
  frameId: number;
  documentId?: string;
  /** Isolated-world identity. Optional only for persisted legacy requests. */
  documentIdentity?: string;
  lifecycleId?: string;
  origin: string;
};
export type PendingRequestLocator = {
  requestId: number;
  tab: number;
  frameId?: number;
  documentId?: string;
  documentIdentity?: string;
  lifecycleId?: string;
  origin: string;
};
