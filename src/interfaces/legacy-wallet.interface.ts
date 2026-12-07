export type LegacyWalletMode = 'ask' | 'prefer-keychain' | 'browser-default';

export type LegacyWalletPolicy = {
  mode: LegacyWalletMode;
  walletId?: string;
};

export type LegacyWalletCandidate = {
  id: number;
  name?: string;
  walletId?: string;
};

export const KEYCHAIN_LEGACY_WALLET_ID = 'keychain';
export const LEGACY_WALLET_REQUEST = 'keychain:legacyWalletRequest';
export const LEGACY_WALLET_RESPONSE = 'keychain:legacyWalletResponse';
export const LEGACY_WALLET_POLICY = 'keychain:legacyWalletPolicy';
export const LEGACY_WALLET_PORT = 'keychain-legacy-wallet';
export const LEGACY_WALLET_DIALOG_PORT = 'keychain-legacy-wallet-dialog:';
export const LEGACY_WALLET_PICKER_TIMEOUT = 90_000;

export const isLegacyWalletId = (value: unknown): value is string =>
  value === KEYCHAIN_LEGACY_WALLET_ID ||
  (typeof value === 'string' &&
    value.length <= 253 &&
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value));
