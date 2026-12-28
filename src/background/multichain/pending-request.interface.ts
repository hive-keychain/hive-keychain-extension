import {
  PendingRequestLocator,
  PendingRequestSource,
} from '@interfaces/pending-request.interface';
import { getOriginFromMessageSender } from 'src/utils/browser-origin.utils';

export type {
  PendingRequestChain,
  PendingRequestLocator,
  PendingRequestSource,
} from '@interfaces/pending-request.interface';

export const getPendingRequestSource = (
  sender: chrome.runtime.MessageSender,
  documentIdentity: unknown,
  lifecycleId?: unknown,
): PendingRequestSource | null => {
  const tab = sender.tab?.id;
  const origin = getOriginFromMessageSender(sender);

  if (
    tab === undefined ||
    !origin ||
    typeof documentIdentity !== 'string' ||
    !documentIdentity
  ) {
    return null;
  }

  return {
    tab,
    frameId: sender.frameId ?? 0,
    ...(sender.documentId ? { documentId: sender.documentId } : {}),
    documentIdentity,
    ...(typeof lifecycleId === 'string' && lifecycleId ? { lifecycleId } : {}),
    origin,
  };
};

export const getPendingRequestLocator = (
  requestId: number,
  source: PendingRequestSource,
): PendingRequestLocator => ({ requestId, ...source });

export const isPendingRequestSourceMatch = (
  left: PendingRequestSource,
  right: PendingRequestSource,
) => {
  if (
    left.tab !== right.tab ||
    left.frameId !== right.frameId ||
    left.origin !== right.origin ||
    left.lifecycleId !== right.lifecycleId
  ) {
    return false;
  }

  if (
    (left.documentId || right.documentId) &&
    left.documentId !== right.documentId
  ) {
    return false;
  }

  if (left.documentIdentity || right.documentIdentity) {
    return left.documentIdentity === right.documentIdentity;
  }

  return true;
};

export const hasPendingRequestDocumentIdentity = (
  source?: PendingRequestSource,
): source is PendingRequestSource & { documentIdentity: string } =>
  typeof source?.documentIdentity === 'string' &&
  source.documentIdentity.length > 0;

export const getPendingRequestMessageOptions = (
  source?: PendingRequestSource,
): chrome.tabs.MessageSendOptions | undefined => {
  if (!source) return undefined;

  return {
    frameId: source.frameId,
    ...(!process.env.IS_FIREFOX && source.documentId
      ? { documentId: source.documentId }
      : {}),
  };
};

