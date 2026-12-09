import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  DEFAULT_EVM_SETTINGS,
  EvmSettingsUtils,
  normalizeEvmSettings,
} from '@popup/evm/utils/evm-settings.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import LocalStorageUtils from 'src/utils/localStorage.utils';

describe('EVM legacy wallet settings', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    [true, 'ask'],
    [null, 'ask'],
    [undefined, 'ask'],
    [false, 'browser-default'],
  ])('maps legacy setting %p to %s', (legacy, expected) => {
    expect(
      normalizeEvmSettings({
        providerCompatibility: { preferOnLegacyDapps: legacy },
      }).providerCompatibility,
    ).toEqual({ legacyWalletMode: expected });
  });

  it('keeps new explicit preference during normalization and preserves smart contract settings', async () => {
    const settings = {
      smartContracts: {
        displayPossibleSpam: true,
        displayNonVerifiedContracts: false,
      },
      providerCompatibility: { legacyWalletMode: 'prefer-keychain' },
    };
    jest
      .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockResolvedValue(settings);
    const save = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue(undefined);
    await EvmSettingsUtils.migrateLegacyWalletSettings();
    expect(save).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_SETTINGS,
      settings,
    );
  });

  it('defaults to Ask on a fresh install', async () => {
    jest
      .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockResolvedValue(undefined);
    await expect(EvmSettingsUtils.getSettings()).resolves.toEqual(
      DEFAULT_EVM_SETTINGS,
    );
  });
});
