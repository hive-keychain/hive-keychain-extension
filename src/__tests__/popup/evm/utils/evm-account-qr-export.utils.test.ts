import { EvmAccountSource } from '@popup/evm/interfaces/wallet.interface';
import {
  buildEvmAccountQrExportUrls,
  buildEvmQrAccountsFromStoredSources,
} from '@popup/evm/utils/evm-account-qr-export.utils';
import {
  decodeEvmAccountQrPayload,
  EVM_ACCOUNT_QR_PREFIX,
} from 'hive-keychain-commons/lib/evm/evm-account-qr.utils';

describe('evm-account-qr-export.utils', () => {
  const sources = [
    {
      type: EvmAccountSource.SEED as const,
      seed: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      id: 1,
      nickname: 'Main',
      accounts: [{ id: 0, path: "m/44'/60'/0'/0/0", nickname: 'first' }],
    },
    {
      type: EvmAccountSource.IMPORTED as const,
      id: 2,
      accounts: [
        {
          id: 0,
          path: '',
          address: '0x1234567890abcdef1234567890abcdef12345678',
          privateKey: '0xabc',
          nickname: 'hot',
        },
      ],
    },
    {
      type: EvmAccountSource.LEDGER as const,
      id: 3,
      accounts: [
        {
          id: 0,
          path: "m/44'/60'/0'/0/0",
          address: '0xledger',
        },
      ],
    },
  ];

  it('exports seed and imported sources and skips ledger', () => {
    const entries = buildEvmQrAccountsFromStoredSources(sources as any);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ kind: 'seed', nickname: 'Main' });
    expect(entries[1]).toMatchObject({
      kind: 'imported',
      address: '0x1234567890abcdef1234567890abcdef12345678',
    });
  });

  it('builds independently importable multi-page urls', () => {
    const urls = buildEvmAccountQrExportUrls(sources as any);
    expect(urls).toHaveLength(2);
    expect(urls[0].startsWith(EVM_ACCOUNT_QR_PREFIX)).toBe(true);
    expect(decodeEvmAccountQrPayload(urls[0])?.page).toEqual({
      index: 1,
      total: 2,
    });
    expect(decodeEvmAccountQrPayload(urls[1])?.accounts[0].kind).toBe(
      'imported',
    );
  });
});
