import {
  LEGACY_WALLET_POLICY,
  LEGACY_WALLET_PICKER_MESSAGE_LIMIT,
  LEGACY_WALLET_PORT,
  LEGACY_WALLET_REQUEST,
  LEGACY_WALLET_RESPONSE,
} from '@interfaces/legacy-wallet.interface';
import type { DocumentLifecycle } from 'src/content-scripts/document-lifecycle.utils';

export const initializeLegacyWalletBridge = (lifecycle: DocumentLifecycle) => {
  if (window.top !== window) return;

  const send = (
    kind: 'policy' | 'pick',
    respond: (reply: { value?: unknown; error?: boolean }) => void,
    candidates?: unknown,
  ) => {
    try {
      const port = chrome.runtime.connect({ name: LEGACY_WALLET_PORT });
      let answered = false;
      const finish = (reply: { value?: unknown; error?: boolean }) => {
        if (answered) return;
        answered = true;
        respond(reply);
      };
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        finish({ error: true });
      });
      port.onMessage.addListener((reply) => {
        finish(reply);
        port.disconnect();
      });
      if (kind === 'policy') {
        port.postMessage({ kind });
        return;
      }
      const onPageHide = (event: PageTransitionEvent) => {
        if (!event.isTrusted) return;
        window.removeEventListener('pagehide', onPageHide);
        finish({ error: true });
        port.disconnect();
      };
      window.addEventListener('pagehide', onPageHide);
      port.onDisconnect.addListener(() =>
        window.removeEventListener('pagehide', onPageHide),
      );
      port.onMessage.addListener(() =>
        window.removeEventListener('pagehide', onPageHide),
      );
      void lifecycle
        .sendWithConnection((lifecycleId) => {
          port.postMessage({
            kind,
            candidates,
            lifecycleId,
            documentIdentity: lifecycle.documentIdentity,
          });
        })
        .then((connected) => {
          if (!connected) port.disconnect();
        })
        .catch(() => {
          finish({ error: true });
          port.disconnect();
        });
    } catch {
      respond({ error: true });
    }
  };

  document.addEventListener(LEGACY_WALLET_REQUEST, (event) => {
    const detail: unknown = (event as CustomEvent).detail;
    if (
      typeof detail !== 'string' ||
      detail.length > LEGACY_WALLET_PICKER_MESSAGE_LIMIT
    )
      return;
    try {
      const { id, kind, candidates } = JSON.parse(detail);
      if (
        typeof id !== 'string' ||
        id.length > 80 ||
        (kind !== 'policy' && kind !== 'pick')
      )
        return;
      send(
        kind,
        (reply) =>
          window.postMessage(
            { type: LEGACY_WALLET_RESPONSE, id, ...reply },
            window.location.origin,
          ),
        candidates,
      );
    } catch {
      // Invalid page messages do not reach extension UI.
    }
  });

  send('policy', ({ value, error }) => {
    if (!error)
      window.postMessage(
        { type: LEGACY_WALLET_POLICY, value },
        window.location.origin,
      );
  });
};
