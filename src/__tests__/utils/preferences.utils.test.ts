import {
  KeychainKeyTypes,
  KeychainRequest,
  KeychainRequestTypes,
  RequestSignBuffer,
} from '@interfaces/keychain.interface';
import { NoConfirm } from '@interfaces/no-confirm.interface';
import { Rpc } from '@interfaces/rpc.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import userData from 'src/__tests__/utils-for-testing/data/user-data';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import {
  addToWhitelist,
  isWhitelisted,
  removeFromWhitelist,
} from 'src/utils/preferences.utils';
import { SignBufferMessageUtils } from 'src/utils/sign-buffer-message.utils';

describe('preferences.utils tests:\n', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });
  describe('addToWhitelist tests:\n', () => {
    const username = userData.one.username;
    const domain = 'domain';
    const type = 'type';
    let mockGetValueFromLocalStorage: jest.Mock;
    let mockSaveValueInLocalStorage: jest.Mock;
    afterEach(() => {
      mockGetValueFromLocalStorage.mockReset();
      mockGetValueFromLocalStorage.mockRestore();
    });
    test('Checking on an account without a stored value, must set [username][domain][type] to true and return undefined', async () => {
      mockGetValueFromLocalStorage =
        LocalStorageUtils.getValueFromLocalStorage = jest
          .fn()
          .mockResolvedValueOnce({});
      mockSaveValueInLocalStorage = LocalStorageUtils.saveValueInLocalStorage =
        jest.fn();
      const result = await addToWhitelist(username, domain, type);
      expect(result).toBe(undefined);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledWith(
        LocalStorageKeyEnum.NO_CONFIRM,
      );
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledWith('no_confirm', {
        'keychain.tests': { domain: { type: true } },
      });
    });
    test('Checking on an account with a stored value(different username key), must set a new [username][domain][type] to true and return undefined', async () => {
      mockGetValueFromLocalStorage =
        LocalStorageUtils.getValueFromLocalStorage = jest
          .fn()
          .mockResolvedValueOnce({ quentin: { domain: {} } });
      mockSaveValueInLocalStorage = LocalStorageUtils.saveValueInLocalStorage =
        jest.fn();
      const result = await addToWhitelist(username, domain, type);
      expect(result).toBe(undefined);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledWith(
        LocalStorageKeyEnum.NO_CONFIRM,
      );
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledWith('no_confirm', {
        'keychain.tests': {
          domain: {
            type: true,
          },
        },
        quentin: {
          domain: {},
        },
      });
    });
    test('Checking on an account with a stored value(different domain key), must set a new [username][domain][type] to true and return undefined', async () => {
      mockGetValueFromLocalStorage =
        LocalStorageUtils.getValueFromLocalStorage = jest
          .fn()
          .mockResolvedValueOnce({ 'keychain.tests': { domain2: {} } });
      mockSaveValueInLocalStorage = LocalStorageUtils.saveValueInLocalStorage =
        jest.fn();
      const result = await addToWhitelist(username, domain, type);
      expect(result).toBe(undefined);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockGetValueFromLocalStorage).toHaveBeenCalledWith(
        LocalStorageKeyEnum.NO_CONFIRM,
      );
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledTimes(1);
      expect(mockSaveValueInLocalStorage).toHaveBeenCalledWith('no_confirm', {
        'keychain.tests': {
          domain: {
            type: true,
          },
          domain2: {},
        },
      });
    });
  });

  describe('isWhitelisted tests:\n', () => {
    test('Passing empty values must return false', () => {
      const arr = {} as NoConfirm;
      const data = {} as KeychainRequest;
      const domain = '';
      const current_rpc = {} as Rpc;
      const result = isWhitelisted(arr, data, domain, current_rpc);
      expect(result).toBe(false);
    });
    test('Passing valid values and no testnet property, must return value within the arr(true)', () => {
      const data = {
        type: KeychainRequestTypes.decode,
        username: userData.one.username,
        method: KeychainKeyTypes.posting,
      } as KeychainRequest;
      const domain = 'domain';
      const current_rpc = {} as Rpc;
      const arr = {
        'keychain.tests': { domain: { decode: true } },
      } as NoConfirm;
      const result = isWhitelisted(arr, data, domain, current_rpc);
      expect(result).toBe(true);
    });
    test('Passing valid values and no testnet property, must return value within the arr(false)', () => {
      const data = {
        type: KeychainRequestTypes.decode,
        username: userData.one.username,
        method: KeychainKeyTypes.posting,
      } as KeychainRequest;
      const domain = 'domain';
      const current_rpc = {} as Rpc;
      const arr = {
        'keychain.tests': { domain: { decode: false } },
      } as NoConfirm;
      const result = isWhitelisted(arr, data, domain, current_rpc);
      expect(result).toBe(false);
    });
    test('Passing bad written data in arr, must cause an error and return false', () => {
      const data = {
        type: KeychainRequestTypes.decode,
        username: userData.one.username,
        method: KeychainKeyTypes.posting,
      } as KeychainRequest;
      const domain = 'domain';
      const current_rpc = {} as Rpc;
      const arr = {
        'keychain.badTYPED': { domain: { decode: false } },
      } as NoConfirm;
      const result = isWhitelisted(arr, data, domain, current_rpc);
      expect(result).toBe(false);
    });
    test('keeps posting signBuffer whitelisted for a login message', () => {
      const data = {
        type: KeychainRequestTypes.signBuffer,
        username: userData.one.username,
        method: KeychainKeyTypes.posting,
        message: 'login-challenge',
      } as RequestSignBuffer;
      const domain = 'domain';
      const current_rpc = { uri: 'https://api.hive.blog', testnet: false } as Rpc;
      const arr = {
        'keychain.tests': { domain: { signBuffer: true } },
      } as NoConfirm;
      expect(isWhitelisted(arr, data, domain, current_rpc)).toBe(true);
    });
    test('ignores posting signBuffer whitelist when the message is a Hive transaction', () => {
      const operations = require('@hiveio/hive-js/lib/auth/serializer/src/operations');
      const transaction = {
        ref_block_num: 1,
        ref_block_prefix: 2,
        expiration: '2026-12-21T12:00:00',
        operations: [
          [
            'vote',
            {
              voter: 'alice',
              author: 'bob',
              permlink: 'post',
              weight: 10000,
            },
          ],
        ],
        extensions: [],
      };
      const data = {
        type: KeychainRequestTypes.signBuffer,
        username: userData.one.username,
        method: KeychainKeyTypes.posting,
        message: JSON.stringify(
          Buffer.concat([
            Buffer.from(SignBufferMessageUtils.HIVE_MAINNET_CHAIN_ID, 'hex'),
            operations.transaction.toBuffer(transaction),
          ]),
        ),
      } as RequestSignBuffer;
      const domain = 'domain';
      const current_rpc = { uri: 'https://api.hive.blog', testnet: false } as Rpc;
      const arr = {
        'keychain.tests': { domain: { signBuffer: true } },
      } as NoConfirm;
      expect(isWhitelisted(arr, data, domain, current_rpc)).toBe(false);
    });
  });

  describe('removeFromWhitelist tests:\n', () => {
    test('Passing valid data must delete key within arr, save data into localStorage and return the new object', () => {
      const spySaveValue = jest.spyOn(
        LocalStorageUtils,
        'saveValueInLocalStorage',
      );
      const domain = 'domain';
      const arr = {
        'keychain.tests': { domain: { decode: false } },
      } as NoConfirm;
      const result = removeFromWhitelist(
        arr,
        userData.one.username,
        domain,
        'decode',
      );
      expect(result).toEqual({ 'keychain.tests': {} });
      expect(spySaveValue).toHaveBeenCalledTimes(1);
      expect(spySaveValue).toHaveBeenCalledWith('no_confirm', {
        'keychain.tests': {},
      });
    });
    test('Passing invalid data will return same object arr and will save that value into localStorage', () => {
      const spySaveValue = jest.spyOn(
        LocalStorageUtils,
        'saveValueInLocalStorage',
      );
      const domain = 'domain';
      const arr = {
        'keychain.tests': { domain: { decode_bad_key: false } },
      } as NoConfirm;
      const result = removeFromWhitelist(
        arr,
        userData.one.username,
        domain,
        'decode',
      );
      expect(result).toEqual(arr);
      expect(spySaveValue).toHaveBeenCalledTimes(1);
      expect(spySaveValue).toHaveBeenCalledWith('no_confirm', arr);
    });
  });
});
