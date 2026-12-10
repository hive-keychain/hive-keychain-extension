import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import Logger from 'src/utils/logger.utils';

export const claimEvmDialogApproval = async (
  source: PendingRequestSource | undefined,
  requestId: number,
): Promise<boolean> => {
  if (!source?.lifecycleId) return false;
  const response = await CommunicationUtils.sendRuntimeMessageForResponse({
    command: BackgroundCommand.CLAIM_EVM_DIALOG_APPROVAL,
    value: { locator: { ...source, requestId } },
  });
  return response?.success === true && response.result === true;
};

export const reportFailedEvmDialogApproval = async (
  source: PendingRequestSource | undefined,
  requestId: number,
): Promise<void> => {
  if (!source?.lifecycleId) return;
  const response = await CommunicationUtils.sendRuntimeMessageForResponse({
    command: BackgroundCommand.FAIL_EVM_DIALOG_APPROVAL,
    value: { locator: { ...source, requestId } },
  }).catch(() => undefined);
  if (response?.success !== true) {
    Logger.warn('Unable to report failed EVM dialog approval');
  }
};
