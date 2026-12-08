import { KeychainRequest } from '@interfaces/keychain.interface';
import {
  anonymousHiveRequestTypes,
  getRequiredHiveKeyType,
} from 'hive-keychain-commons/lib/hive/hive-key.utils';

export const anonymousRequests = anonymousHiveRequestTypes;

// Get the key needed for each type of transaction
export const getRequiredWifType = (request: KeychainRequest) =>
  getRequiredHiveKeyType(request);
