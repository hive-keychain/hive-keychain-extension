import type { EthEncryptedData } from '@metamask/eth-sig-util';
import {
  isHexEncodedEncryptedMessage,
  parseEncryptedMessage as parseSharedEncryptedMessage,
} from 'hive-keychain-commons/lib/evm/encrypted-message.utils';

const parseEncryptedMessage = (message: unknown): EthEncryptedData =>
  parseSharedEncryptedMessage(message) as EthEncryptedData;

export const EvmEncryptedMessageUtils = {
  isHexEncodedEncryptedMessage,
  parseEncryptedMessage,
};
