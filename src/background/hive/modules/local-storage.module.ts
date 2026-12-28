import MkModule from '@background/hive/modules/mk.module';
import BgdAccountsUtils from '@background/hive/utils/accounts.utils';
import { AutoCompleteValue } from '@interfaces/autocomplete.interface';
import { FavoriteUserItems } from '@interfaces/favorite-user.interface';
import { Rpc } from '@interfaces/rpc.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import RpcUtils from 'src/popup/hive/utils/rpc.utils';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';

export const CURRENT_LOCAL_STORAGE_VERSION = 8;

const parseLegacySetting = (value: unknown) => {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    Logger.error('Unable to parse a legacy storage setting', error);
    return undefined;
  }
};

const checkAndUpdateLocalStorage = async (legacyPass = false) => {
  const localStorageVersion = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
  );

  if (!localStorageVersion) {
    if (legacyPass) {
      Logger.error(
        'Unable to finish identity migration after unlock',
        new Error('Legacy storage version was not saved'),
      );
      return;
    }
    try {
      const autolock = await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.AUTOLOCK,
      );
      const parsedAutolock = parseLegacySetting(autolock);
      if (autolock && parsedAutolock !== undefined) {
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.AUTOLOCK,
          parsedAutolock,
        );
      }
      const rpcList = await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.RPC_LIST,
      );
      const parsedRpcList = parseLegacySetting(rpcList);
      if (rpcList && parsedRpcList !== undefined) {
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.RPC_LIST,
          parsedRpcList,
        );
      }

      let activeRpc = await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.CURRENT_RPC,
      );
      if (typeof activeRpc === 'string' && activeRpc !== 'DEFAULT') {
        activeRpc =
          RpcUtils.getFullList().find((rpc) => rpc.uri === activeRpc) ||
          RpcUtils.getFullList()[0];
      }

      if (
        !activeRpc ||
        activeRpc.uri === 'DEFAULT' ||
        activeRpc === 'DEFAULT'
      ) {
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.SWITCH_RPC_AUTO,
          true,
        );
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.CURRENT_RPC,
          RpcUtils.getFullList()[0],
        );
      } else {
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.CURRENT_RPC,
          activeRpc,
        );
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.SWITCH_RPC_AUTO,
          false,
        );
      }

      const noConfirm = await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.NO_CONFIRM,
      );
      const parsedNoConfirm = parseLegacySetting(noConfirm);
      if (noConfirm && parsedNoConfirm !== undefined) {
        LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.NO_CONFIRM,
          parsedNoConfirm,
        );
      }
    } finally {
      await saveNewLocalStorageVersion(2);
      await checkAndUpdateLocalStorage(true);
    }
  } else {
    switch (localStorageVersion) {
      case 2: {
        let activeRpc: Rpc = await LocalStorageUtils.getValueFromLocalStorage(
          LocalStorageKeyEnum.CURRENT_RPC,
        );
        if (
          [
            'https://anyx.io',
            'https://api.pharesim.me/',
            'https://rpc.ausbit.dev',
            'https://hived.privex.io/',
          ].includes(activeRpc.uri)
        ) {
          LocalStorageUtils.saveValueInLocalStorage(
            LocalStorageKeyEnum.CURRENT_RPC,
            { uri: 'https://api.hive.blog', testnet: false } as Rpc,
          );
        }
        await saveNewLocalStorageVersion(3);
      }
      case 3: {
        const actualFavoriteUsers: any =
          await LocalStorageUtils.getValueFromLocalStorage(
            LocalStorageKeyEnum.FAVORITE_USERS,
          );
        //check on format
        let oldFormat = true;
        //validation
        if (actualFavoriteUsers) {
          for (const [key, value] of Object.entries(actualFavoriteUsers)) {
            if (Array.isArray(value)) {
              value.map((favoriteObject) => {
                if (typeof favoriteObject === 'object') {
                  oldFormat = false;
                }
              });
            }
          }
        }
        if (oldFormat) {
          const favoriteUserData: any = {};
          const mk = await MkModule.getMk();
          const localAccounts =
            await BgdAccountsUtils.getAccountsFromLocalStorage(mk);
          if (localAccounts) {
            //initialize object.
            for (const localAccount of localAccounts) {
              favoriteUserData[localAccount.name] = [];
            }
            //fill the object initialized
            if (actualFavoriteUsers) {
              for (const [key, value] of Object.entries(
                actualFavoriteUsers as FavoriteUserItems,
              )) {
                favoriteUserData[key] = value.map((account) => {
                  return {
                    label: account,
                    subLabel: '',
                  } as AutoCompleteValue;
                });
              }
            }
            //save in local storage
            LocalStorageUtils.saveValueInLocalStorage(
              LocalStorageKeyEnum.FAVORITE_USERS,
              favoriteUserData,
            );
          }
          await saveNewLocalStorageVersion(4);
        }
      }
      case 4: {
        const accounts = await LocalStorageUtils.getValueFromLocalStorage(
          LocalStorageKeyEnum.ACCOUNTS,
        );

        if (accounts && accounts.length)
          await LocalStorageUtils.saveValueInLocalStorage(
            LocalStorageKeyEnum.HAS_FINISHED_SIGNUP,
            true,
          );
        await saveNewLocalStorageVersion(5);
      }
      case 5: {
        const mk = await MkModule.getMk();
        if (!mk) {
          return;
        }
        const newFavoriteUsers: any = {};
        const favoriteUsers = await LocalStorageUtils.getValueFromLocalStorage(
          LocalStorageKeyEnum.FAVORITE_USERS,
        );
        if (favoriteUsers) {
          for (const user of Object.keys(favoriteUsers)) {
            newFavoriteUsers[user] = [];
            for (const item of favoriteUsers[user]) {
              newFavoriteUsers[user].push({
                label: item.value,
                value: item.value,
                subLabel: item.subLabel,
              } as AutoCompleteValue);
            }
          }
          await LocalStorageUtils.saveValueInLocalStorage(
            LocalStorageKeyEnum.FAVORITE_USERS,
            newFavoriteUsers,
          );
        }

        await saveNewLocalStorageVersion(6);
      }
      case 6: {
        const mk = await MkModule.getMk();
        if (!mk) {
          return;
        }
        await EncryptedLocalStorageUtils.migrateIdentitySettings(mk);
        await saveNewLocalStorageVersion(7);
      }
      case 7: {
        await EvmSettingsUtils.migrateLegacyWalletSettings();
        await saveNewLocalStorageVersion(8);
      }
      case 8: {
        const mk = await MkModule.getMk();
        if (!mk) {
          return;
        }
        await EncryptedLocalStorageUtils.migrateIdentitySettings(mk);
      }
    }
  }
};

const saveNewLocalStorageVersion = async (version: number) => {
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
    version,
  );
};

const LocalStorageModule = { checkAndUpdateLocalStorage };

MkModule.registerAfterUnlockMigration(checkAndUpdateLocalStorage);

export default LocalStorageModule;
