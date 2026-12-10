import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';
import { DocumentIdentityUtils } from 'src/content-scripts/document-identity.utils';

const REGISTRATION_TIMEOUT_MS = 5_000;

type DocumentConnection = {
  port: chrome.runtime.Port;
  registration: Promise<string | undefined>;
  close: () => void;
};

export const createDocumentLifecycle = (documentIdentity: string) => {
  let connection: DocumentConnection | undefined;
  let lifecycleId: string | undefined;
  let hasDeparted = false;

  const getConnection = (challenge?: string) => {
    if (hasDeparted) return undefined;
    if (connection) return connection;
    lifecycleId ??= DocumentIdentityUtils.createContext().getDocumentIdentity();
    const connectingLifecycle = lifecycleId;

    try {
      const port = chrome.runtime.connect({ name: DOCUMENT_LIFECYCLE_PORT_NAME });
      let close: () => void = () => {};
      const registration = new Promise<string | undefined>((resolve) => {
        const finish = (lifecycleId?: string) => {
          clearTimeout(timeout);
          resolve(lifecycleId);
        };
        close = () => {
          if (connection?.port === port) connection = undefined;
          finish();
        };
        const timeout = setTimeout(() => {
          close();
          port.disconnect();
        }, REGISTRATION_TIMEOUT_MS);
        port.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
          close();
        });
        port.onMessage.addListener((message: { lifecycleId?: unknown }) => {
          if (message?.lifecycleId === connectingLifecycle) {
            finish(connectingLifecycle);
          }
        });
      });
      connection = { port, registration, close };
      try {
        port.postMessage({ documentIdentity, lifecycleId: connectingLifecycle, challenge });
      } catch {
        close();
        port.disconnect();
      }
      return connection;
    } catch {
      return undefined;
    }
  };

  chrome.runtime.onMessage.addListener((message, sender) => {
    if (
      sender?.id !== chrome.runtime.id ||
      message?.command !== BackgroundCommand.RECOVER_DOCUMENT_APPROVALS ||
      message.documentIdentity !== documentIdentity ||
      !lifecycleId ||
      message.lifecycleId !== lifecycleId ||
      typeof message.value !== 'string' ||
      !message.value
    ) {
      return;
    }
    // Chromium can deliver the recovery message before reporting that the
    // old worker's port disconnected. Prove liveness on a fresh transport.
    const old = connection;
    connection = undefined;
    getConnection(message.value);
    old?.close();
    old?.port.disconnect();
  });

  // Invoke the sender synchronously after the final check so pagehide cannot
  // invalidate the connection between the check and the outgoing request.
  const sendWithConnection = async (send: (lifecycleId: string) => void) => {
    let current = getConnection();
    const requestedLifecycle = lifecycleId;
    let acknowledged = await current?.registration;
    if (current !== connection && requestedLifecycle === lifecycleId) {
      current = connection;
      acknowledged = await current?.registration;
    }
    if (!acknowledged || current !== connection || hasDeparted) return false;
    send(acknowledged);
    return true;
  };

  window.addEventListener('pagehide', (event) => {
    if (!event.isTrusted) return;
    hasDeparted = true;
    const current = connection;
    lifecycleId = undefined;
    try {
      current?.port.postMessage({ departed: true });
    } catch {
      // A disconnected transport already needs to prove liveness again.
    }
    current?.close();
    current?.port.disconnect();
  });

  window.addEventListener('pageshow', (event) => {
    if (event.isTrusted) hasDeparted = false;
  });

  return { documentIdentity, sendWithConnection };
};

export type DocumentLifecycle = ReturnType<typeof createDocumentLifecycle>;
