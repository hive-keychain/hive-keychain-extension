import { EvmRequestHandler } from '@background/evm/requests/evm-request-handler';
import { HiveRequestsHandler } from '@background/hive/requests/hive-request-handler';
import { createOrUpdateDialog } from '@background/multichain/dialog-lifecycle';
import { EvmDappInfo, EvmRequest } from '@interfaces/evm-provider.interface';
import { KeychainRequest } from '@interfaces/keychain.interface';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { UnlockDialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
export const getUnlockDialogMessage = (
  tab: number,
  request: KeychainRequest | EvmRequest,
  dappInfo: string | EvmDappInfo,
  command: UnlockDialogCommand,
  requestSource?: PendingRequestSource,
) => ({
  command,
  msg: {
    success: false,
    error: 'locked',
    result: null,
    data: request,
    message: I18nUtils.getMessage('bgd_auth_locked'),
    display_msg: I18nUtils.getMessage('bgd_auth_locked_desc'),
  },
  tab,
  dappInfo,
  requestSource,
});

export const unlockWallet = async (
  requestHandler: HiveRequestsHandler | EvmRequestHandler,
  tab: number,
  request: KeychainRequest | EvmRequest,
  dappInfo: string | EvmDappInfo,
  unlockCommand: UnlockDialogCommand,
  source?: PendingRequestSource,
) => {
  /* istanbul ignore next */
  await createOrUpdateDialog(() => {
    const message = getUnlockDialogMessage(tab, request, dappInfo, unlockCommand, source);
    CommunicationUtils.runtimeSendMessage(message);
  }, requestHandler);
};
