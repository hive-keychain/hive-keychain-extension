import MkModule from '@background/hive/modules/mk.module';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import EncryptUtils from 'src/popup/hive/utils/encrypt.utils';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils, {
  getValueFromLocalStorageRaw,
  saveValueInLocalStorageRaw,
} from 'src/utils/localStorage.utils';
import VaultUtils from 'src/utils/vault.utils';

type RuntimeListener = (
  message: { command?: string },
  sender?: chrome.runtime.MessageSender,
) => void;

const getWalletLockListener = () => {
  const event = chrome.runtime.onMessage as typeof chrome.runtime.onMessage & {
    getListeners?: () => Set<RuntimeListener>;
  };
  const listeners = [...(event.getListeners?.() ?? [])];
  const listener = listeners.find((candidate) => {
    const source = String(candidate);
    return (
      source.includes('EVM_WALLET_LOCK_STATE_CHANGED') ||
      source.includes('evmWalletLockStateChanged') ||
      source.includes('lockApp')
    );
  });
  if (listener) return listener;
  throw new Error(
    `lock listener missing among ${listeners.length}: ${listeners
      .map((candidate) => String(candidate).slice(0, 160))
      .join(' | ')}`,
  );
};

const permission = {
  alice: { 'https://dapp.example': { signBuffer: true } },
};
const revokedPermission = {
  alice: { 'https://dapp.example': { signBuffer: false } },
};

const encryptFast = async (payload: { list: unknown }, password: string) =>
  `enc:${password}:${JSON.stringify(payload.list)}`;

const decryptFast = async (message: unknown, password: string) => {
  const prefix = `enc:${password}:`;
  if (typeof message !== 'string' || !message.startsWith(prefix)) return null;
  return { list: JSON.parse(message.slice(prefix.length)) };
};

describe('identity storage synchronization', () => {
  const storage = new Map<string, unknown>();
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  let vaultMk: string | undefined;

  const installExclusiveLocks = () => {
    // Popup, dialog, and background share one origin-scoped Web Lock manager.
    let chain: Promise<unknown> = Promise.resolve();
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: <T,>(_name: string, callback: () => Promise<T> | T) => {
          const run = chain.then(() => callback(), () => callback());
          chain = run.then(
            () => undefined,
            () => undefined,
          );
          return run;
        },
      },
    });
  };

  const installFastCipher = () => {
    jest
      .spyOn(EncryptUtils, 'isEncryptedJsonV2')
      .mockImplementation(
        (value: unknown) => typeof value === 'string' && value.startsWith('enc:'),
      );
    jest
      .spyOn(EncryptUtils, 'encryptJsonWithSalt')
      .mockImplementation(
        async (payload: { list: unknown }, password: string) =>
          encryptFast(payload, password),
      );
    jest
      .spyOn(EncryptUtils, 'decryptToJson')
      .mockImplementation(
        async (message: unknown, password: string) => decryptFast(message, password),
      );
  };

  const blockFirstEncryption = () => {
    let opened = false;
    let releaseEncryption = () => {};
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    jest
      .spyOn(EncryptUtils, 'encryptJsonWithSalt')
      .mockImplementation(async (payload: { list: unknown }, password: string) => {
        if (!opened) {
          opened = true;
          markStarted();
          await new Promise<void>((resolve) => {
            releaseEncryption = resolve;
          });
        }
        return encryptFast(payload, password);
      });
    return { started, release: () => releaseEncryption() };
  };

  beforeEach(() => {
    storage.clear();
    vaultMk = mk.user.one;
    EncryptedLocalStorageUtils.clearCache();
    jest
      .spyOn(VaultUtils, 'getValueFromVault')
      .mockImplementation(async () => vaultMk);
    jest
      .spyOn(VaultUtils, 'removeFromVault')
      .mockImplementation(async () => {
        vaultMk = undefined;
        return true;
      });
    jest
      .spyOn(chrome.storage.local, 'get')
      .mockImplementation((keys: any, callback: any) => {
        const result: Record<string, unknown> = {};
        const requested = Array.isArray(keys) ? keys : [keys];
        for (const key of requested) {
          if (storage.has(key)) result[key] = storage.get(key);
        }
        callback(result);
      });
    jest
      .spyOn(chrome.storage.local, 'set')
      .mockImplementation((items: Record<string, unknown>, callback?: () => void) => {
        Object.entries(items).forEach(([key, value]) => storage.set(key, value));
        callback?.();
      });
    jest
      .spyOn(chrome.storage.local, 'remove')
      .mockImplementation((keys: any, callback?: () => void) => {
        const requested = Array.isArray(keys) ? keys : [keys];
        for (const key of requested) storage.delete(key);
        callback?.();
      });
    installFastCipher();
  });

  afterEach(() => {
    EncryptedLocalStorageUtils.clearCache();
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
    else Reflect.deleteProperty(navigator, 'locks');
    jest.restoreAllMocks();
  });

  it('keeps a permission revoked while migration shares the identity lock', async () => {
    installExclusiveLocks();
    await saveValueInLocalStorageRaw(LocalStorageKeyEnum.NO_CONFIRM, permission);
    const encryption = blockFirstEncryption();
    const migrating = EncryptedLocalStorageUtils.migrateIdentitySettings(mk.user.one);
    await encryption.started;

    let revoked = false;
    const revoking = LocalStorageUtils.removeFromLocalStorage(
      LocalStorageKeyEnum.NO_CONFIRM,
    ).then(() => {
      revoked = true;
    });
    await Promise.resolve();

    expect(revoked).toBe(false);
    expect(storage.has(LocalStorageKeyEnum.NO_CONFIRM)).toBe(true);
    encryption.release();
    await migrating;
    await revoking;
    expect(storage.has(LocalStorageKeyEnum.NO_CONFIRM)).toBe(false);
  });

  it('keeps a permission update that arrives during migration', async () => {
    installExclusiveLocks();
    await saveValueInLocalStorageRaw(LocalStorageKeyEnum.NO_CONFIRM, permission);
    const encryption = blockFirstEncryption();
    const migrating = EncryptedLocalStorageUtils.migrateIdentitySettings(mk.user.one);
    await encryption.started;
    const saving = EncryptedLocalStorageUtils.saveEncryptedJson(
      LocalStorageKeyEnum.NO_CONFIRM,
      revokedPermission,
      mk.user.one,
    );

    encryption.release();
    await migrating;
    await saving;
    EncryptedLocalStorageUtils.clearCache();

    await expect(
      EncryptedLocalStorageUtils.getEncryptedJson(
        LocalStorageKeyEnum.NO_CONFIRM,
        mk.user.one,
      ),
    ).resolves.toEqual(revokedPermission);
  });

  it('applies a password change that waits for migration', async () => {
    installExclusiveLocks();
    await saveValueInLocalStorageRaw(
      LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
      'alice',
    );
    const encryption = blockFirstEncryption();
    const migrating = EncryptedLocalStorageUtils.migrateIdentitySettings(mk.user.one);
    await encryption.started;

    let changed = false;
    const changing = EncryptedLocalStorageUtils.reencryptIdentitySettings(
      mk.user.one,
      'new-password-16chars',
    ).then(() => {
      changed = true;
    });
    await Promise.resolve();
    expect(changed).toBe(false);

    encryption.release();
    await migrating;
    await changing;

    await expect(
      getValueFromLocalStorageRaw(LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME),
    ).resolves.toBe(`enc:new-password-16chars:${JSON.stringify('alice')}`);
    EncryptedLocalStorageUtils.clearCache();
    await expect(
      EncryptedLocalStorageUtils.getEncryptedJson(
        LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
        'new-password-16chars',
      ),
    ).resolves.toBe('alice');
    EncryptedLocalStorageUtils.clearCache();
    await expect(
      EncryptedLocalStorageUtils.getEncryptedJson(
        LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
        mk.user.one,
      ),
    ).resolves.toBeUndefined();
  });

  it('locks the wallet while migration is still decrypting', async () => {
    installExclusiveLocks();
    await EncryptedLocalStorageUtils.saveEncryptedJson(
      LocalStorageKeyEnum.NO_CONFIRM,
      permission,
      mk.user.one,
    );
    const storedBefore = await getValueFromLocalStorageRaw(
      LocalStorageKeyEnum.NO_CONFIRM,
    );
    EncryptedLocalStorageUtils.clearCache();
    let releaseDecrypt = () => {};
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    jest.spyOn(EncryptUtils, 'decryptToJson').mockImplementation(async (message, password) => {
      markStarted();
      await new Promise<void>((resolve) => {
        releaseDecrypt = resolve;
      });
      return decryptFast(message, password);
    });
    const migrating = EncryptedLocalStorageUtils.migrateIdentitySettings(mk.user.one);
    await started;

    await MkModule.lock();

    expect(vaultMk).toBeUndefined();
    await expect(MkModule.getMk()).resolves.toBeUndefined();
    releaseDecrypt();
    await migrating;
    await expect(
      EncryptedLocalStorageUtils.getEncryptedJson(LocalStorageKeyEnum.NO_CONFIRM),
    ).resolves.toBeUndefined();
    await expect(
      getValueFromLocalStorageRaw(LocalStorageKeyEnum.NO_CONFIRM),
    ).resolves.toEqual(storedBefore);
  });

  it('drops another context cache when the wallet locks', async () => {
    const walletLockListener = getWalletLockListener();
    await EncryptedLocalStorageUtils.saveEncryptedJson(
      LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
      'alice',
      mk.user.one,
    );
    const extensionId = 'keychain-test-extension';
    const originalId = Object.getOwnPropertyDescriptor(chrome.runtime, 'id');
    Object.defineProperty(chrome.runtime, 'id', {
      configurable: true,
      value: extensionId,
    });

    const notify = (command: BackgroundCommand, id: string) => {
      walletLockListener(
        { command },
        { id } as chrome.runtime.MessageSender,
      );
    };
    try {
      notify(BackgroundCommand.LOCK_APP, 'someone-else');
      notify(BackgroundCommand.EVM_WALLET_LOCK_STATE_CHANGED, extensionId);
      await Promise.resolve();
      await Promise.resolve();
      await expect(
        EncryptedLocalStorageUtils.getEncryptedJson(
          LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
          mk.user.one,
        ),
      ).resolves.toBe('alice');

      vaultMk = undefined;
      notify(BackgroundCommand.LOCK_APP, extensionId);
      await Promise.resolve();
      await Promise.resolve();
      await expect(
        EncryptedLocalStorageUtils.getEncryptedJson(
          LocalStorageKeyEnum.ACTIVE_ACCOUNT_NAME,
          mk.user.one,
        ),
      ).resolves.toBeUndefined();
    } finally {
      if (originalId) Object.defineProperty(chrome.runtime, 'id', originalId);
      else delete (chrome.runtime as { id?: string }).id;
    }
  });
});
