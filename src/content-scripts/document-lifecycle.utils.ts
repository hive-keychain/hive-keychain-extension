import { DOCUMENT_LIFECYCLE_PORT_NAME } from '@reference-data/document-lifecycle.constants';

const REGISTRATION_TIMEOUT_MS = 5_000;

type DocumentConnection = {
  port: chrome.runtime.Port;
  registration: Promise<string | undefined>;
  close: () => void;
};

export const createDocumentLifecycle = (documentIdentity: string) => {
  let connection: DocumentConnection | undefined;
  let hasDeparted = false;

  const getConnection = () => {
    if (hasDeparted) return undefined;
    if (connection) return connection;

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
          if (typeof message?.lifecycleId === 'string' && message.lifecycleId) {
            finish(message.lifecycleId);
          }
        });
      });
      connection = { port, registration, close };
      try {
        port.postMessage({ documentIdentity });
      } catch {
        close();
        port.disconnect();
      }
      return connection;
    } catch {
      return undefined;
    }
  };

  // Invoke the sender synchronously after the final check so pagehide cannot
  // invalidate the connection between the check and the outgoing request.
  const sendWithConnection = async (send: (lifecycleId: string) => void) => {
    const current = getConnection();
    const lifecycleId = await current?.registration;
    if (!lifecycleId || current !== connection || hasDeparted) return false;
    send(lifecycleId);
    return true;
  };

  window.addEventListener('pagehide', (event) => {
    if (!event.isTrusted) return;
    hasDeparted = true;
    const current = connection;
    current?.close();
    current?.port.disconnect();
  });

  window.addEventListener('pageshow', (event) => {
    if (event.isTrusted) hasDeparted = false;
  });

  return { documentIdentity, sendWithConnection };
};

export type DocumentLifecycle = ReturnType<typeof createDocumentLifecycle>;
