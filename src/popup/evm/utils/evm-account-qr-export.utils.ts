import {
  EvmAccountSource,
  StoredEvmAccountSource,
} from '@popup/evm/interfaces/wallet.interface';
import {
  EvmQrAccountExport,
  encodeEvmAccountQrPages,
} from 'hive-keychain-commons/lib/evm/evm-account-qr.utils';

/**
 * Map stored software EVM sources to the shared QR export entries.
 * Ledger sources are omitted (no transferable secret on-device).
 */
export const buildEvmQrAccountsFromStoredSources = (
  sources: readonly StoredEvmAccountSource[],
): EvmQrAccountExport[] => {
  const exports: EvmQrAccountExport[] = [];

  for (const source of sources) {
    if (!source.type || source.type === EvmAccountSource.SEED) {
      const seedSource = source as Extract<
        StoredEvmAccountSource,
        {seed?: string}
      > & {type?: EvmAccountSource.SEED};
      if (!seedSource.seed || !Array.isArray(seedSource.accounts)) {
        continue;
      }
      exports.push({
        kind: 'seed',
        phrase: seedSource.seed,
        nickname: seedSource.nickname,
        accounts: seedSource.accounts.map((account) => ({
          id: account.id,
          path: account.path,
          nickname: account.nickname,
        })),
      });
      continue;
    }

    if (source.type === EvmAccountSource.IMPORTED) {
      for (const account of source.accounts) {
        if (!account.privateKey || !account.address) {
          continue;
        }
        exports.push({
          kind: 'imported',
          privateKey: account.privateKey,
          address: account.address,
          nickname: account.nickname,
        });
      }
    }
  }

  return exports;
};

export const buildEvmAccountQrExportUrls = (
  sources: readonly StoredEvmAccountSource[],
): string[] => encodeEvmAccountQrPages(buildEvmQrAccountsFromStoredSources(sources));
