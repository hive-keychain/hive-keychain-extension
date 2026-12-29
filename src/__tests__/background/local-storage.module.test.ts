import LocalStorageModule from '@background/local-storage.module';
import MkModule from '@background/mk.module';
import BgdAccountsUtils from '@background/utils/accounts.utils';
import { Rpc } from '@interfaces/rpc.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import mocksImplementation from 'src/__tests__/utils-for-testing/implementations/implementations';
import { CustomDataFromLocalStorage } from 'src/__tests__/utils-for-testing/interfaces/mocks.interface';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';

describe('local-storage.module tests:\n', () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  it('Must execute switch cases', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk.user.one);
    jest
      .spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage')
      .mockResolvedValue([]);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockImplementation((...args: any[]) =>
        mocksImplementation.getValuefromLS(args[0], {
          customStorageVersion: 2,
          customCurrentRpc: {
            uri: 'https://hived.privex.io/',
          } as Rpc,
        } as CustomDataFromLocalStorage),
      );
    const sSaveValueInLocalStorage = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);
    jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    await LocalStorageModule.checkAndUpdateLocalStorage();
    expect(sSaveValueInLocalStorage).toHaveBeenNthCalledWith(
      1,
      LocalStorageKeyEnum.CURRENT_RPC,
      {
        testnet: false,
        uri: 'https://api.hive.blog',
      },
    );
    expect(sSaveValueInLocalStorage).toHaveBeenNthCalledWith(
      2,
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      3,
    );
    expect(sSaveValueInLocalStorage).toHaveBeenNthCalledWith(
      3,
      LocalStorageKeyEnum.FAVORITE_USERS,
      {
        'keychain.tests': [
          { label: 'one1', subLabel: '' },
          { label: 'two2', subLabel: '' },
          { label: 'three3', subLabel: '' },
        ],
      },
    );
    expect(sSaveValueInLocalStorage).toHaveBeenNthCalledWith(
      4,
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      4,
    );
  });

  it('stops the favorite migration and later steps when the wallet is locked', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(undefined as any);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    const productionFavorites = {
      alice: [{ value: 'stoodkev', subLabel: 'Kikou' }],
    };
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockImplementation((key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.LOCAL_STORAGE_VERSION) {
          return 5;
        }
        if (key === LocalStorageKeyEnum.FAVORITE_USERS) {
          return productionFavorites;
        }
        return undefined;
      });
    const saveSpy = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(saveSpy).not.toHaveBeenCalled();
    expect(migrateSpy).not.toHaveBeenCalled();
  });

  it('migrates production favorites and continues once the wallet is unlocked', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk.user.one);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockImplementation((key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.LOCAL_STORAGE_VERSION) {
          return 5;
        }
        if (key === LocalStorageKeyEnum.FAVORITE_USERS) {
          return { alice: [{ value: 'stoodkev', subLabel: 'Kikou' }] };
        }
        return undefined;
      });
    const saveSpy = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(saveSpy).toHaveBeenCalledWith(LocalStorageKeyEnum.FAVORITE_USERS, {
      alice: [{ label: 'stoodkev', value: 'stoodkev', subLabel: 'Kikou' }],
    });
    expect(saveSpy).toHaveBeenCalledWith(
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      6,
    );
    expect(migrateSpy).toHaveBeenCalledWith(mk.user.one);
    expect(saveSpy).toHaveBeenCalledWith(
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      7,
    );
  });

  it('does not bump to version 7 when mk is missing', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(undefined as any);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(6);
    const saveSpy = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(migrateSpy).not.toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalledWith(
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      7,
    );
  });

  it('migrates identity settings and writes version 7 when mk is present', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk.user.one);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(6);
    const saveSpy = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(migrateSpy).toHaveBeenCalledWith(mk.user.one);
    expect(saveSpy).toHaveBeenCalledWith(
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      7,
    );
  });

  it('moves Prefer Keychain to Ask before unlock and retries if writing settings fails', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(undefined as any);
    const values = new Map<LocalStorageKeyEnum, unknown>([
      [LocalStorageKeyEnum.LOCAL_STORAGE_VERSION, 7],
      [LocalStorageKeyEnum.EVM_SETTINGS, {
        smartContracts: { displayPossibleSpam: true },
        providerCompatibility: { preferOnLegacyDapps: true },
      }],
    ]);
    LocalStorageUtils.getValueFromLocalStorage = jest.fn(async (key: LocalStorageKeyEnum) => values.get(key));
    const save = jest.spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockRejectedValueOnce(new Error('write failed'))
      .mockImplementation(async (key, value) => { values.set(key as LocalStorageKeyEnum, value); });

    await expect(LocalStorageModule.checkAndUpdateLocalStorage()).rejects.toThrow('write failed');
    expect(values.get(LocalStorageKeyEnum.LOCAL_STORAGE_VERSION)).toBe(7);

    await LocalStorageModule.checkAndUpdateLocalStorage();
    expect(values.get(LocalStorageKeyEnum.LOCAL_STORAGE_VERSION)).toBe(8);
    expect(values.get(LocalStorageKeyEnum.EVM_SETTINGS)).toEqual({
      smartContracts: { displayPossibleSpam: true, displayNonVerifiedContracts: false },
      providerCompatibility: { legacyWalletMode: 'ask' },
    });
    expect(save).toHaveBeenLastCalledWith(LocalStorageKeyEnum.LOCAL_STORAGE_VERSION, 8);
  });

  it('re-migrates leftover plaintext identity settings when already at version 8', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk.user.one);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(8);
    const saveSpy = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(migrateSpy).toHaveBeenCalledWith(mk.user.one);
    expect(saveSpy).not.toHaveBeenCalledWith(
      LocalStorageKeyEnum.LOCAL_STORAGE_VERSION,
      expect.anything(),
    );
  });

  it('migrates a legacy object permission through the later versions', async () => {
    const values = new Map<string, unknown>([
      [
        LocalStorageKeyEnum.NO_CONFIRM,
        { alice: { '127.0.0.1': { signBuffer: true } } },
      ],
    ]);
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(mk.user.one);
    jest
      .spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage')
      .mockResolvedValue([]);
    jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockImplementation(async (key: LocalStorageKeyEnum) => values.get(key));
    jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockImplementation(async (key: string, value: unknown) => {
        values.set(key, value);
      });
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(migrateSpy).toHaveBeenCalledWith(mk.user.one);
    expect(values.get(LocalStorageKeyEnum.LOCAL_STORAGE_VERSION)).toBe(8);
    expect(values.get(LocalStorageKeyEnum.NO_CONFIRM)).toEqual({
      alice: { '127.0.0.1': { signBuffer: true } },
    });
  });

  it('does not migrate identity settings when already at version 8 and mk is missing', async () => {
    jest.spyOn(MkModule, 'getMk').mockResolvedValue(undefined as any);
    const migrateSpy = jest
      .spyOn(EncryptedLocalStorageUtils, 'migrateIdentitySettings')
      .mockResolvedValue(undefined);
    LocalStorageUtils.getValueFromLocalStorage = jest
      .fn()
      .mockResolvedValue(8);

    await LocalStorageModule.checkAndUpdateLocalStorage();

    expect(migrateSpy).not.toHaveBeenCalled();
  });
});
