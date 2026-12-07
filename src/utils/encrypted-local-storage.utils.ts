import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import {
  IDENTITY_STORAGE_KEYS,
  isIdentityStorageKey,
} from '@reference-data/identity-storage-keys.list';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import EncryptUtils from 'src/popup/hive/utils/encrypt.utils';
import {
  getMultipleValueFromLocalStorageRaw,
  getValueFromLocalStorageRaw,
  saveValueInLocalStorageRaw,
} from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

const plaintextCache = new Map<LocalStorageKeyEnum, unknown>();
let identityCacheEpoch = 0;

const sameStoredValue = (left: unknown, right: unknown) => {
  if (Object.is(left, right)) {
    return true;
  }
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  ) {
    return false;
  }
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
};

const vaultStillHasMk = async (mk: string) =>
  (await VaultUtils.getValueFromVault(VaultKey.__MK)) === mk;

const migrationStillCurrent = async (epoch: number, mk: string) => {
  if (identityCacheEpoch !== epoch) return false;
  if (!(await vaultStillHasMk(mk))) return false;
  return identityCacheEpoch === epoch;
};

// One exclusive lock shared by every extension context. It is not reentrant:
// a caller that already holds it must not request it again.
const withIdentityStorageLock = <T>(action: () => Promise<T>): Promise<T> =>
  globalThis.navigator?.locks
    ? globalThis.navigator.locks.request('keychain-identity-storage', action)
    : action();

const cachePlaintextIfCurrent = async (
  epoch: number,
  mk: string,
  key: LocalStorageKeyEnum,
  value: unknown,
) => {
  if (!(await migrationStillCurrent(epoch, mk))) return false;
  if (identityCacheEpoch !== epoch) return false;
  plaintextCache.set(key, value);
  return true;
};

const resolveMk = async (mk?: string): Promise<string | undefined> => {
  if (mk !== undefined) {
    return mk.length > 0 ? mk : undefined;
  }
  if (process.env.JEST_WORKER_ID) {
    return undefined;
  }
  try {
    const vaultMk = await VaultUtils.getValueFromVault(VaultKey.__MK);
    return typeof vaultMk === 'string' && vaultMk.length > 0
      ? vaultMk
      : undefined;
  } catch {
    return undefined;
  }
};

const unwrapEncryptedPayload = (decrypted: { list?: unknown } | null) => {
  if (!decrypted || decrypted.list === undefined || decrypted.list === null) {
    return undefined;
  }
  return decrypted.list;
};

const isMissingValue = (value: unknown) =>
  value === undefined || value === null;

const getOrCreateIdentitySalt = async (): Promise<string> => {
  const storedSalt = await getValueFromLocalStorageRaw(
    LocalStorageKeyEnum.IDENTITY_STORAGE_SALT,
  );
  if (typeof storedSalt === 'string' && storedSalt.length > 0) {
    return storedSalt;
  }

  const identityValues = await getMultipleValueFromLocalStorageRaw(
    IDENTITY_STORAGE_KEYS,
  );
  for (const value of Object.values(identityValues ?? {})) {
    if (typeof value === 'string' && EncryptUtils.isEncryptedJsonV2(value)) {
      const salt = EncryptUtils.parseEncryptedJsonV2Salt(value);
      if (salt) {
        await saveValueInLocalStorageRaw(
          LocalStorageKeyEnum.IDENTITY_STORAGE_SALT,
          salt,
        );
        return salt;
      }
    }
  }

  const salt = EncryptUtils.generateAesGcmSaltBase64();
  await saveValueInLocalStorageRaw(
    LocalStorageKeyEnum.IDENTITY_STORAGE_SALT,
    salt,
  );
  return salt;
};

const decryptStoredValue = async (
  stored: unknown,
  mk: string,
): Promise<unknown> => {
  if (typeof stored !== 'string' || !EncryptUtils.isEncryptedJsonV2(stored)) {
    return stored;
  }
  const decrypted = await EncryptUtils.decryptToJson(stored, mk);
  return unwrapEncryptedPayload(decrypted);
};

const getEncryptedJson = async (
  key: LocalStorageKeyEnum,
  mk?: string,
): Promise<any> => {
  if (!isIdentityStorageKey(key)) {
    return getValueFromLocalStorageRaw(key);
  }

  if (plaintextCache.has(key)) {
    return plaintextCache.get(key);
  }

  return withIdentityStorageLock(() => readIdentitySetting(key, mk));
};

const readIdentitySetting = async (
  key: LocalStorageKeyEnum,
  mk?: string,
): Promise<any> => {
  if (plaintextCache.has(key)) {
    return plaintextCache.get(key);
  }

  const stored = await getValueFromLocalStorageRaw(key);
  if (isMissingValue(stored)) {
    return stored;
  }

  const isCiphertext =
    typeof stored === 'string' && EncryptUtils.isEncryptedJsonV2(stored);

  if (!isCiphertext) {
    const resolvedMk = await resolveMk(mk);
    if (resolvedMk) {
      const latest = await getValueFromLocalStorageRaw(key);
      if (sameStoredValue(latest, stored)) {
        await saveEncryptedJsonWithinLock(key, stored, resolvedMk);
      }
    }
    return stored;
  }

  const resolvedMk = await resolveMk(mk);
  if (!resolvedMk) {
    return undefined;
  }

  const epoch = identityCacheEpoch;
  const decrypted = await decryptStoredValue(stored, resolvedMk);
  if (decrypted === undefined) {
    Logger.error(`Unable to decrypt identity setting: ${key}`);
    return undefined;
  }
  // The vault can still hold the previous password while a caller decrypts
  // with the new one. An empty vault or a newer epoch means the wallet locked.
  const vaultMk = await VaultUtils.getValueFromVault(VaultKey.__MK);
  if (
    typeof vaultMk !== 'string' ||
    vaultMk.length === 0 ||
    identityCacheEpoch !== epoch
  ) {
    return undefined;
  }
  plaintextCache.set(key, decrypted);
  return decrypted;
};

// Does not request the identity Web Lock. Callers that already hold that lock
// must use this directly; requesting it again deadlocks.
const saveEncryptedJsonWithinLock = async (
  key: LocalStorageKeyEnum,
  value: unknown,
  mk?: string,
): Promise<void> => {
  if (!isIdentityStorageKey(key)) {
    await saveValueInLocalStorageRaw(key, value);
    return;
  }

  const epoch = identityCacheEpoch;
  const resolvedMk = await resolveMk(mk);
  if (!resolvedMk) {
    Logger.error(`Skipping identity setting write without mk: ${key}`);
    return;
  }

  const salt = await getOrCreateIdentitySalt();
  const encrypted = await EncryptUtils.encryptJsonWithSalt(
    { list: value },
    resolvedMk,
    salt,
  );
  await saveValueInLocalStorageRaw(key, encrypted);
  // Re-encryption passes the new password while the vault still has the old
  // one. Only an empty vault, or a lock that bumped the epoch, skips the cache.
  if (identityCacheEpoch !== epoch) return;
  const vaultMk = await VaultUtils.getValueFromVault(VaultKey.__MK);
  if (
    typeof vaultMk !== 'string' ||
    vaultMk.length === 0 ||
    identityCacheEpoch !== epoch
  ) {
    return;
  }
  plaintextCache.set(key, value);
};

const saveEncryptedJson = (
  key: LocalStorageKeyEnum,
  value: unknown,
  mk?: string,
): Promise<void> =>
  withIdentityStorageLock(() => saveEncryptedJsonWithinLock(key, value, mk));

const migrateIdentitySettings = async (mk: string): Promise<void> => {
  if (!mk) {
    return;
  }
  // Popup permission writes, revocation, and password changes take this same
  // lock. Chain and account reads do not, so unlock is not stuck behind them.
  await withIdentityStorageLock(() => migrateIdentitySettingsWithinLock(mk));
};

const migrateIdentitySettingsWithinLock = async (mk: string): Promise<void> => {
  const epoch = identityCacheEpoch;
  if (!(await migrationStillCurrent(epoch, mk))) {
    return;
  }

  const storedValues = await getMultipleValueFromLocalStorageRaw(
    IDENTITY_STORAGE_KEYS,
  );

  for (const key of IDENTITY_STORAGE_KEYS) {
    if (!(await migrationStillCurrent(epoch, mk))) {
      return;
    }
    // The background validates and migrates this queue against the wallet inventory.
    if (key === LocalStorageKeyEnum.EVM_LIGHT_NODE_REGISTRATION_STATE) {
      continue;
    }
    const stored = storedValues[key];
    if (isMissingValue(stored)) {
      continue;
    }
    if (!sameStoredValue(await getValueFromLocalStorageRaw(key), stored)) {
      continue;
    }

    const isCiphertext =
      typeof stored === 'string' && EncryptUtils.isEncryptedJsonV2(stored);
    if (isCiphertext) {
      const decrypted = await decryptStoredValue(stored, mk);
      const latest = await getValueFromLocalStorageRaw(key);
      if (!(await migrationStillCurrent(epoch, mk))) return;
      if (decrypted === undefined || !sameStoredValue(latest, stored)) {
        continue;
      }
      if (!(await cachePlaintextIfCurrent(epoch, mk, key, decrypted))) return;
      continue;
    }

    const salt = await getOrCreateIdentitySalt();
    if (!(await migrationStillCurrent(epoch, mk))) return;
    const encrypted = await EncryptUtils.encryptJsonWithSalt(
      { list: stored },
      mk,
      salt,
    );
    const latest = await getValueFromLocalStorageRaw(key);
    if (!(await vaultStillHasMk(mk)) || identityCacheEpoch !== epoch) return;
    if (!sameStoredValue(latest, stored)) continue;
    await saveValueInLocalStorageRaw(key, encrypted);
    if (!(await cachePlaintextIfCurrent(epoch, mk, key, stored))) return;
  }
};

const migrateIdentitySettingsAfterUnlock = async (
  mk: string,
): Promise<void> => {
  if (mk) {
    await migrateIdentitySettings(mk);
  }
  const localStorageModule = await import(
    '@background/hive/modules/local-storage.module'
  );
  await localStorageModule.default.checkAndUpdateLocalStorage();
};

const reencryptIdentitySettings = (
  oldMk: string,
  newMk: string,
): Promise<void> => withIdentityStorageLock(async () => {
  const storedValues = await getMultipleValueFromLocalStorageRaw(
    IDENTITY_STORAGE_KEYS,
  );

  plaintextCache.clear();
  await saveValueInLocalStorageRaw(
    LocalStorageKeyEnum.IDENTITY_STORAGE_SALT,
    EncryptUtils.generateAesGcmSaltBase64(),
  );

  for (const key of IDENTITY_STORAGE_KEYS) {
    const stored = storedValues[key];
    if (isMissingValue(stored)) {
      continue;
    }
    const decrypted = await decryptStoredValue(stored, oldMk);
    if (decrypted === undefined) {
      continue;
    }
    await saveEncryptedJsonWithinLock(key, decrypted, newMk);
  }
});

const clearCache = () => {
  plaintextCache.clear();
  identityCacheEpoch += 1;
  EncryptUtils.clearDerivedKeyCache();
};

const removeCachedValue = (key: LocalStorageKeyEnum) => {
  plaintextCache.delete(key);
};

if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') {
      return;
    }
    for (const key of Object.keys(changes)) {
      if (isIdentityStorageKey(key)) {
        plaintextCache.delete(key as LocalStorageKeyEnum);
      }
    }
  });
}

// chrome.runtime.sendMessage is not delivered back to the sender, so the
// context that locks still clears its own cache. The same message is also
// sent when the vault is saved, and that must not cancel a migration.
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender?.id !== chrome.runtime.id) return;
    if (
      message?.command !== BackgroundCommand.EVM_WALLET_LOCK_STATE_CHANGED &&
      message?.command !== BackgroundCommand.LOCK_APP
    ) {
      return;
    }
    void VaultUtils.getValueFromVault(VaultKey.__MK).then(
      (vaultMk) => {
        if (typeof vaultMk === 'string' && vaultMk.length > 0) return;
        clearCache();
      },
      () => {
        clearCache();
      },
    );
  });
}

const EncryptedLocalStorageUtils = {
  getEncryptedJson,
  saveEncryptedJson,
  saveEncryptedJsonWithinLock,
  migrateIdentitySettings,
  migrateIdentitySettingsAfterUnlock,
  reencryptIdentitySettings,
  withIdentityStorageLock,
  decryptStoredValue,
  clearCache,
  removeCachedValue,
  isIdentityStorageKey,
};

export default EncryptedLocalStorageUtils;
