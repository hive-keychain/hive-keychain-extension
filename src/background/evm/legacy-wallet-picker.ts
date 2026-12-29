import { getPendingRequestSource } from '@background/multichain/pending-request.interface';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import {
  isLegacyWalletId,
  KEYCHAIN_LEGACY_WALLET_ID,
  LEGACY_WALLET_DIALOG_PORT,
  LEGACY_WALLET_PICKER_TIMEOUT,
  LEGACY_WALLET_PORT,
  LegacyWalletCandidate,
} from '@interfaces/legacy-wallet.interface';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import { getOriginFromMessageSender } from 'src/utils/browser-origin.utils';
import { ImageUrlUtils } from 'src/utils/image-url.utils';
import { RuntimeMessageSenderUtils } from 'src/utils/runtime-message-sender.utils';

const readCandidates = (value: unknown): LegacyWalletCandidate[] => {
  if (!Array.isArray(value) || value.length > 33) return [];
  const candidates: LegacyWalletCandidate[] = [];
  for (const item of value) {
    if (
      !item ||
      typeof item !== 'object' ||
      !Number.isSafeInteger(item.id) ||
      item.id < 0 ||
      candidates.some(({ id }) => id === item.id)
    )
      return [];
    const name =
      typeof item.name === 'string' ? item.name.trim().slice(0, 80) : undefined;
    const isBrowserDefault = item.id !== 0 && item.isBrowserDefault === true;
    const walletId =
      item.id === 0
        ? KEYCHAIN_LEGACY_WALLET_ID
        : !isBrowserDefault &&
            isLegacyWalletId(item.walletId) &&
            item.walletId !== KEYCHAIN_LEGACY_WALLET_ID
          ? item.walletId
          : undefined;
    candidates.push({
      id: item.id,
      name:
        item.id === 0
          ? 'Hive Keychain'
          : isBrowserDefault || name === 'Hive Keychain'
            ? undefined
            : name,
      walletId,
      ...(isBrowserDefault ? { isBrowserDefault } : {}),
      icon:
        item.id === 0 || isBrowserDefault
          ? undefined
          : ImageUrlUtils.getSafeInlineImageUrl(item.icon),
    });
  }
  if (!candidates.some(({ id }) => id === 0)) return [];
  return candidates
    .filter(({ name, isBrowserDefault }) => name || isBrowserDefault)
    .map((candidate) => ({
      ...candidate,
      walletId:
        candidates.filter(({ walletId }) => walletId === candidate.walletId)
          .length === 1
          ? candidate.walletId
          : undefined,
    }));
};

type PendingPicker = {
  url: string;
  bind: (dialog: chrome.runtime.Port) => void;
};

const pickers = new Map<string, PendingPicker>();
const pickingDocuments = new Set<number>();

const openPicker = (
  content: chrome.runtime.Port,
  origin: string,
  message: Record<string, unknown>,
) => {
  const sender = content.sender;
  const candidates = readCandidates(message.candidates);
  const source =
    sender &&
    getPendingRequestSource(
      sender,
      message.documentIdentity,
      message.lifecycleId,
    );
  if (
    !source ||
    !source.lifecycleId ||
    !sender?.tab?.active ||
    !PendingRequestLifecycle.isCurrent(source) ||
    !candidates.length ||
    pickingDocuments.has(source.tab)
  ) {
    content.postMessage({ error: true });
    return;
  }

  const id = crypto.randomUUID();
  const url = chrome.runtime.getURL(`dialog.html?legacyWalletPicker=${id}`);
  let windowId: number | undefined;
  let dialog: chrome.runtime.Port | undefined;
  let finished = false;
  let answering = false;

  const closeWindow = (id: number) =>
    chrome.windows.remove(id, () => {
      void chrome.runtime.lastError;
    });
  const onWindowRemoved = (id: number) => {
    if (id === windowId) finish({ value: null });
  };
  const finish = (reply?: { value?: number | null; error?: boolean }) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    pickingDocuments.delete(source.tab);
    pickers.delete(id);
    chrome.windows.onRemoved.removeListener(onWindowRemoved);
    try {
      if (reply) content.postMessage(reply);
    } catch {
      // The document can disconnect while the picker is closing.
    } finally {
      dialog?.disconnect();
      if (windowId !== undefined) closeWindow(windowId);
    }
  };

  const timer = setTimeout(
    () => finish({ error: true }),
    LEGACY_WALLET_PICKER_TIMEOUT,
  );
  pickingDocuments.add(source.tab);
  chrome.windows.onRemoved.addListener(onWindowRemoved);
  content.onDisconnect.addListener(() => finish());
  pickers.set(id, {
    url,
    bind: (port) => {
      if (dialog || finished) return port.disconnect();
      dialog = port;
      port.onDisconnect.addListener(() => finish({ value: null }));
      port.onMessage.addListener(async (answer) => {
        if (finished || answering) return;
        if (answer?.id === null) return finish({ value: null });
        const candidate = candidates.find(({ id }) => id === answer?.id);
        if (!candidate || !PendingRequestLifecycle.isCurrent(source))
          return finish({ error: true });
        answering = true;
        try {
          if (answer.remember === true && candidate.walletId)
            await LegacyWalletSettingsUtils.setSiteChoice(
              origin,
              candidate.walletId,
            );
          if (answer.prefer === true && candidate.id === 0)
            await EvmSettingsUtils.setLegacyWalletMode('prefer-keychain');
          if (!PendingRequestLifecycle.isCurrent(source))
            return finish({ error: true });
          finish({ value: candidate.id });
        } catch {
          finish({ error: true });
        }
      });
      port.postMessage({ origin, candidates });
    },
  });

  chrome.windows.create(
    { url, type: 'popup', focused: true, width: 385, height: 510 },
    (window) => {
      if (chrome.runtime.lastError || window?.id === undefined)
        return finish({ error: true });
      if (finished) return closeWindow(window.id);
      windowId = window.id;
    },
  );
};

export const registerLegacyWalletPicker = () => {
  chrome.runtime.onConnect.addListener((port) => {
    const sender = port.sender;
    if (!sender || sender.id !== chrome.runtime.id) return;
    if (port.name.startsWith(LEGACY_WALLET_DIALOG_PORT)) {
      const picker = pickers.get(
        port.name.slice(LEGACY_WALLET_DIALOG_PORT.length),
      );
      if (picker && sender.url === picker.url) picker.bind(port);
      else port.disconnect();
      return;
    }
    if (
      port.name === `${LEGACY_WALLET_PORT}:settings` &&
      RuntimeMessageSenderUtils.isInternalExtensionSender(sender)
    ) {
      port.onMessage.addListener(async ({ origin, walletId }) => {
        try {
          await LegacyWalletSettingsUtils.setSiteChoice(origin, walletId);
          port.postMessage({ value: true });
        } catch {
          port.postMessage({ error: true });
        }
      });
      return;
    }
    if (port.name !== LEGACY_WALLET_PORT) return;
    const origin = getOriginFromMessageSender(sender);
    if (
      sender.frameId !== 0 ||
      !sender.tab ||
      !LegacyWalletSettingsUtils.isSiteOrigin(origin)
    )
      return port.disconnect();

    let handled = false;
    port.onMessage.addListener(async (message) => {
      if (handled) return;
      handled = true;
      try {
        if (message?.kind === 'policy')
          port.postMessage({
            value: await LegacyWalletSettingsUtils.getPolicy(origin),
          });
        else if (message?.kind === 'pick') openPicker(port, origin, message);
        else port.postMessage({ error: true });
      } catch {
        port.disconnect();
      }
    });
  });
};
