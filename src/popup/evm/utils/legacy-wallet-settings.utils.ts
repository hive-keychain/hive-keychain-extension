import {
  isLegacyWalletId,
  LEGACY_WALLET_PORT,
  LegacyWalletPolicy,
} from '@interfaces/legacy-wallet.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

type SiteChoices = Record<string, string>;

const isSiteOrigin = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === value
    );
  } catch {
    return false;
  }
};

const getSiteChoices = async (): Promise<SiteChoices> => {
  const value: unknown = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.EVM_LEGACY_WALLET_SITES,
  );
  const choices: SiteChoices = {};
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return choices;

  for (const [origin, walletId] of Object.entries(value)) {
    if (isSiteOrigin(origin) && isLegacyWalletId(walletId))
      choices[origin] = walletId;
  }
  return choices;
};

const getPolicy = async (origin: string): Promise<LegacyWalletPolicy> => {
  const [settings, choices] = await Promise.all([
    EvmSettingsUtils.getSettings(),
    getSiteChoices(),
  ]);
  return {
    mode: settings.providerCompatibility.legacyWalletMode,
    walletId: choices[origin],
  };
};

// All site changes go through the background worker so different tabs can save concurrently.
let pendingWrite: Promise<void> = Promise.resolve();
const setSiteChoice = (origin: string, walletId: string | null) => {
  const write = pendingWrite.then(async () => {
    if (
      !isSiteOrigin(origin) ||
      (walletId !== null && !isLegacyWalletId(walletId))
    ) {
      throw new Error('Invalid legacy wallet site preference');
    }
    const choices = await getSiteChoices();
    if (walletId === null) delete choices[origin];
    else choices[origin] = walletId;
    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.EVM_LEGACY_WALLET_SITES,
      choices,
    );
  });
  pendingWrite = write.catch(() => {});
  return write;
};

const requestSiteChoice = (origin: string, walletId: string | null) =>
  new Promise<void>((resolve, reject) => {
    const port = chrome.runtime.connect({
      name: `${LEGACY_WALLET_PORT}:settings`,
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      reject(new Error('Legacy wallet settings connection closed'));
    });
    port.onMessage.addListener(({ value }) => {
      if (value === true) resolve();
      else reject(new Error('Could not save legacy wallet preference'));
      port.disconnect();
    });
    port.postMessage({ origin, walletId });
  });

export const LegacyWalletSettingsUtils = {
  getPolicy,
  getSiteChoices,
  isSiteOrigin,
  setSiteChoice,
  requestSiteChoice,
};
