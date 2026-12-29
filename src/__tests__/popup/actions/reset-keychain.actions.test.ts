import { EvmAccountSource } from '@popup/evm/interfaces/wallet.interface';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { keys } from 'src/__tests__/utils-for-testing/data/keys';
import { localAccounts } from 'src/__tests__/utils-for-testing/data/local-accounts';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import { getFakeStore } from 'src/__tests__/utils-for-testing/fake-store';
import { initialEmptyStateStore } from 'src/__tests__/utils-for-testing/initial-states';
import { EvmWalletUtils } from 'src/popup/evm/utils/wallet.utils';
import {
  clearDecryptedWalletState,
  resetKeychain,
} from 'src/popup/multichain/actions/reset-keychain.actions';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import VaultUtils from 'src/utils/vault.utils';

const evmAccount = {
  id: 0,
  path: "m/44'/60'/0'/0/0",
  seedId: 1,
  source: EvmAccountSource.SEED,
  wallet: {
    address: '0x1234567890123456789012345678901234567890',
    privateKey: '0xabc',
  },
} as any;

describe('clearDecryptedWalletState', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('drops decrypted Hive and EVM accounts and keeps signup state', () => {
    const invalidateCache = jest.spyOn(
      EvmWalletUtils,
      'invalidateRebuildAccountsCache',
    );
    const store = getFakeStore({
      ...initialEmptyStateStore,
      mk: mk.user.one,
      hasFinishedSignup: true,
      hive: {
        ...initialEmptyStateStore.hive,
        accounts: [localAccounts.user1],
        activeAccount: {
          ...initialEmptyStateStore.hive.activeAccount,
          name: localAccounts.user1.name,
          keys: keys.keysUser1,
        },
      },
      evm: {
        ...initialEmptyStateStore.evm,
        accounts: [evmAccount],
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: evmAccount.wallet.address,
          wallet: evmAccount.wallet,
        },
      },
    });

    store.dispatch<any>(clearDecryptedWalletState());

    expect(store.getState().mk).toBe(mk.user.one);
    expect(store.getState().hasFinishedSignup).toBe(true);
    expect(store.getState().hive.accounts).toEqual([]);
    expect(store.getState().hive.activeAccount.keys).toEqual({});
    expect(store.getState().hive.activeAccount.name).toBeUndefined();
    expect(store.getState().evm.accounts).toEqual([]);
    expect(store.getState().evm.activeAccount.wallet).toEqual({});
    expect(invalidateCache).toHaveBeenCalledTimes(1);
  });
});

describe('resetKeychain', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('clears accounts, the master password, signup state, and local storage', async () => {
    jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(true);
    jest
      .spyOn(LocalStorageUtils, 'clearLocalStorage')
      .mockResolvedValue(undefined);
    const store = getFakeStore({
      ...initialEmptyStateStore,
      mk: mk.user.one,
      hasFinishedSignup: true,
      hive: {
        ...initialEmptyStateStore.hive,
        accounts: [{ name: 'alice', keys: {} }],
      },
    });

    await store.dispatch<any>(resetKeychain());

    expect(store.getState().mk).toBe('');
    expect(store.getState().hasFinishedSignup).toBe(false);
    expect(store.getState().hive.accounts).toEqual([]);
    expect(store.getState().evm.accounts).toEqual([]);
    expect(LocalStorageUtils.clearLocalStorage).toHaveBeenCalled();
    expect(VaultUtils.removeFromVault).toHaveBeenCalledWith(VaultKey.__MK);
  });
});
