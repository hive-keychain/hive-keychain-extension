import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { syncSharedDialogWindow } from '@background/multichain/dialog-coordinator';
import {
  getDialogWindowId,
  removeWindow,
} from '@background/multichain/dialog-lifecycle';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import { PendingRequestAdmission } from '@background/multichain/pending-request-admission';
import {
  getPendingRequestSource,
  isPendingRequestSourceMatch,
} from '@background/multichain/pending-request.interface';
import { ProviderRpcErrorList } from '@interfaces/evm-provider.interface';
import {
  PendingApprovalState,
  PendingRequestSource,
} from '@interfaces/pending-request.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import {
  DOCUMENT_LIFECYCLE_PORT_NAME,
  PENDING_APPROVAL_SESSION_KEY,
} from '@reference-data/document-lifecycle.constants';
import Logger from 'src/utils/logger.utils';

const RECOVERY_TIMEOUT_MS = 2_000;

type DocumentConnection = {
  source: PendingRequestSource;
  port: chrome.runtime.Port;
  order: number;
  recovered: boolean;
};

type RecoveryChallenge = {
  source: PendingRequestSource;
  result: Promise<boolean>;
  finish: (recovered: boolean) => void;
};

const connections = new Map<string, DocumentConnection>();
const challenges = new Map<string, RecoveryChallenge>();
let isRegistered = false;
let connectionOrder = 0;
let recoveryBarrier = Promise.resolve();
let sessionId: string | undefined;

const isCurrent = (source?: PendingRequestSource) => {
  if (!source?.lifecycleId) return false;
  const connection = connections.get(source.lifecycleId);
  return !!connection && isPendingRequestSourceMatch(connection.source, source);
};

const recoverConnection = (source: PendingRequestSource) => {
  for (const pending of challenges.values()) {
    if (isPendingRequestSourceMatch(pending.source, source)) return pending.result;
  }
  const challenge = crypto.randomUUID();
  let resolveChallenge!: (recovered: boolean) => void;
  const result = new Promise<boolean>((resolve) => { resolveChallenge = resolve; });
  const finish = (recovered: boolean) => {
    clearTimeout(timeout);
    challenges.delete(challenge);
    resolveChallenge(recovered);
  };
  const timeout = setTimeout(() => finish(false), RECOVERY_TIMEOUT_MS);
  challenges.set(challenge, { source, finish, result });
  void DocumentResponseUtils.send(source, {
    command: BackgroundCommand.RECOVER_DOCUMENT_APPROVALS,
    lifecycleId: source.lifecycleId,
    value: challenge,
  }).catch(() => finish(false));
  return result;
};

const resumeForAdmission = async (source: PendingRequestSource) => {
  if (!source.lifecycleId) return false;
  if (isCurrent(source)) return true;
  if (connections.has(source.lifecycleId)) return false;
  // A new request can wake a worker with no recoverable approvals. The
  // content script may still hold the old port, so re-register before
  // admitting this request. Neither side resends the request itself.
  return (await recoverConnection(source)) && isCurrent(source);
};

const removePendingRequests = async (
  matches: (
    request: PendingApprovalState,
    source?: PendingRequestSource,
    tab?: number,
  ) => boolean,
) => {
  const [hive, evm] = await Promise.all([
    HiveRequestsHandler.removeStoredRequests((request) =>
      matches(request, request.source, request.tab),
    ),
    EvmRequestHandler.removeStoredRequests((request) =>
      matches(request, request.dappInfo?.requestSource, request.tab),
    ),
  ]);
  return { hive, evm };
};

const notifyCancelledRequests = ({
  hive,
  evm,
}: Awaited<ReturnType<typeof removePendingRequests>>) => {
  // Only the private response envelope is used. No request data or redirect URI.
  void Promise.allSettled([
    ...hive.map((request) =>
      DocumentResponseUtils.send(request.source, {
        command: DialogCommand.ANSWER_REQUEST,
        msg: {
          success: false,
          error: 'ignored',
          result: null,
          message: 'Request cancelled.',
          request_id: request.request_id,
        },
      }),
    ),
    ...evm.map((request) =>
      DocumentResponseUtils.send(request.dappInfo?.requestSource, {
        command: BackgroundCommand.SEND_EVM_ERROR,
        value: {
          requestId: request.request_id,
          error: ProviderRpcErrorList.disconnected,
        },
      }),
    ),
  ]);
};

const getSessionId = async (): Promise<string | undefined> => {
  try {
    const storage = chrome.storage.session;
    if (!storage) return undefined;
    const stored = (await storage.get(PENDING_APPROVAL_SESSION_KEY))[
      PENDING_APPROVAL_SESSION_KEY
    ];
    if (typeof stored === 'string' && stored) return stored;
    const next = crypto.randomUUID();
    await storage.set({ [PENDING_APPROVAL_SESSION_KEY]: next });
    return next;
  } catch {
    Logger.warn('Unable to validate the pending approval session');
    return undefined;
  }
};

const isRecoverable = (request: PendingApprovalState) =>
  !!sessionId &&
  request.approvalSessionId === sessionId &&
  (request.approvalStage === 'unlock' ||
    request.approvalStage === 'confirm' ||
    request.approvalStage === 'add-chain');

const recoverPendingRequests = async () => {
  sessionId = await getSessionId();
  const [hive, evm] = await Promise.all([
    HiveRequestsHandler.getStoredRequests(),
    EvmRequestHandler.getStoredRequests(),
  ]);
  const sources = new Map<string, PendingRequestSource>();
  const addSource = (request: PendingApprovalState, source?: PendingRequestSource) => {
    if (isRecoverable(request) && source?.documentIdentity && source.lifecycleId) {
      sources.set(source.lifecycleId, source);
    }
  };
  for (const request of hive) addSource(request, request.source);
  for (const request of evm) addSource(request, request.dappInfo?.requestSource);

  const recovered = new Set<string>();
  await Promise.all(
    [...sources].map(async ([id, source]) => {
      if (await recoverConnection(source)) recovered.add(id);
    }),
  );
  const removed = await removePendingRequests(
    (request, source) =>
      !isRecoverable(request) ||
      !source?.lifecycleId ||
      !recovered.has(source.lifecycleId) ||
      !isCurrent(source),
  );
  notifyCancelledRequests(removed);

  if (hive.length + evm.length > removed.hive.length + removed.evm.length) {
    // Dialog hydration can depend on the vault. Lifecycle recovery is already
    // committed and must not block approval commands on window rendering.
    void syncSharedDialogWindow(undefined, { focus: false }).catch((error) =>
      Logger.error('Unable to refresh the recovered approval dialog', error),
    );
  } else {
    const windowId = await getDialogWindowId();
    if (windowId) await removeWindow(windowId);
  }
};

const scheduleCleanup = (cleanup: () => Promise<void>) => {
  void PendingRequestAdmission.enqueue(cleanup).catch((error) =>
    Logger.error('Unable to clean up pending requests', error),
  );
};

const closeConnection = (connection: DocumentConnection, departed: boolean) => {
  const { source } = connection;
  const lifecycleId = source.lifecycleId!;
  if (connections.get(lifecycleId) !== connection) return;
  connections.delete(lifecycleId);
  if (departed) {
    for (const challenge of challenges.values()) {
      if (isPendingRequestSourceMatch(challenge.source, source)) {
        challenge.finish(false);
      }
    }
  }
  scheduleCleanup(async () => {
    const matches = (candidate?: PendingRequestSource) =>
      !!candidate && isPendingRequestSourceMatch(candidate, source);
    if (!departed && !connection.recovered) {
      if (isCurrent(source)) return;
      const [hive, evm] = await Promise.all([
        HiveRequestsHandler.getStoredRequests(),
        EvmRequestHandler.getStoredRequests(),
      ]);
      if (
        !hive.some((request) => matches(request.source)) &&
        !evm.some((request) => matches(request.dappInfo?.requestSource))
      ) {
        return;
      }
      await recoverConnection(source);
      if (isCurrent(source)) return;
    }
    const removed = await removePendingRequests((request, candidate) =>
      matches(candidate) &&
      (departed ||
        (!isCurrent(candidate) &&
          request.approvalStage !== 'executing' &&
          request.approvalStage !== 'applying')),
    );
    if (removed.hive.length || removed.evm.length) {
      if (!departed) notifyCancelledRequests(removed);
      await syncSharedDialogWindow();
    }
  });
};

const registerConnection = (port: chrome.runtime.Port) => {
  if (port.name !== DOCUMENT_LIFECYCLE_PORT_NAME) return;
  const sender = port.sender;
  if (sender?.id !== chrome.runtime.id || sender.tab?.id === undefined) {
    port.disconnect();
    return;
  }

  const order = ++connectionOrder;
  let connection: DocumentConnection | undefined;
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    if (connection) closeConnection(connection, false);
  });
  port.onMessage.addListener((message: {
    documentIdentity?: unknown;
    lifecycleId?: unknown;
    challenge?: unknown;
    departed?: boolean;
  }) => {
    if (message?.departed === true) {
      if (connection) closeConnection(connection, true);
      port.disconnect();
      return;
    }
    const source = getPendingRequestSource(
      sender,
      message?.documentIdentity,
      message?.lifecycleId,
    );
    if (!source?.lifecycleId) {
      port.disconnect();
      return;
    }
    const previous = connections.get(source.lifecycleId);
    const challenge = typeof message.challenge === 'string'
      ? challenges.get(message.challenge)
      : undefined;
    if (
      (challenge && !isPendingRequestSourceMatch(challenge.source, source)) ||
      (connection && (previous !== connection || !isPendingRequestSourceMatch(connection.source, source))) ||
      (previous && (previous.order > order || !isPendingRequestSourceMatch(previous.source, source)))
    ) {
      port.disconnect();
      return;
    }

    connection ??= { port, source, order, recovered: !!challenge };
    connections.set(source.lifecycleId, connection);
    if (previous && previous !== connection) previous.port.disconnect();
    try {
      port.postMessage({ lifecycleId: source.lifecycleId });
      challenge?.finish(true);
    } catch {
      closeConnection(connection, false);
    }
  });
};

const register = () => {
  if (isRegistered) return;
  isRegistered = true;
  chrome.runtime.onConnect.addListener(registerConnection);
  chrome.tabs.onRemoved.addListener((tab) => {
    for (const [id, connection] of connections) {
      if (connection.source.tab === tab) connections.delete(id);
    }
    for (const challenge of challenges.values()) {
      if (challenge.source.tab === tab) challenge.finish(false);
    }
    scheduleCleanup(async () => {
      const { hive, evm } = await removePendingRequests(
        (_, source, requestTab) => (source?.tab ?? requestTab) === tab,
      );
      if (hive.length || evm.length) await syncSharedDialogWindow();
    });
  });
  // Port registration is deliberately independent of this queue.
  recoveryBarrier = PendingRequestAdmission.enqueue(recoverPendingRequests);
  void recoveryBarrier.catch((error) =>
    Logger.error('Unable to recover pending approvals', error),
  );
};

export const PendingRequestLifecycle = {
  isCurrent,
  resumeForAdmission,
  register,
  ready: () => recoveryBarrier,
  getApprovalSessionId: () => sessionId,
};
