import { VaultKey } from '@reference-data/vault-message-key.enum';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import { getFakeStore } from 'src/__tests__/utils-for-testing/fake-store';
import { initialEmptyStateStore } from 'src/__tests__/utils-for-testing/initial-states';
import * as mkActions from 'src/popup/multichain/actions/mk.actions';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import VaultUtils from 'src/utils/vault.utils';

describe('mk.actions tests:\n', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });
  describe('setMk tests:\n', () => {
    test('Must set mk', async () => {
      const mockSave = jest
        .spyOn(VaultUtils, 'saveValueInVault')
        .mockResolvedValue(true);
      const afterUnlockSpy = jest
        .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettingsAfterUnlock')
        .mockResolvedValue(undefined);
      const fakeStore = getFakeStore(initialEmptyStateStore);
      fakeStore.dispatch<any>(mkActions.setMk(mk.user.two, false));
      expect(fakeStore.getState().mk).toBe(mk.user.two);
      expect(mockSave).toHaveBeenCalledWith(VaultKey.__MK, mk.user.two);
      await mockSave.mock.results[0].value;
      expect(afterUnlockSpy).toHaveBeenCalledWith(mk.user.two);
      mockSave.mockRestore();
    });
    test('As empty will still set mk', () => {
      const mockSave = jest
        .spyOn(VaultUtils, 'saveValueInVault')
        .mockImplementation(() => Promise.resolve());
      const fakeStore = getFakeStore(initialEmptyStateStore);
      const emptyMk = '';
      fakeStore.dispatch<any>(mkActions.setMk(emptyMk, false));
      expect(fakeStore.getState().mk).toBe(emptyMk);
      expect(mockSave).toHaveBeenCalledWith(VaultKey.__MK, emptyMk);
      mockSave.mockRestore();
    });
  });

  describe('forgetMk tests:\n', () => {
    test('clears the session only after the master password is removed', async () => {
      let releaseRemove = (_value?: unknown) => {};
      const mockRemove = jest
        .spyOn(VaultUtils, 'removeFromVault')
        .mockImplementation(
          () =>
            new Promise((resolve) => {
              releaseRemove = resolve;
            }),
        );
      const clearCache = jest.spyOn(EncryptedLocalStorageUtils, 'clearCache');
      const fakeStore = getFakeStore({
        ...initialEmptyStateStore,
        mk: mk.user.two,
      });

      const pending = fakeStore.dispatch<any>(mkActions.forgetMk());

      expect(clearCache).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledWith(VaultKey.__MK);
      expect(fakeStore.getState().mk).toBe(mk.user.two);
      releaseRemove(true);
      await pending;
      expect(fakeStore.getState().mk).toBe('');
      mockRemove.mockRestore();
    });

    const mockVaultRead = (
      deliver: (
        message: (value: unknown) => void,
        disconnect: () => void,
      ) => void,
    ) =>
      jest.spyOn(chrome.runtime, 'connect').mockImplementation(() => {
        let onMessage: (value: unknown) => void = () => undefined;
        let onDisconnect: () => void = () => undefined;
        return {
          onMessage: {
            addListener: (listener: (value: unknown) => void) => {
              onMessage = listener;
            },
            removeListener: jest.fn(),
          },
          onDisconnect: {
            addListener: (listener: () => void) => {
              onDisconnect = listener;
            },
            removeListener: jest.fn(),
          },
          disconnect: jest.fn(),
          postMessage: jest.fn(() => {
            deliver(onMessage, onDisconnect);
          }),
        } as unknown as chrome.runtime.Port;
      });

    test.each([
      ['false', false],
      ['an ambiguous result', undefined],
    ])(
      'keeps the session when removal returns %s and the password remains',
      async (_label, removed) => {
        const connect = mockVaultRead((message) => message('still-here'));
        jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(removed);
        const fakeStore = getFakeStore({
          ...initialEmptyStateStore,
          mk: mk.user.two,
        });

        await expect(
          fakeStore.dispatch<any>(mkActions.forgetMk()),
        ).rejects.toThrow('Unable to lock the wallet');
        expect(fakeStore.getState().mk).toBe(mk.user.two);
        expect(connect).toHaveBeenCalled();
        connect.mockRestore();
      },
    );

    test.each([
      ['false', false],
      ['an ambiguous result', undefined],
    ])(
      'clears the session when removal returns %s and the vault is already empty',
      async (_label, removed) => {
        const connect = mockVaultRead((message) => message(undefined));
        jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(removed);
        const fakeStore = getFakeStore({
          ...initialEmptyStateStore,
          mk: mk.user.two,
        });

        await fakeStore.dispatch<any>(mkActions.forgetMk());
        expect(fakeStore.getState().mk).toBe('');
        connect.mockRestore();
      },
    );

    test('keeps the session when the vault cannot be read and the offscreen document still exists', async () => {
      const originalOffscreen = chrome.offscreen;
      (chrome as any).offscreen = {
        hasDocument: jest.fn().mockResolvedValue(true),
      };
      const connect = mockVaultRead((_message, disconnect) => disconnect());
      jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(undefined);
      const fakeStore = getFakeStore({
        ...initialEmptyStateStore,
        mk: mk.user.two,
      });

      try {
        await expect(
          fakeStore.dispatch<any>(mkActions.forgetMk()),
        ).rejects.toThrow('Unable to lock the wallet');
        expect(fakeStore.getState().mk).toBe(mk.user.two);
      } finally {
        connect.mockRestore();
        (chrome as any).offscreen = originalOffscreen;
      }
    });

    test('clears the session when the offscreen vault document no longer exists', async () => {
      const originalOffscreen = chrome.offscreen;
      (chrome as any).offscreen = {
        hasDocument: jest.fn().mockResolvedValue(false),
      };
      const connect = mockVaultRead((_message, disconnect) => disconnect());
      jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(undefined);
      const fakeStore = getFakeStore({
        ...initialEmptyStateStore,
        mk: mk.user.two,
      });

      try {
        await fakeStore.dispatch<any>(mkActions.forgetMk());
        expect(fakeStore.getState().mk).toBe('');
      } finally {
        connect.mockRestore();
        (chrome as any).offscreen = originalOffscreen;
      }
    });
  });
});
