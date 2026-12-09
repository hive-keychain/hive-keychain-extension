import type { LegacyWalletMode } from '@interfaces/legacy-wallet.interface';
import type { EvmSettings } from '@popup/evm/interfaces/evm-settings.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import LocalStorageUtils from 'src/utils/localStorage.utils';

export const DEFAULT_EVM_SETTINGS: EvmSettings = {
  smartContracts: {
    displayPossibleSpam: false,
    displayNonVerifiedContracts: false,
  },
  providerCompatibility: { legacyWalletMode: 'ask' },
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export const normalizeEvmSettings = (value: unknown): EvmSettings => {
  const settings = asRecord(value);
  const compatibility = asRecord(settings.providerCompatibility);
  const { legacyWalletMode } = compatibility;

  return {
    ...settings,
    smartContracts: {
      ...DEFAULT_EVM_SETTINGS.smartContracts,
      ...asRecord(settings.smartContracts),
    },
    providerCompatibility: {
      legacyWalletMode:
        legacyWalletMode === 'ask' ||
        legacyWalletMode === 'prefer-keychain' ||
        legacyWalletMode === 'browser-default'
          ? legacyWalletMode
          : compatibility.preferOnLegacyDapps === false
            ? 'browser-default'
            : 'ask',
    },
  };
};

const readSettings = () =>
  LocalStorageUtils.getValueFromLocalStorage(LocalStorageKeyEnum.EVM_SETTINGS);

const getSettings = async (): Promise<EvmSettings> =>
  normalizeEvmSettings(await readSettings());

const saveSettings = async (settings: EvmSettings) => {
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_SETTINGS,
    normalizeEvmSettings(settings),
  );
};

const setLegacyWalletMode = async (legacyWalletMode: LegacyWalletMode) => {
  const settings = await getSettings();
  await saveSettings({
    ...settings,
    providerCompatibility: { legacyWalletMode },
  });
};

const migrateLegacyWalletSettings = async () => {
  const settings = await readSettings();
  if (settings !== undefined && settings !== null)
    await saveSettings(normalizeEvmSettings(settings));
};

export const EvmSettingsUtils = {
  getSettings,
  saveSettings,
  setLegacyWalletMode,
  migrateLegacyWalletSettings,
};
