import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { createMessage, feedbackI18n } from '@background/hive/requests/operations/operations.utils';
import {
  KeychainKeyTypesLC,
  RequestId,
  RequestSignBuffer,
} from '@interfaces/keychain.interface';
import { KeychainError } from 'src/keychain-error';
import { KeysUtils } from 'src/popup/hive/utils/keys.utils';
import Logger from 'src/utils/logger.utils';
import { SignBufferMessageUtils } from 'src/utils/sign-buffer-message.utils';
const signature = require('@hiveio/hive-js/lib/auth/ecc');

export type SignedBuffer = string;

export const signBuffer = async (
  requestHandler: HiveRequestsHandler,
  data: RequestSignBuffer & RequestId,
) => {
  let signed = null;
  let error = null;
  let err_message = null;
  let publicKey = requestHandler.getRequestData(data.request_id)?.publicKey;
  const request = requestHandler.getRequestData(data.request_id);

  try {
    let key = requestHandler.getRequestData(data.request_id)?.key;
    if (!key) {
      [key, publicKey] = requestHandler.getUserKeyPair(
        data.username!,
        data.method.toLowerCase() as KeychainKeyTypesLC,
      ) as [string, string];
    }
    if (KeysUtils.isUsingLedger(key!)) {
      throw new KeychainError('sign_buffer_ledger_error');
    }
    signed = await signMessage(data.message, key!);
  } catch (err) {
    Logger.error(err);
    error = err;
    err_message = feedbackI18n(
      (err as KeychainError).message,
      (err as KeychainError).messageParams,
    );
  } finally {
    return await createMessage(
      error,
      signed,
      data,
      request?.tab!,
      feedbackI18n('bgd_ops_sign_success'),
      err_message ?? (feedbackI18n('bgd_ops_sign_error')),
      publicKey,
    );
  }
};

const signMessage = (message: string, privateKey: string): SignedBuffer => {
  return signature.Signature.signBuffer(
    SignBufferMessageUtils.parseSignBufferMessage(message),
    privateKey,
  ).toHex();
};
