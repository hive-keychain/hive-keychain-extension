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
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';
import Logger from 'src/utils/logger.utils';

type DocumentConnection = {
  source: PendingRequestSource;
  port: chrome.runtime.Port;
  lifecycleId: string;
  order: number;
};

const connections = new Map<string, DocumentConnection>();
let isRegistered = false;
let connectionOrder = 0;

const isCurrent = (source?: PendingRequestSource) => {
  if (!source?.lifecycleId) return false;
  const connection = connections.get(source.lifecycleId);
  return !!connection && isPendingRequestSourceMatch(connection.source, source);
};

const cleanup = (
  matches: (source?: PendingRequestSource, tab?: number) => boolean,
  isStartup = false,
) =>
  PendingRequestAdmission.enqueue(async () => {
    const [hiveRequests, evmRequests] = await Promise.all([
      HiveRequestsHandler.removeStoredRequests(({ source, tab }) =>
        matches(source, tab),
      ),
      EvmRequestHandler.removeStoredRequests(({ dappInfo, tab }) =>
        matches(dappInfo?.requestSource, tab),
      ),
    ]);
    if (isStartup) {
      const windowId = await getDialogWindowId();
      if (windowId) await removeWindow(windowId);

      // A surviving document may still be awaiting a response. Send only a
      // cancellation, without the original request or its redirect URI.
      await Promise.all([
        ...hiveRequests.map((request) =>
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
        ...evmRequests.map((request) =>
          DocumentResponseUtils.send(request.dappInfo?.requestSource, {
            command: BackgroundCommand.SEND_EVM_ERROR,
            value: {
              requestId: request.request_id,
              error: ProviderRpcErrorList.disconnected,
            },
          }),
        ),
      ]);
    } else if (hiveRequests.length || evmRequests.length) {
      await syncSharedDialogWindow();
    }
  }).catch((error) =>
    Logger.error('Unable to clean up pending requests', error),
  );

const invalidateConnection = ({ lifecycleId, source }: DocumentConnection) => {
  if (!connections.delete(lifecycleId)) return;
  void cleanup(
    (candidate) => !!candidate && isPendingRequestSourceMatch(candidate, source),
  );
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
  const invalidate = () => {
    void chrome.runtime.lastError;
    if (connection) invalidateConnection(connection);
  };
  const registerDocument = (message: { documentIdentity?: unknown }) => {
    port.onMessage.removeListener(registerDocument);
    const lifecycleId = crypto.randomUUID();
    const source = getPendingRequestSource(
      sender,
      message?.documentIdentity,
      lifecycleId,
    );
    if (!source) {
      port.disconnect();
      return;
    }

    // A restored document may register before the old onDisconnect arrives.
    for (const previous of connections.values()) {
      if (
        isPendingRequestSourceMatch(previous.source, {
          ...source,
          lifecycleId: previous.lifecycleId,
        })
      ) {
        if (previous.order > order) {
          port.disconnect();
          return;
        }
        invalidateConnection(previous);
        previous.port.disconnect();
      }
    }
    connection = { port, source, lifecycleId, order };
    connections.set(lifecycleId, connection);
    try {
      port.postMessage({ lifecycleId });
    } catch {
      invalidate();
    }
  };

  port.onDisconnect.addListener(invalidate);
  port.onMessage.addListener(registerDocument);
};

const register = () => {
  if (isRegistered) return;
  isRegistered = true;
  // This runs before any admission can take the queue in this worker.
  void cleanup(() => true, true);
  chrome.runtime.onConnect.addListener(registerConnection);
  chrome.tabs.onRemoved.addListener((tab) => {
    for (const connection of connections.values()) {
      if (connection.source.tab === tab) {
        connections.delete(connection.lifecycleId);
      }
    }
    void cleanup((source, requestTab) => (source?.tab ?? requestTab) === tab);
  });
};

export const PendingRequestLifecycle = { isCurrent, register };
