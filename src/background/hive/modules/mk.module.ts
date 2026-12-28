import { KeylessKeychainUtils } from '@background/utils/keyless-keychain.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import EncryptUtils from 'src/popup/hive/utils/encrypt.utils';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

type AfterUnlockMigration = () => Promise<void>;

let afterUnlockMigration: AfterUnlockMigration | undefined;

const getMk = () => {
  return VaultUtils.getValueFromVault(VaultKey.__MK);
};

const login = async (mk: string) => {
  const hiveEncryptedAccounts =
    await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.ACCOUNTS,
    );
  const hiveAccounts = await EncryptUtils.decryptToJson(
    hiveEncryptedAccounts,
    mk,
  );

  if (
    hiveAccounts &&
    hiveEncryptedAccounts &&
    !EncryptUtils.isEncryptedJsonV2(hiveEncryptedAccounts)
  ) {
    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.ACCOUNTS,
      await EncryptUtils.encryptJson({ list: hiveAccounts.list }, mk),
    );
  }
  if (!!hiveAccounts) return true;

  const evmEncryptedAccounts = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.EVM_ACCOUNTS,
  );
  const evmAccounts = await EncryptUtils.decryptToJson(
    evmEncryptedAccounts,
    mk,
  );

  if (
    evmAccounts &&
    evmEncryptedAccounts &&
    !EncryptUtils.isEncryptedJsonV2(evmEncryptedAccounts)
  ) {
    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.EVM_ACCOUNTS,
      await EncryptUtils.encryptJson({ list: evmAccounts.list }, mk),
    );
  }
  if (!!evmAccounts) return true;

  const storage = await LocalStorageUtils.getMultipleValueFromLocalStorage([
    LocalStorageKeyEnum.KEYLESS_KEYCHAIN_ENABLED,
    LocalStorageKeyEnum.KEYLESS_KEYCHAIN_AUTH_DATA_USER_DICT,
  ]);

  if (
    storage[LocalStorageKeyEnum.KEYLESS_KEYCHAIN_ENABLED] &&
    storage[LocalStorageKeyEnum.KEYLESS_KEYCHAIN_AUTH_DATA_USER_DICT]
  ) {
    try {
      const res =
        await KeylessKeychainUtils.getKeylessAuthDataUserDictionaryFromPassword(
          mk,
        );
      return !!res;
    } catch (error) {
      return false;
    }
  }

  return false;
};

const registerAfterUnlockMigration = (
  migration?: AfterUnlockMigration,
) => {
  afterUnlockMigration = migration;
};

const saveMk = async (newMk: string) => {
  await VaultUtils.saveValueInVault(VaultKey.__MK, newMk);
  // The service worker cannot dynamic-import the storage module: webpack
  // loads that chunk with a script tag, and document does not exist there.
  // The registered migration is already in memory. Wait for it so identity
  // reads and writes do not race the unlock, but do not reject the caller if
  // it fails — a thrown migration would leave the approval at the unlock stage.
  const migration = afterUnlockMigration;
  if (!migration) {
    Logger.error(
      'Unable to finish identity migration after unlock',
      new Error('Identity migration is not registered'),
    );
    return;
  }
  try {
    await migration();
  } catch (error) {
    Logger.error('Unable to finish identity migration after unlock', error);
  }
};

const lock = async (): Promise<void> => {
  // Invalidate signing immediately. Migration sees the new epoch and the
  // empty vault and stops before it caches another decrypted value. Waiting
  // on that work, or on the identity lock, would leave the password available
  // after the caller had already reported that the wallet was locked.
  EncryptedLocalStorageUtils.clearCache();
  await VaultUtils.removeMasterPassword();
};

const MkModule = {
  saveMk,
  getMk,
  lock,
  login,
  registerAfterUnlockMigration,
};
export default MkModule;
