import {
  buildDefaultDisplayOrder,
  getDisplayOrderIndices,
  getOrderRefKey,
  mergeDisplayOrder,
} from 'hive-keychain-commons/lib/evm/account-selector-order.utils';
import type { AccountSelectorOrderRef } from 'hive-keychain-commons/lib/evm/account-selector-order.utils';
import {
  EvmAccountSource,
  EvmLedgerDerivationMode,
} from '@popup/evm/interfaces/wallet.interface';
import type { EvmAccountPublic } from '@popup/evm/interfaces/wallet.interface';

const restored: EvmAccountPublic[] = [
  {
    address: '0x0000000000000000000000000000000000000001',
    seedId: 2,
    id: 0,
    path: "44'/60'/0'/0/0",
    nickname: 'Restored',
    seedNickname: 'Main',
    source: EvmAccountSource.SEED,
    order: 4,
  },
  {
    address: '0x0000000000000000000000000000000000000001',
    seedId: 4,
    id: 0,
    path: '',
    source: EvmAccountSource.IMPORTED,
  },
  {
    address: '0x0000000000000000000000000000000000000003',
    seedId: 5,
    id: 1,
    path: "44'/60'/1'/0/0",
    derivationMode: EvmLedgerDerivationMode.LEDGER_LIVE,
    source: EvmAccountSource.LEDGER,
    order: 0,
  },
  {
    address: '0x0000000000000000000000000000000000000004',
    seedId: 2,
    id: 1,
    path: "44'/60'/0'/0/1",
    source: EvmAccountSource.SEED,
    hide: true,
  },
];

const visible = restored.filter((account) => !account.hide);
const alice: AccountSelectorOrderRef = { type: 'hive', name: 'alice' };
const bob: AccountSelectorOrderRef = { type: 'hive', name: 'bob' };
const seed: AccountSelectorOrderRef = { type: 'evm', seedId: 2, accountId: 0 };
const imported: AccountSelectorOrderRef = {
  type: 'evm',
  seedId: 4,
  accountId: 0,
};
const ledger: AccountSelectorOrderRef = {
  type: 'evm',
  seedId: 5,
  accountId: 1,
};
const hidden: AccountSelectorOrderRef = {
  type: 'evm',
  seedId: 2,
  accountId: 1,
};

describe('shared public account selector ordering', () => {
  it('keeps restored Hive order and stable EVM ties, without sorting the input', () => {
    expect(buildDefaultDisplayOrder(['bob', 'alice'], visible)).toEqual([
      bob,
      alice,
      imported,
      ledger,
      seed,
    ]);
    expect(visible.map((account) => account.seedId)).toEqual([2, 4, 5]);
    expect(restored.map((account) => account.source)).toEqual([
      'seed',
      'imported',
      'ledger',
      'seed',
    ]);
    expect(restored[2].derivationMode).toBe('ledger_live');
    expect([bob, seed, imported].map(getOrderRefKey)).toEqual([
      'hive:bob',
      'evm:2-0',
      'evm:4-0',
    ]);
  });

  it('preserves a mixed saved order and appends discoveries in input order', () => {
    const saved = [
      ledger,
      alice,
      hidden,
      ledger,
      { type: 'hive', name: 'gone' },
    ] as const;
    expect(mergeDisplayOrder(saved, ['bob', 'alice'], visible)).toEqual([
      ledger,
      alice,
      bob,
      seed,
      imported,
    ]);
  });

  it('uses the last row for a saved identity and the first for an unsaved tie', () => {
    expect(
      getDisplayOrderIndices(
        [alice, seed, bob, imported, seed, alice],
        [hidden, seed, seed],
      ),
    ).toEqual([4, 0, 2, 3]);
  });
});
