export type PendingRequestChain = 'hive' | 'evm';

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
