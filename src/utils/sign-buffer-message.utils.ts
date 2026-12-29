import { Rpc } from '@interfaces/rpc.interface';

const operations = require('@hiveio/hive-js/lib/auth/serializer/src/operations');

const HIVE_MAINNET_CHAIN_ID =
  'beeab0de00000000000000000000000000000000000000000000000000000000';
const CHAIN_ID_BYTE_LENGTH = 32;
const CHAIN_ID_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;
const HIVE_ASSET_PATTERN = /^(\d+(?:\.\d+)?) STEEM$/;
const HBD_ASSET_PATTERN = /^(\d+(?:\.\d+)?) SBD$/;

export type DecodedHiveTransaction = {
  ref_block_num: number;
  ref_block_prefix: number;
  expiration: string;
  operations: [string, Record<string, unknown>][];
  extensions: unknown[];
};

const parseSignBufferMessage = (message: string): Buffer | string => {
  try {
    const parsedMessage = JSON.parse(message, (_key, value) => {
      if (
        value !== null &&
        typeof value === 'object' &&
        'type' in value &&
        value.type === 'Buffer' &&
        'data' in value &&
        Array.isArray(value.data)
      ) {
        return Buffer.from(value.data);
      }
      return value;
    });
    if (Buffer.isBuffer(parsedMessage)) {
      return parsedMessage;
    }
    return message;
  } catch (e) {
    return message;
  }
};

const getSignBufferMessageBytes = (message: string): Buffer => {
  const parsedMessage = parseSignBufferMessage(message);
  return Buffer.isBuffer(parsedMessage)
    ? parsedMessage
    : Buffer.from(parsedMessage);
};

const getChainIdsToCheck = (rpc?: Rpc): string[] => {
  const chainIds = [HIVE_MAINNET_CHAIN_ID];
  if (rpc?.chainId && CHAIN_ID_HEX_PATTERN.test(rpc.chainId)) {
    const normalizedChainId = rpc.chainId.toLowerCase();
    if (!chainIds.includes(normalizedChainId)) {
      chainIds.push(normalizedChainId);
    }
  }
  return chainIds;
};

const getMatchingChainId = (
  messageBytes: Buffer,
  rpc?: Rpc,
): string | undefined => {
  if (messageBytes.length < CHAIN_ID_BYTE_LENGTH) {
    return undefined;
  }

  const messageChainId = messageBytes.subarray(0, CHAIN_ID_BYTE_LENGTH);
  return getChainIdsToCheck(rpc).find((chainId) =>
    messageChainId.equals(Buffer.from(chainId, 'hex')),
  );
};

const formatDecodedHiveValue = (value: unknown): unknown => {
  if (typeof value === 'string') {
    const hiveMatch = value.match(HIVE_ASSET_PATTERN);
    if (hiveMatch) {
      return `${hiveMatch[1]} HIVE`;
    }
    const hbdMatch = value.match(HBD_ASSET_PATTERN);
    if (hbdMatch) {
      return `${hbdMatch[1]} HBD`;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => formatDecodedHiveValue(item));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        formatDecodedHiveValue(nestedValue),
      ]),
    );
  }

  return value;
};

const decodeHiveTransactionMessage = (
  message: string,
  rpc?: Rpc,
): DecodedHiveTransaction | undefined => {
  const messageBytes = getSignBufferMessageBytes(message);
  if (!getMatchingChainId(messageBytes, rpc)) {
    return undefined;
  }

  try {
    const serializedTransaction = messageBytes.subarray(CHAIN_ID_BYTE_LENGTH);
    const decodedTransaction = operations.transaction.toObject(
      operations.transaction.fromBuffer(serializedTransaction),
    );
    const reencodedTransaction = operations.transaction.toBuffer(
      decodedTransaction,
    );
    if (!reencodedTransaction.equals(serializedTransaction)) {
      return undefined;
    }
    return formatDecodedHiveValue(
      decodedTransaction,
    ) as DecodedHiveTransaction;
  } catch (e) {
    return undefined;
  }
};

const isHiveTransactionMessage = (message: string, rpc?: Rpc): boolean => {
  return !!getMatchingChainId(getSignBufferMessageBytes(message), rpc);
};

export const SignBufferMessageUtils = {
  HIVE_MAINNET_CHAIN_ID,
  parseSignBufferMessage,
  getSignBufferMessageBytes,
  isHiveTransactionMessage,
  decodeHiveTransactionMessage,
};
