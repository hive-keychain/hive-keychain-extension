import { DialogReadyMessage } from '@background/multichain/background-message.interface';
import {
  DialogCommand,
  MultisigDialogCommand,
} from '@reference-data/dialog-message-key.enum';

export const waitUntilDialogIsReady = async (
  ms: number,
  command: MultisigDialogCommand.READY_MULTISIG | DialogCommand.READY,
  callback: () => void,
  shouldWait = () => true,
  preserveFocus = false,
  timeoutMs = Infinity,
): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (shouldWait() && Date.now() < deadline) {
    const retryMs = Math.min(ms, deadline - Date.now());
    if (await askIfReady(retryMs, command, preserveFocus)) {
      if (!shouldWait()) return false;
      callback();
      return true;
    }
  }
  return false;
};
const askIfReady = (
  ms: number,
  command: MultisigDialogCommand.READY_MULTISIG | DialogCommand.READY,
  preserveFocus: boolean,
) => {
  return new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => resolve(false), ms);

    try {
      chrome.runtime.sendMessage(
        {
          command,
          ...(preserveFocus ? { preserveFocus } : {}),
        } as DialogReadyMessage,
        (response: unknown) => {
          if (chrome.runtime.lastError || !response) return;
          clearTimeout(timeout);
          resolve(true);
        },
      );
    } catch {
      // Keep the retry interval when the runtime is temporarily unavailable.
    }
  });
};
