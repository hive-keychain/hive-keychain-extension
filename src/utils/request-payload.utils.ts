import {
  EVM_MESSAGE_SIGN_BYTES,
  EVM_TRANSACTION_BYTES,
  HIVE_TRANSACTION_BYTES,
  MAX_REQUEST_BYTES,
  getJsonByteSize,
  getMaxRequestBytes,
  getRequestPayloadSize,
  isValidRequestId,
} from 'hive-keychain-commons/lib/evm/request-payload.utils';

export const RequestPayloadUtils = {
  MAX_REQUEST_BYTES,
  HIVE_TRANSACTION_BYTES,
  EVM_TRANSACTION_BYTES,
  EVM_MESSAGE_SIGN_BYTES,
  getJsonByteSize,
  getMaxRequestBytes,
  getRequestPayloadSize,
  isValidRequestId,
};
