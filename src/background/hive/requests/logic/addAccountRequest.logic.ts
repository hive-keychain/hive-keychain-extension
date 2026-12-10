import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { createOrUpdateDialog } from '@background/multichain/dialog-lifecycle';
import sendErrors from '@background/multichain/errors';
import { removeRequestAfterDialogFeedback } from '@background/multichain/remove-request-after-dialog-feedback.logic';
import { KeychainRequest } from '@interfaces/keychain.interface';
import { LocalAccount } from '@interfaces/local-account.interface';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
export const addAccountRequest = async (
  requestHandler: HiveRequestsHandler,
  tab: number,
  request: KeychainRequest,
  domain: string,
  account?: LocalAccount,
  source?: PendingRequestSource,
) => {
  if (account) {
    /* istanbul ignore next */
    createOrUpdateDialog(async () => {
      sendErrors(
        tab!,
        'user_cancel',
        await I18nUtils.getMessage('bgd_auth_canceled'),
        await I18nUtils.getMessage('popup_accounts_already_registered', [
          account.name,
        ]),
        request,
        source,
      );
      await removeRequestAfterDialogFeedback(
        requestHandler,
        request.request_id,
        tab,
        source,
      );
    }, requestHandler);
  } else {
    if (
      source?.lifecycleId &&
      !(await requestHandler.transitionApproval(
        { ...source, requestId: request.request_id }, undefined, 'confirm',
      ))
    ) return;
    const callback = () => {
      CommunicationUtils.runtimeSendMessage({
        command: DialogCommand.SEND_DIALOG_CONFIRM,
        request,
        domain,
        ...(source ? { requestSource: source } : {}),
        tab,
      });
    };
    createOrUpdateDialog(callback, requestHandler);
  }
};
