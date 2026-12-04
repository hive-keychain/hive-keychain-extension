import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { VaultCommand, VaultKey } from '@reference-data/vault-message-key.enum';
import Config from 'src/config';

let firefoxVault: Record<string, any> = {};
const walletLockStateListeners = new Set<() => void>();

type VaultRead =
  | { status: 'value'; value: unknown }
  | { status: 'unavailable' };

const masterPasswordRemains = (value: unknown) =>
  value !== undefined && value !== null && value !== '';

const LOCK_CONFIRMATION_ATTEMPTS = 2;

// The Chromium password lives in the offscreen document. A missing document
// means that copy is gone. A failed or missing query does not.
const offscreenVaultDocumentIsGone = async (): Promise<boolean> => {
  if (process.env.IS_FIREFOX || !chrome.offscreen?.hasDocument) {
    return false;
  }
  try {
    return (await chrome.offscreen.hasDocument()) === false;
  } catch {
    // A failed query does not prove the in-memory vault was destroyed.
    return false;
  }
};

const sendVaultCommand = (
  command: VaultCommand,
  payload: Record<string, any>,
): Promise<any> =>
  new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: Config.vault.portName });
    const handleMessage = (response: any) => {
      cleanup();
      resolve(response);
    };
    const handleDisconnect = () => {
      cleanup();
      resolve(undefined);
    };
    const cleanup = () => {
      port.onMessage.removeListener(handleMessage);
      port.onDisconnect.removeListener(handleDisconnect);
      port.disconnect();
    };

    port.onMessage.addListener(handleMessage);
    port.onDisconnect.addListener(handleDisconnect);
    port.postMessage({ command, ...payload });
  });

const getValueFromVault = (key: VaultKey): Promise<any> => {
  if (process.env.IS_FIREFOX) {
    if ((global as any).contextType === 'service_worker')
      return firefoxVault[key];
    else
      return new Promise((resolve) =>
        chrome.runtime.sendMessage(
          { command: VaultCommand.GET_VALUE, key },
          resolve,
        ),
      );
  }
  return sendVaultCommand(VaultCommand.GET_VALUE, { key });
};

const notifyWalletLockStateChanged = () => {
  walletLockStateListeners.forEach((listener) => listener());
  try {
    chrome.runtime.sendMessage(
      { command: BackgroundCommand.EVM_WALLET_LOCK_STATE_CHANGED },
      () => void chrome.runtime.lastError,
    );
  } catch {
    // The background context may be unavailable while the extension shuts down.
  }
};

const addWalletLockStateListener = (listener: () => void) => {
  walletLockStateListeners.add(listener);
  return () => walletLockStateListeners.delete(listener);
};

const saveValueInVault = async (key: VaultKey, value: any) => {
  let result: any;
  if (process.env.IS_FIREFOX) {
    if ((global as any).contextType === 'service_worker') {
      firefoxVault[key] = value;
      result = true;
    } else {
      result = await new Promise((resolve) =>
        chrome.runtime.sendMessage(
          { command: VaultCommand.SET_VALUE, key, value },
          resolve,
        ),
      );
    }
  } else {
    result = await sendVaultCommand(VaultCommand.SET_VALUE, { key, value });
  }
  if (key === VaultKey.__MK) {
    notifyWalletLockStateChanged();
  }
  return result;
};

const removeFromVault = async (key: VaultKey) => {
  let result: any;
  if (process.env.IS_FIREFOX) {
    if ((global as any).contextType === 'service_worker') {
      delete firefoxVault[key];
      result = true;
    } else {
      result = await new Promise((resolve) =>
        chrome.runtime.sendMessage(
          { command: VaultCommand.REMOVE_VALUE, key },
          resolve,
        ),
      );
    }
  } else {
    result = await sendVaultCommand(VaultCommand.REMOVE_VALUE, { key });
  }
  if (key === VaultKey.__MK) {
    notifyWalletLockStateChanged();
  }
  return result;
};

// `getValueFromVault` reports both a missing key and a dropped port as
// `undefined`. Locking needs those apart: a delivered empty value is an empty
// vault, and a disconnect or runtime error means the vault cannot be read.
const readVaultEntry = (key: VaultKey): Promise<VaultRead> => {
  if (process.env.IS_FIREFOX) {
    if ((global as any).contextType === 'service_worker') {
      return Promise.resolve({ status: 'value', value: firefoxVault[key] });
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { command: VaultCommand.GET_VALUE, key },
          (value) => {
            if (chrome.runtime.lastError) {
              resolve({ status: 'unavailable' });
              return;
            }
            resolve({ status: 'value', value });
          },
        );
      } catch {
        resolve({ status: 'unavailable' });
      }
    });
  }

  return new Promise((resolve) => {
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: Config.vault.portName });
    } catch {
      resolve({ status: 'unavailable' });
      return;
    }
    let settled = false;
    const finish = (reading: VaultRead) => {
      if (settled) return;
      settled = true;
      port.onMessage.removeListener(handleMessage);
      port.onDisconnect.removeListener(handleDisconnect);
      try {
        port.disconnect();
      } catch {
        // The port may already be disconnected.
      }
      resolve(reading);
    };
    function handleMessage(value: unknown) {
      finish({ status: 'value', value });
    }
    function handleDisconnect() {
      finish({ status: 'unavailable' });
    }
    port.onMessage.addListener(handleMessage);
    port.onDisconnect.addListener(handleDisconnect);
    try {
      port.postMessage({ command: VaultCommand.GET_VALUE, key });
    } catch {
      finish({ status: 'unavailable' });
    }
  });
};

const VaultUtils = {
  addWalletLockStateListener,
  getValueFromVault,
  saveValueInVault,
  removeFromVault,
  // `true` or a delivered empty read confirms the password is gone. A dropped
  // response does not. One retry covers a transient disconnect. On Chromium,
  // a missing offscreen document is the remaining way to confirm destruction.
  removeMasterPassword: async (): Promise<void> => {
    for (let attempt = 0; attempt < LOCK_CONFIRMATION_ATTEMPTS; attempt++) {
      const removed = await VaultUtils.removeFromVault(VaultKey.__MK);
      if (removed === true) return;
      const reading = await readVaultEntry(VaultKey.__MK);
      if (reading.status === 'unavailable') continue;
      if (masterPasswordRemains(reading.value)) {
        throw new Error('Unable to lock the wallet');
      }
      return;
    }
    if (await offscreenVaultDocumentIsGone()) return;
    throw new Error('Unable to lock the wallet');
  },
};

export default VaultUtils;
