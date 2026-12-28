import MkModule from '@background/mk.module';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import EncryptUtils from 'src/popup/hive/utils/encrypt.utils';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

describe('mk.module tests:\n', () => {
  const accountPayload = {
    list: [
      {
        name: 'alice',
        keys: {
          posting: 'posting-key',
          postingPubkey: 'STM123',
        },
      },
    ],
  };

  afterEach(() => {
    MkModule.registerAfterUnlockMigration(undefined);
    jest.clearAllMocks();
    jest.resetModules();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  it('Must get Mk', async () => {
    jest.spyOn(VaultUtils, 'getValueFromVault').mockResolvedValue(mk.user.one);

    expect(await MkModule.getMk()).toBe(mk.user.one);
  });

  it('Must return true when valid login', async () => {
    const encryptedAccounts = await EncryptUtils.encryptJson(
      accountPayload,
      mk.user.one,
    );

    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(encryptedAccounts);
    jest
      .spyOn(LocalStorageUtils, 'getMultipleValueFromLocalStorage')
      .mockResolvedValue({});

    expect(await MkModule.login(mk.user.one)).toBe(true);
  });

  it('Must return false when invalid login', async () => {
    const encryptedAccounts = await EncryptUtils.encryptJson(
      accountPayload,
      mk.user.one,
    );

    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(encryptedAccounts);
    jest
      .spyOn(LocalStorageUtils, 'getMultipleValueFromLocalStorage')
      .mockResolvedValue({});

    expect(await MkModule.login('not_the_one')).toBe(false);
  });

  it('Must return true when valid login relies on v2 keyless storage', async () => {
    const keylessPayload = await EncryptUtils.encryptJson(
      {
        list: {
          alice: [{ appName: 'peakd.com', authKey: 'auth-key' }],
        },
      },
      mk.user.one,
    );

    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockImplementation((key: LocalStorageKeyEnum) => {
        switch (key) {
          case LocalStorageKeyEnum.ACCOUNTS:
            return undefined;
          case LocalStorageKeyEnum.KEYLESS_KEYCHAIN_AUTH_DATA_USER_DICT:
            return keylessPayload;
          default:
            return undefined;
        }
      });
    jest
      .spyOn(LocalStorageUtils, 'getMultipleValueFromLocalStorage')
      .mockResolvedValue({
        [LocalStorageKeyEnum.KEYLESS_KEYCHAIN_ENABLED]: true,
        [LocalStorageKeyEnum.KEYLESS_KEYCHAIN_AUTH_DATA_USER_DICT]: keylessPayload,
      });

    expect(await MkModule.login(mk.user.one)).toBe(true);
  });

  it('waits for the registered migration and does not load it dynamically', async () => {
    jest.spyOn(VaultUtils, 'saveValueInVault').mockResolvedValue(true);
    const dynamicImport = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettingsAfterUnlock')
      .mockRejectedValue(new ReferenceError('document is not defined'));
    let releaseMigration: (() => void) | undefined;
    const migration = new Promise<void>((resolve) => {
      releaseMigration = resolve;
    });
    const registeredMigration = jest.fn(() => migration);
    MkModule.registerAfterUnlockMigration(registeredMigration);

    let settled = false;
    const pending = MkModule.saveMk(mk.user.two).then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(settled).toBe(false);
    expect(VaultUtils.saveValueInVault).toHaveBeenCalledWith(
      VaultKey.__MK,
      mk.user.two,
    );
    expect(registeredMigration).toHaveBeenCalledTimes(1);
    expect(dynamicImport).not.toHaveBeenCalled();
    releaseMigration?.();
    await pending;
    expect(settled).toBe(true);
  });

  it('keeps the vault write when the registered migration fails', async () => {
    jest.spyOn(VaultUtils, 'saveValueInVault').mockResolvedValue(true);
    const dynamicImport = jest.spyOn(
      EncryptedLocalStorageUtils,
      'migrateIdentitySettingsAfterUnlock',
    );
    const logged = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    MkModule.registerAfterUnlockMigration(() =>
      Promise.reject(new Error('migration failed')),
    );

    await expect(MkModule.saveMk(mk.user.two)).resolves.toBeUndefined();

    expect(VaultUtils.saveValueInVault).toHaveBeenCalledWith(
      VaultKey.__MK,
      mk.user.two,
    );
    expect(dynamicImport).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith(
      'Unable to finish identity migration after unlock',
      expect.any(Error),
    );
  });

  it('does not dynamic-import migration when none is registered', async () => {
    MkModule.registerAfterUnlockMigration(undefined);
    jest.spyOn(VaultUtils, 'saveValueInVault').mockResolvedValue(true);
    const dynamicImport = jest.spyOn(
      EncryptedLocalStorageUtils,
      'migrateIdentitySettingsAfterUnlock',
    );
    jest.spyOn(Logger, 'error').mockImplementation(() => undefined);

    await MkModule.saveMk(mk.user.two);

    expect(VaultUtils.saveValueInVault).toHaveBeenCalledWith(
      VaultKey.__MK,
      mk.user.two,
    );
    expect(dynamicImport).not.toHaveBeenCalled();
  });

  it('removes the master password before it resolves', async () => {
    let vaultMk: string | undefined = mk.user.one;
    jest
      .spyOn(VaultUtils, 'getValueFromVault')
      .mockImplementation(async () => vaultMk);
    jest.spyOn(VaultUtils, 'removeFromVault').mockImplementation(async () => {
      vaultMk = undefined;
      return true;
    });
    jest
      .spyOn(VaultUtils, 'saveValueInVault')
      .mockImplementation(async (_key: string, value: string) => {
        vaultMk = value;
        return true;
      });
    const migration = jest.fn().mockResolvedValue(undefined);
    MkModule.registerAfterUnlockMigration(migration);

    await MkModule.lock();

    expect(vaultMk).toBeUndefined();
    await expect(MkModule.getMk()).resolves.toBeUndefined();
    expect(migration).not.toHaveBeenCalled();

    await MkModule.saveMk(mk.user.two);

    expect(vaultMk).toBe(mk.user.two);
    expect(migration).toHaveBeenCalledTimes(1);
  });

  it('removes the master password while the identity lock is held', async () => {
    const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
    let releaseLock = () => {};
    let markEntered = () => {};
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (_name: string, callback: () => Promise<unknown>) => {
          markEntered();
          await new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          return callback();
        },
      },
    });
    const remove = jest
      .spyOn(VaultUtils, 'removeFromVault')
      .mockResolvedValue(true);
    const holding = EncryptedLocalStorageUtils.withIdentityStorageLock(
      async () => 'held',
    );

    try {
      await entered;
      await MkModule.lock();
      expect(remove).toHaveBeenCalledWith(VaultKey.__MK);
      releaseLock();
      await expect(holding).resolves.toBe('held');
    } finally {
      releaseLock();
      if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
      else Reflect.deleteProperty(navigator, 'locks');
    }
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

  it('resolves when vault removal succeeds without another read', async () => {
    const connect = jest.spyOn(chrome.runtime, 'connect');
    jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(true);

    await expect(MkModule.lock()).resolves.toBeUndefined();
    expect(VaultUtils.removeFromVault).toHaveBeenCalledWith(VaultKey.__MK);
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ['false', false],
    ['an ambiguous result', undefined],
  ])(
    'rejects when vault removal returns %s and the master password remains',
    async (_label, removed) => {
      jest.spyOn(VaultUtils, 'getValueFromVault').mockResolvedValue('still-here');
      jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(removed);
      mockVaultRead((message) => message('still-here'));

      await expect(MkModule.lock()).rejects.toThrow('Unable to lock the wallet');
      await expect(MkModule.getMk()).resolves.toBe('still-here');
    },
  );

  it.each([
    ['false', false],
    ['an ambiguous result', undefined],
  ])(
    'resolves when vault removal returns %s and the vault is already empty',
    async (_label, removed) => {
      jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(removed);
      mockVaultRead((message) => message(undefined));

      await expect(MkModule.lock()).resolves.toBeUndefined();
    },
  );

  it('rejects when the vault cannot be read and the offscreen document still exists', async () => {
    const originalOffscreen = chrome.offscreen;
    (chrome as any).offscreen = {
      hasDocument: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(VaultUtils, 'getValueFromVault').mockResolvedValue('still-here');
    jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(undefined);
    mockVaultRead((_message, disconnect) => disconnect());

    try {
      await expect(MkModule.lock()).rejects.toThrow('Unable to lock the wallet');
      await expect(MkModule.getMk()).resolves.toBe('still-here');
    } finally {
      (chrome as any).offscreen = originalOffscreen;
    }
  });

  it('resolves when the offscreen vault document no longer exists', async () => {
    const originalOffscreen = chrome.offscreen;
    (chrome as any).offscreen = {
      hasDocument: jest.fn().mockResolvedValue(false),
    };
    jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(undefined);
    mockVaultRead((_message, disconnect) => disconnect());

    try {
      await expect(MkModule.lock()).resolves.toBeUndefined();
    } finally {
      (chrome as any).offscreen = originalOffscreen;
    }
  });
});
