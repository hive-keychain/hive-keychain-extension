import { MultisigModule } from '@background/hive/modules/multisig.module';
import { BackgroundMessage } from '@background/multichain/background-message.interface';
import Hive from '@engrave/ledger-app-hive';
import type { ExtendedAccount, Operation, Transaction } from '@hiveio/dhive';
import {
  HiveTxBroadcastResult,
  TransactionResult,
} from '@interfaces/hive-tx.interface';
import { Key, TransactionOptions } from '@interfaces/keys.interface';
import { MultisigRequestSignatures } from '@interfaces/multisig.interface';
import { Rpc } from '@interfaces/rpc.interface';
import AccountUtils from '@popup/hive/utils/account.utils';
import HiveUtils from '@popup/hive/utils/hive.utils';
import { MultisigUtils } from '@popup/hive/utils/multisig.utils';
import {
  isRpcNetworkError,
  withRpcFailover,
} from '@popup/hive/utils/rpc-failover.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { KeychainKeyTypes, KeychainKeyTypesLC } from 'hive-keychain-commons';
import {
  Transaction as HiveTransaction,
  config as HiveTxConfig,
  PrivateKey,
  call,
} from 'hive-tx';
import { KeychainApi } from 'src/api/keychain';
import Config from 'src/config';
import { KeychainError } from 'src/keychain-error';
import { ErrorUtils } from 'src/popup/hive/utils/error.utils';
import { KeysUtils } from 'src/popup/hive/utils/keys.utils';
import { AsyncUtils } from 'src/utils/async.utils';
import { CommunicationUtils } from 'src/utils/communication.utils';
import { LedgerUtils } from 'src/utils/ledger.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

const MINUTE = 60;
const HIVE_RPC_TIMEOUT_SECONDS = 3;

const setRpc = async (rpc: Rpc) => {
  HiveTxConfig.node =
    rpc.uri === 'DEFAULT' ? (await KeychainApi.get('hive/rpc')).rpc : rpc.uri;
  if (rpc.chainId) {
    HiveTxConfig.chain_id = rpc.chainId;
  }
};
const sendOperation = async (
  operations: Operation[],
  key: Key,
  confirmation?: boolean,
  options?: TransactionOptions,
): Promise<TransactionResult | null> => {
  const transactionResult = await HiveTxUtils.createSignAndBroadcastTransaction(
    operations,
    key,
    options,
  );
  if (!transactionResult) {
    return null;
  }
  if (transactionResult.isUsingMultisig) {
    return {
      id: transactionResult.tx_id,
      tx_id: transactionResult.tx_id,
      isUsingMultisig: true,
    };
  }
  return getTransactionResult(transactionResult, confirmation);
};

const createHiveTransaction = async (
  operations: Operation[],
  expirationMinutes: number,
) =>
  withRpcFailover(async () => {
    const hiveTransaction = new HiveTransaction();
    const transaction = await hiveTransaction.create(
      operations,
      expirationMinutes * MINUTE,
    );
    return { hiveTransaction, transaction };
  });

const createTransaction = async (operations: Operation[]) => {
  const { transaction } = await createHiveTransaction(
    operations,
    Config.transactions.expirationTimeInMinutes,
  );
  Logger.log(`length of transaction => ${JSON.stringify(transaction).length}`);
  return transaction;
};

const createSignAndBroadcastTransaction = async (
  operations: Operation[],
  key: Key,
  options?: TransactionOptions,
): Promise<HiveTxBroadcastResult | undefined> => {
  if (key == null || key === '') {
    throw new Error('html_popup_error_while_signing_transaction');
  }
  let { hiveTransaction, transaction } = await createHiveTransaction(
    operations,
    Config.transactions.expirationTimeInMinutes,
  );

  const username = MultisigUtils.getUsernameFromTransaction(transaction);
  const transactionAccount = await AccountUtils.getExtendedAccount(
    username!.toString(),
  );

  const localAccount = (
    await AccountUtils.getAccountsFromLocalStorage(
      await VaultUtils.getValueFromVault(VaultKey.__MK),
    )
  ).find(
    (account) => account.keys.posting === key || account.keys.active === key,
  );
  const initiatorAccount = await AccountUtils.getExtendedAccount(
    localAccount?.name!,
  );
  const method = await KeysUtils.isKeyActiveOrPosting(key, initiatorAccount);

  const isUsingMultisig = await KeysUtils.isUsingMultisig(
    key,
    transactionAccount,
    initiatorAccount.name,
    method.toLowerCase() as KeychainKeyTypesLC,
  );
  if (isUsingMultisig) {
    const hardforkVersion = await HiveUtils.getHardforkVersion();
    Logger.log(`hardforkVersion => ${hardforkVersion}`);
    ({ hiveTransaction, transaction } = await createHiveTransaction(
      operations,
      hardforkVersion >= 28
        ? Config.transactions.multisigExpirationTimeInMinutesForHardfork28
        : Config.transactions.multisigExpirationTimeInMinutes,
    ));
    const signedTransaction = await signTransaction(transaction, key);
    if (!signedTransaction) {
      throw new Error('html_popup_error_while_signing_transaction');
    }
    let response: any;
    try {
      if (typeof document === 'undefined') {
        throw new Error('use_background_multisig');
      }
      response = await useMultisig(
        transaction,
        key,
        initiatorAccount,
        transactionAccount,
        method,
        signedTransaction?.signatures[0],
        options,
      );
      return {
        status: response as string,
        tx_id: '',
        isUsingMultisig: true,
      } as HiveTxBroadcastResult;
    } catch (err) {
      response = await useMultisigThroughBackgroundOnly(
        transaction,
        key,
        initiatorAccount,
        transactionAccount,
        method,
        signedTransaction?.signatures[0],
        options,
      );
      if (response.error) {
        throw new KeychainError(response.error.message);
      } else {
        return {
          status: 'ok' as string,
          tx_id: response,
          isUsingMultisig: true,
        } as HiveTxBroadcastResult;
      }
    }
  } else if (KeysUtils.isUsingLedger(key)) {
    let hashSignPolicy;
    try {
      hashSignPolicy = (await LedgerUtils.getSettings()).hashSignPolicy;
    } catch (err: any) {
      throw ErrorUtils.parseLedger(err);
    }
    if (!Hive.isDisplayableOnDevice(transaction) && !hashSignPolicy) {
      throw new KeychainError('error_ledger_no_hash_sign_policy');
    }
    try {
      let signedTransactionFromLedger;
      if (!Hive.isDisplayableOnDevice(transaction)) {
        const digest = Hive.getTransactionDigest(transaction);
        const signature = await LedgerUtils.signHash(digest, key);
        hiveTransaction.addSignature(signature);
      } else {
        signedTransactionFromLedger = await LedgerUtils.signTransaction(
          transaction,
          key,
        );
        hiveTransaction.addSignature(
          signedTransactionFromLedger!.signatures[0],
        );
      }
    } catch (err) {
      Logger.error(err);
      throw err;
    }
  } else {
    try {
      const privateKey = PrivateKey.fromString(key!.toString());
      hiveTransaction.sign(privateKey);
    } catch (err) {
      Logger.error(err);
      throw new Error('html_popup_error_while_signing_transaction');
    }
  }
  return broadcastSignedTransaction(hiveTransaction);
};

const unknownTransactionStatus = (transactionId: string) =>
  new KeychainError('hive_tx_status_unknown', [], {
    status: 'unknown',
    tx_id: transactionId,
  });

const broadcastSignedTransaction = async (
  hiveTransaction: HiveTransaction,
): Promise<HiveTxBroadcastResult> => {
  let response;
  try {
    response = await hiveTransaction.broadcast();
  } catch (err) {
    Logger.error(err);
    if (!isRpcNetworkError(err)) {
      throw new Error('html_popup_error_while_broadcasting');
    }
    // The node may have accepted the transaction. Only retry reads for its
    // original id. Recreating it can change the reference block and expiration.
    let txId: string;
    try {
      txId = hiveTransaction.digest().txId;
    } catch (digestError) {
      Logger.error('Unable to derive Hive transaction ID', digestError);
      throw new KeychainError('hive_tx_status_unknown');
    }
    if (await confirmTransaction(txId)) {
      return { tx_id: txId, status: 'confirmed' };
    }
    throw unknownTransactionStatus(txId);
  }
  if ('error' in response) {
    Logger.error('Error during broadcast', response.error);
    throw ErrorUtils.parse(response.error);
  }
  return response.result;
};

const getTransactionResult = async (
  { tx_id, status }: HiveTxBroadcastResult,
  confirmation?: boolean,
): Promise<TransactionResult> => ({
  id: tx_id,
  tx_id,
  confirmed:
    status === 'confirmed' ||
    (!!confirmation && (await confirmTransaction(tx_id))),
});

const confirmTransaction = async (transactionId: string): Promise<boolean> => {
  const MAX_ATTEMPTS = 6;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await AsyncUtils.sleep(1000);
    }
    let status: string;
    try {
      status = await HiveTxUtils.getData(
        'transaction_status_api.find_transaction',
        { transaction_id: transactionId },
        'status',
      );
    } catch (err) {
      Logger.error('Unable to check Hive transaction status', err);
      throw unknownTransactionStatus(transactionId);
    }
    if (
      ['within_reversible_block', 'within_irreversible_block'].includes(status)
    ) {
      return true;
    }
    if (!['within_mempool', 'unknown'].includes(status)) {
      return false;
    }
  }
  return false;
};

const signTransaction = async (tx: Transaction, key: Key) => {
  const hiveTransaction = new HiveTransaction(tx);
  if (KeysUtils.isUsingLedger(key)) {
    let hashSignPolicy;
    try {
      hashSignPolicy = (await LedgerUtils.getSettings()).hashSignPolicy;
    } catch (err: any) {
      throw ErrorUtils.parseLedger(err);
    }

    if (!Hive.isDisplayableOnDevice(tx) && !hashSignPolicy) {
      throw new KeychainError('error_ledger_no_hash_sign_policy');
    }

    try {
      if (!Hive.isDisplayableOnDevice(tx)) {
        const digest = Hive.getTransactionDigest(tx);
        const signature = await LedgerUtils.signHash(digest, key);
        hiveTransaction.addSignature(signature);
      } else {
        return await LedgerUtils.signTransaction(tx, key);
      }
    } catch (err) {
      Logger.error(err);
      throw err;
    }
  } else {
    try {
      const privateKey = PrivateKey.fromString(key!.toString());
      return hiveTransaction.sign(privateKey);
    } catch (err) {
      Logger.error(err);
      throw new KeychainError('html_popup_error_while_signing_transaction');
    }
  }
};

const broadcastAndConfirmTransactionWithSignature = async (
  transaction: Transaction,
  signature: string | string[],
  confirmation?: boolean,
): Promise<TransactionResult | undefined> => {
  const hiveTransaction = new HiveTransaction(transaction);
  if (typeof signature === 'string') {
    hiveTransaction.addSignature(signature);
  } else {
    for (const si of signature) {
      hiveTransaction.addSignature(si);
    }
  }
  const result = await broadcastSignedTransaction(hiveTransaction);
  return getTransactionResult(result, confirmation);
};
/* istanbul ignore next */
const getData = async (
  method: string,
  params: any[] | object,
  key?: string,
) => {
  try {
    const response = await withRpcFailover(() =>
      call(method, params, HIVE_RPC_TIMEOUT_SECONDS),
    );
    if (response?.result) {
      return key ? response.result[key] : response.result;
    }
    await switchToWorkingRpc(method, response?.error);
  } catch (err) {
    if (isRpcNetworkError(err)) {
      throw err;
    }
    await switchToWorkingRpc(method, err);
  }
};

const switchToWorkingRpc = async (method: string, error: any) => {
  if (typeof document !== 'undefined') {
    import('src/utils/rpc-switcher.utils').then(({ useWorkingRPC }) => {
      useWorkingRPC();
    });
  }
  throw new Error(
    `Error while retrieving data from ${method} : ${JSON.stringify(error)}`,
  );
};

const useMultisigThroughBackgroundOnly = async (
  transaction: Transaction,
  key: Key,
  initiatorAccount: ExtendedAccount,
  transactionAccount: ExtendedAccount,
  method: KeychainKeyTypes,
  signature: string,
  options?: TransactionOptions,
) => {
  return MultisigModule.requestSignatures(
    {
      transaction: transaction,
      key: key,
      initiatorAccount: initiatorAccount,
      transactionAccount: transactionAccount,
      method: method,
      signature: signature,
      options: options,
    } as MultisigRequestSignatures,
    false,
  );
};

const useMultisig = async (
  transaction: Transaction,
  key: Key,
  initiatorAccount: ExtendedAccount,
  transactionAccount: ExtendedAccount,
  method: KeychainKeyTypes,
  signature: string,
  options?: TransactionOptions,
) => {
  return new Promise((resolve, reject) => {
    const handleResponseFromBackground = (
      backgroundMessage: BackgroundMessage,
      sender: chrome.runtime.MessageSender,
      sendResp: (response?: any) => void,
    ) => {
      if (
        backgroundMessage.command ===
        BackgroundCommand.MULTISIG_REQUEST_SIGNATURES_RESPONSE
      ) {
        chrome.runtime.onMessage.removeListener(handleResponseFromBackground);
        resolve(backgroundMessage.value);
      }
    };
    chrome.runtime.onMessage.addListener(handleResponseFromBackground);

    CommunicationUtils.runtimeSendMessage({
      command: BackgroundCommand.MULTISIG_REQUEST_SIGNATURES,
      value: {
        transaction: transaction,
        key: key,
        initiatorAccount: initiatorAccount,
        transactionAccount: transactionAccount,
        method: method,
        signature: signature,
        options: options,
      } as MultisigRequestSignatures,
    } as BackgroundMessage);
  });
};

const getTransaction = async (txId: string) => {
  await AsyncUtils.sleep(3000);
  return HiveTxUtils.getData('condenser_api.get_transaction', [txId]);
};

export const HiveTxUtils = {
  getTransaction,
  sendOperation,
  createSignAndBroadcastTransaction,
  // confirmTransaction,
  getData,
  setRpc,
  createTransaction,
  signTransaction,
  broadcastAndConfirmTransactionWithSignature,
};
