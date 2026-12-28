import {
  BackgroundMessage,
  DialogMessage,
} from '@background/multichain/background-message.interface';
import {
  getPendingRequestMessageOptions,
  hasPendingRequestDocumentIdentity,
} from '@background/multichain/pending-request.interface';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { CommunicationUtils } from 'src/utils/communication.utils';

const send = async (
  source: PendingRequestSource | undefined,
  message: BackgroundMessage | DialogMessage,
): Promise<boolean> => {
  if (!hasPendingRequestDocumentIdentity(source)) return false;

  return CommunicationUtils.tabsSendMessage(
    source.tab,
    { ...message, documentIdentity: source.documentIdentity },
    getPendingRequestMessageOptions(source),
  );
};

export const DocumentResponseUtils = { send };
