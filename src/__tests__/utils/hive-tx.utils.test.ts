import { KeychainApi } from '@api/keychain';
import RPCModule from '@background/hive/modules/rpc.module';
import Hive, { Settings } from '@engrave/ledger-app-hive';
import { HiveTxUtils } from 'src/popup/hive/utils/hive-tx.utils';
import { KeysUtils } from '@popup/hive/utils/keys.utils';
import AccountUtils from '@popup/hive/utils/account.utils';
import RpcUtils from '@popup/hive/utils/rpc.utils';
import TransferUtils from '@hiveapp/utils/transfer.utils';
import {
  AccountCreateOperation,
  Operation,
  SignedTransaction,
} from '@hiveio/dhive';
import { DefaultRpcs } from '@reference-data/default-rpc.list';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import {
  Transaction as HiveTransaction,
  config as HiveTxConfig,
} from 'hive-tx';
import accounts from 'src/__tests__/utils-for-testing/data/accounts';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import userData from 'src/__tests__/utils-for-testing/data/user-data';
import { KeychainError } from 'src/keychain-error';
import { AsyncUtils } from 'src/utils/async.utils';
import { LedgerUtils } from 'src/utils/ledger.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

describe('hive-tx.utils.ts tests:\n', () => {
  const constants = {
    operations: [
      {
        0: 'account_create',
        1: {
          fee: '1 HIVE',
          creator: mk.user.one,
          new_account_name: 'new_account',
          owner: accounts.extended.owner,
          active: accounts.extended.active,
          posting: accounts.extended.posting,
          memo_key: accounts.extended.memo_key,
          json_metadata: {},
        } as unknown as AccountCreateOperation,
      },
    ] as Operation[],
    tx: {
      expiration: '10/10/2023',
      extensions: [],
      operations: [
        TransferUtils.getRecurrentTransferOperation(
          'sender',
          'receiver',
          '1.000 HBD',
          '',
          24,
          2,
        ),
      ],
      ref_block_num: 1125554,
      ref_block_prefix: 1111222,
    },
    broadcastResponse: {
      success: {
        id: 999,
        jsonrpc: 'condenser_api',
        result: {
          tx_id: '9999',
          status: 'confirmed',
        },
      },
      error: {
        error: 'Error',
      },
    },
  };

  /**
   * createSignAndBroadcastTransaction loads accounts from chain/local storage before signing.
   * Stub RPC/account calls so tests stay offline and do not leave unhandled rejections.
   */
  beforeEach(() => {
    jest.spyOn(HiveTxUtils, 'getData').mockImplementation(async (method: string) => {
      if (method === 'condenser_api.get_accounts') {
        return [accounts.extended];
      }
      return undefined;
    });
    jest
      .spyOn(AccountUtils, 'getExtendedAccount')
      .mockResolvedValue(accounts.extended as any);
    jest.spyOn(AccountUtils, 'getAccountsFromLocalStorage').mockResolvedValue([]);
    jest.spyOn(VaultUtils, 'getValueFromVault').mockResolvedValue('mk');
    jest
      .spyOn(AccountUtils, 'getAccountFromLocalStorage')
      .mockResolvedValue(accounts.local.oneAllkeys as any);
    jest.spyOn(KeysUtils, 'isUsingMultisig').mockReturnValue(false);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });
  describe('createTransaction', () => {
    it('returns transaction from hive-tx create', async () => {
      const created = { ...constants.tx, id: 'created' };
      jest.spyOn(HiveTransaction.prototype, 'create').mockResolvedValue(created as any);

      const tx = await HiveTxUtils.createTransaction(constants.operations);

      expect(tx).toEqual(created);
    });
  });

  describe('setRpc cases:\n', () => {
    it('Must set Rpc from KeychainApi', async () => {
      jest
        .spyOn(KeychainApi, 'get')
        .mockResolvedValue({ rpc: DefaultRpcs[1].uri });
      await HiveTxUtils.setRpc({ uri: 'DEFAULT', testnet: false });
      expect(HiveTxConfig.node).toEqual(DefaultRpcs[1].uri);
    });

    it('Must set Rpc', async () => {
      await HiveTxUtils.setRpc({ ...DefaultRpcs[2], chainId: 'chain_Id' });
      expect(HiveTxConfig.node).toEqual(DefaultRpcs[2].uri);
    });
  });

  describe('createSignAndBroadcastTransaction cases: \n', () => {
    describe('not using ledger & no signHash:\n', () => {
      it('Must catch error, call logger and throw Error if not valid key', async () => {
        const sLoggerError = jest.spyOn(Logger, 'error');
        jest
          .spyOn(HiveTransaction.prototype, 'create')
          .mockResolvedValue(constants.tx);
        try {
          await HiveTxUtils.createSignAndBroadcastTransaction(
            constants.operations,
            userData.one.encryptKeys.posting,
          );
        } catch (error) {
          expect(sLoggerError).toHaveBeenCalledWith(new Error('invalid private key'));
          expect(error).toEqual(
            new Error('html_popup_error_while_signing_transaction'),
          );
        }
      });
    });

    describe('using ledger:\n', () => {
      it('Must catch and throw error if is not Displayable On Device', async () => {
        jest
          .spyOn(HiveTransaction.prototype, 'create')
          .mockResolvedValue(constants.tx);
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: false } as Settings);
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(false);
        try {
          await HiveTxUtils.createSignAndBroadcastTransaction(
            constants.operations,
            '#ajjsk1121312312',
          );
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('error_ledger_no_hash_sign_policy'),
          );
        }
      });

      it('Must throw error', async () => {
        jest
          .spyOn(HiveTransaction.prototype, 'create')
          .mockResolvedValue(constants.tx);
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: true } as Settings);
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(true);
        jest
          .spyOn(LedgerUtils, 'signTransaction')
          .mockResolvedValue({} as SignedTransaction);
        const sLoggerError = jest.spyOn(Logger, 'error');
        try {
          await HiveTxUtils.createSignAndBroadcastTransaction(
            constants.operations,
            '#ajjsk1121312312',
          );
        } catch (error) {
          expect(error).toEqual(
            new TypeError("Cannot read properties of undefined (reading '0')"), //new KeychainError('popup_html_ledger_unknown_error'),
          );
          expect(sLoggerError).toHaveBeenCalledWith(
            new TypeError("Cannot read properties of undefined (reading '0')"),
          );
        }
      });

      it('Must throw error and call logger if getSettings fails', async () => {
        jest
          .spyOn(HiveTransaction.prototype, 'create')
          .mockResolvedValue(constants.tx);
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockRejectedValue(new Error('error getting settings'));

        try {
          await HiveTxUtils.createSignAndBroadcastTransaction(
            constants.operations,
            '#ajjsk1121312312',
          );
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('popup_html_ledger_unknown_error'),
          );
        }
      });

      it('Must throw error if broadcast fails', async () => {
        jest
          .spyOn(HiveTransaction.prototype, 'create')
          .mockResolvedValue(constants.tx);
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: true } as Settings);
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(false);
        jest
          .spyOn(HiveTransaction.prototype, 'addSignature')
          .mockReturnValue({ ...constants.tx, signatures: ['signature'] });
        jest
          .spyOn(Hive, 'getTransactionDigest')
          .mockReturnValue('string_digest');
        jest.spyOn(LedgerUtils, 'signHash').mockResolvedValue('signed_string');
        jest
          .spyOn(HiveTransaction.prototype, 'broadcast')
          .mockRejectedValue(new Error('error broadcasting'));

        try {
          await HiveTxUtils.createSignAndBroadcastTransaction(
            constants.operations,
            '#ajjsk1121312312',
          );
        } catch (error) {
          expect(error).toEqual(
            new Error('html_popup_error_while_broadcasting'),
          );
        }
      });
    });
  });

  describe('RPC failover around a Hive broadcast', () => {
    const operations = [
      TransferUtils.getTransferOperation('sender', 'receiver', '1.000 HBD', ''),
    ];
    const key = userData.one.nonEncryptKeys.active;
    const current = { uri: 'https://current.rpc', testnet: false };
    const next = { uri: 'https://next.rpc', testnet: false };
    const originalFetch = global.fetch;
    const rpcResponse = (result: object) => ({
      ok: true,
      json: async () => ({ id: 1, result }),
    });
    const properties = rpcResponse({
      head_block_number: 1,
      head_block_id: 'ab'.repeat(20),
    });
    const timeout = new Error('hive_tx_network_error');
    let originalNode: string;
    let fetchRpc: jest.Mock;

    beforeEach(() => {
      originalNode = HiveTxConfig.node;
      HiveTxConfig.node = current.uri;
      jest.mocked(HiveTxUtils.getData).mockRestore();
      jest.spyOn(AsyncUtils, 'sleep').mockResolvedValue(undefined);
      jest.spyOn(RpcUtils, 'getFullList').mockReturnValue([current, next]);
      jest.spyOn(RPCModule, 'setActiveRpc').mockResolvedValue(undefined);
      jest
        .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
        .mockImplementation(async (key) =>
          key === LocalStorageKeyEnum.SWITCH_RPC_AUTO ? true : current,
        );
      fetchRpc = jest.fn();
      global.fetch = fetchRpc;
    });

    afterEach(() => {
      HiveTxConfig.node = originalNode;
      global.fetch = originalFetch;
    });

    const requests = () =>
      fetchRpc.mock.calls.map(([, init]) => JSON.parse(init.body));

    it('retries preparation on another RPC and signs and broadcasts once', async () => {
      fetchRpc
        .mockRejectedValueOnce(timeout)
        .mockResolvedValueOnce(properties)
        .mockResolvedValueOnce(rpcResponse({}));
      const sign = jest.spyOn(HiveTransaction.prototype, 'sign');

      await expect(
        HiveTxUtils.sendOperation(operations, key),
      ).resolves.toMatchObject({
        tx_id: expect.stringMatching(/^[0-9a-f]{40}$/),
      });
      expect(sign).toHaveBeenCalledTimes(1);
      expect(requests().map(({ method }) => method)).toEqual([
        'condenser_api.get_dynamic_global_properties',
        'condenser_api.get_dynamic_global_properties',
        'condenser_api.broadcast_transaction',
      ]);
      expect(fetchRpc.mock.calls[2][0]).toBe(next.uri);
    });

    it('preserves an explicit chain rejection without a retry or a status lookup', async () => {
      fetchRpc.mockResolvedValueOnce(properties).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          error: { data: { name: 'not_enough_rc_exception', stack: [] } },
        }),
      });
      await expect(HiveTxUtils.sendOperation(operations, key)).rejects.toThrow(
        'not_enough_rc',
      );
      expect(fetchRpc).toHaveBeenCalledTimes(2);
    });

    it('looks up the original id after a lost response without creating a second payment', async () => {
      fetchRpc
        .mockResolvedValueOnce(properties)
        .mockRejectedValueOnce(timeout)
        .mockImplementation(async (_, init) => {
          if (
            JSON.parse(init.body).method ===
            'condenser_api.get_dynamic_global_properties'
          ) {
            return rpcResponse({
              head_block_number: 2,
              head_block_id: 'cd'.repeat(20),
            });
          }
          return rpcResponse({ status: 'unknown' });
        });
      const sign = jest.spyOn(HiveTransaction.prototype, 'sign');

      const result = await HiveTxUtils.sendOperation(
        operations,
        key,
        true,
      ).catch((error: unknown) => error);
      const [create, broadcast, ...lookups] = requests();
      expect(create.method).toBe('condenser_api.get_dynamic_global_properties');
      expect(broadcast.method).toBe('condenser_api.broadcast_transaction');
      expect(
        requests().filter(
          ({ method }) => method === 'condenser_api.broadcast_transaction',
        ),
      ).toHaveLength(1);
      expect(sign).toHaveBeenCalledTimes(1);
      const { txId } = new HiveTransaction(broadcast.params[0]).digest();
      expect(lookups.length).toBeGreaterThan(0);
      for (const lookup of lookups) {
        expect(lookup).toMatchObject({
          method: 'transaction_status_api.find_transaction',
          params: { transaction_id: txId },
        });
      }
      expect(result).toMatchObject({
        message: 'hive_tx_status_unknown',
        trace: { status: 'unknown', tx_id: txId },
      });
    });

    it('recovers a confirmed payment by id when the first node stops responding', async () => {
      fetchRpc
        .mockResolvedValueOnce(properties)
        .mockRejectedValueOnce(timeout)
        .mockRejectedValueOnce(timeout)
        .mockResolvedValue(rpcResponse({ status: 'within_reversible_block' }));

      const result = await HiveTxUtils.sendOperation(operations, key, true);
      const { txId } = new HiveTransaction(requests()[1].params[0]).digest();
      expect(result).toEqual({ id: txId, tx_id: txId, confirmed: true });
      expect(requests().map(({ method }) => method)).toEqual([
        'condenser_api.get_dynamic_global_properties',
        'condenser_api.broadcast_transaction',
        'transaction_status_api.find_transaction',
        'transaction_status_api.find_transaction',
      ]);
      expect(fetchRpc.mock.calls[3][0]).toBe(next.uri);
    });

    it.each(['broadcast', 'confirmation'])(
      'never resubmits an externally signed transaction after a %s timeout',
      async (stage) => {
        const tx = {
          ...constants.tx,
          operations,
          expiration: '2030-01-01T00:00:00',
        };
        const { txId } = new HiveTransaction(tx).digest();
        if (stage === 'confirmation') {
          fetchRpc.mockResolvedValueOnce(rpcResponse({}));
        }
        fetchRpc.mockRejectedValue(timeout);
        await expect(
          HiveTxUtils.broadcastAndConfirmTransactionWithSignature(
            tx,
            'ab'.repeat(65),
            true,
          ),
        ).rejects.toMatchObject({
          message: 'hive_tx_status_unknown',
          trace: { status: 'unknown', tx_id: txId },
        });
        expect(
          requests().filter(
            ({ method }) => method === 'condenser_api.broadcast_transaction',
          ),
        ).toHaveLength(1);
      },
    );
  });

  describe('signTransaction cases:\n', () => {
    describe('isUsingLedger cases:\n', () => {
      it('Must throw error if no hashSignPolicy prop', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockRejectedValue(new Error('ledger not detected'));
        try {
          await HiveTxUtils.signTransaction(constants.tx, '#1qw23eer4e');
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('popup_html_ledger_unknown_error'),
          );
        }
      });

      it('Must throw error if signHash', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: false });

        try {
          await HiveTxUtils.signTransaction(constants.tx, '#1qw23eer4e');
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('error_ledger_no_hash_sign_policy'),
          );
        }
      });

      it('Must throw error if is not Displayable On Device & hashSignPolicy is false', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: false });
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(false);
        try {
          await HiveTxUtils.signTransaction(constants.tx, '#1qw23eer4e');
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('error_ledger_no_hash_sign_policy'),
          );
        }
      });

      it('Must return signature using LedgerUtils.signTransaction', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: true });
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(true);
        jest.spyOn(LedgerUtils, 'signTransaction').mockResolvedValue({
          ...constants.tx,
          signatures: ['signed_here'],
        });
        expect(
          await HiveTxUtils.signTransaction(constants.tx, '#qqqw11'),
        ).toEqual({
          ...constants.tx,
          signatures: ['signed_here'],
        });
      });

      it('Must throw error if LedgerUtils.signTransaction fails', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: false });
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(true);

        try {
          await HiveTxUtils.signTransaction(constants.tx, '#qqqw11');
        } catch (error) {
          expect(error).toEqual(new KeychainError('html_ledger_not_supported'));
        }
      });

      it('Must throw error and call logger if signHash fails', async () => {
        jest
          .spyOn(LedgerUtils, 'getSettings')
          .mockResolvedValue({ hashSignPolicy: true });
        jest.spyOn(Hive, 'isDisplayableOnDevice').mockReturnValue(false);
        jest
          .spyOn(Hive, 'getTransactionDigest')
          .mockReturnValue('string_digest');
        jest
          .spyOn(LedgerUtils, 'signHash')
          .mockRejectedValue(new Error('signHash error'));
        const sLoggerError = jest.spyOn(Logger, 'error');
        try {
          await HiveTxUtils.signTransaction(constants.tx, '#qqqw11');
        } catch (error) {
          expect(error).toEqual(new Error('signHash error'));
          expect(sLoggerError).toHaveBeenCalledWith(new Error('signHash error'));
        }
      });
    });

    describe('not using Ledger cases:\n', () => {
      it('Must return transaction signed', async () => {
        jest
          .spyOn(HiveTransaction.prototype, 'sign')
          .mockReturnValue({ ...constants.tx, signatures: ['signed'] });
        expect(
          await HiveTxUtils.signTransaction(
            constants.tx,
            userData.one.nonEncryptKeys.active,
          ),
        ).toEqual({ ...constants.tx, signatures: ['signed'] });
      });

      it('Must throw error and call logger if not valid key', async () => {
        const sLoggerError = jest.spyOn(Logger, 'error');
        try {
          await HiveTxUtils.signTransaction(
            constants.tx,
            userData.one.encryptKeys.active,
          );
        } catch (error) {
          expect(error).toEqual(
            new KeychainError('html_popup_error_while_signing_transaction'),
          );
          expect(sLoggerError).toHaveBeenCalledWith(new Error('invalid private key'));
        }
      });
    });
  });

  describe('broadcastAndConfirmTransactionWithSignature cases:\n', () => {
    it('adds multiple signatures when signature is a string array', async () => {
      const addSig = jest
        .spyOn(HiveTransaction.prototype, 'addSignature')
        .mockReturnValue({ ...constants.tx, signatures: ['a', 'b'] } as any);
      jest.spyOn(HiveTransaction.prototype, 'broadcast').mockResolvedValue({
        result: { tx_id: 'multi-sig-tx' },
      } as any);

      const result = await HiveTxUtils.broadcastAndConfirmTransactionWithSignature(
        constants.tx,
        ['sig-one', 'sig-two'],
        false,
      );

      expect(addSig).toHaveBeenCalledTimes(2);
      expect(addSig).toHaveBeenNthCalledWith(1, 'sig-one');
      expect(addSig).toHaveBeenNthCalledWith(2, 'sig-two');
      expect(result).toMatchObject({
        tx_id: 'multi-sig-tx',
        id: 'multi-sig-tx',
        confirmed: false,
      });
    });

    it('Must throw error and call logger if error on Hive Tx', async () => {
      jest
        .spyOn(HiveTransaction.prototype, 'addSignature')
        .mockReturnValue({ ...constants.tx, signatures: ['signature'] });
      jest
        .spyOn(HiveTransaction.prototype, 'broadcast')
        .mockRejectedValue(constants.broadcastResponse.error);
      const sLoggerError = jest.spyOn(Logger, 'error');
      try {
        await HiveTxUtils.broadcastAndConfirmTransactionWithSignature(
          constants.tx,
          'signature',
        );
      } catch (error) {
        expect(error).toEqual(new Error('html_popup_error_while_broadcasting'));
        expect(sLoggerError).toHaveBeenCalledWith(constants.broadcastResponse.error);
      }
    });

    it('Must throw error and call logger if error on broadcast', async () => {
      jest
        .spyOn(HiveTransaction.prototype, 'addSignature')
        .mockReturnValue({ ...constants.tx, signatures: ['signature'] });
      jest
        .spyOn(HiveTransaction.prototype, 'broadcast')
        .mockRejectedValue(new Error('error on broadcast'));
      const sLoggerError = jest.spyOn(Logger, 'error');
      try {
        await HiveTxUtils.broadcastAndConfirmTransactionWithSignature(
          constants.tx,
          'signature',
        );
      } catch (error) {
        expect(error).toEqual(new Error('html_popup_error_while_broadcasting'));
        expect(sLoggerError).toHaveBeenCalledWith(new Error('error on broadcast'));
      }
    });
  });
});
