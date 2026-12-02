import AutoStakeTokensModule from '@background/auto-stake-tokens.module';
import { AccountModule } from '@background/hive/modules/account.module';
import AutolockModule from '@background/hive/modules/autolock.module';
import ClaimModule from '@background/hive/modules/claim.module';
import { PaidAccountCreationModule } from '@background/hive/modules/paid-account-creation.module';
import { HivePushNotificationsModule } from '@background/hive/modules/hive-push-notifications.module';
import LocalStorageModule from '@background/hive/modules/local-storage.module';
import { MultisigModule } from '@background/hive/modules/multisig.module';
import RPCModule from '@background/hive/modules/rpc.module';
import SettingsModule from '@background/hive/modules/settings.module';
import { initHiveRequestHandler } from '@background/hive/requests/init';
import { KeylessKeychainModule } from '@background/keyless-keychain.module';
import { BackgroundMessage } from '@background/multichain/background-message.interface';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import { syncSharedDialogWindow } from '@background/multichain/dialog-coordinator';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import {
  KeychainRequest,
  KeychainRequestWrapper,
} from '@interfaces/keychain.interface';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import { RuntimeMessageSenderUtils } from 'src/utils/runtime-message-sender.utils';
import VaultUtils from 'src/utils/vault.utils';
import MkModule from './modules/mk.module';
import { resolveAcceptedHiveRequest } from './requests/hive-request-dialog-edits';
import { HiveRequestsHandler } from './requests/hive-request-handler';
import { performHiveOperation } from './requests/operations/perform-operation';

const HIVE_RUNTIME_COMMANDS: ReadonlySet<BackgroundMessage['command']> =
  new Set([
    BackgroundCommand.IMPORT_ACCOUNTS,
    BackgroundCommand.SAVE_RPC,
    BackgroundCommand.SEND_REQUEST,
    BackgroundCommand.UNLOCK_FROM_DIALOG,
    BackgroundCommand.REGISTER_FROM_DIALOG,
    BackgroundCommand.ACCEPT_TRANSACTION,
    BackgroundCommand.REJECT_TRANSACTION,
    BackgroundCommand.UPDATE_AUTOLOCK,
    BackgroundCommand.SEND_BACK_SETTINGS,
    BackgroundCommand.KEYLESS_KEYCHAIN,
    BackgroundCommand.KEYLESS_KEYCHAIN_REGISTER,
    BackgroundCommand.PING,
  ]);

/* istanbul ignore next */
const initializeServiceWorker = async () => {
  Logger.info('Starting Hive service worker');
  await RPCModule.init();
  LocalStorageUtils.removeFromLocalStorage(LocalStorageKeyEnum.__MK);
  Logger.info('Initializing background tasks');
  await LocalStorageModule.checkAndUpdateLocalStorage();
  ClaimModule.start();
  PaidAccountCreationModule.start();
  HivePushNotificationsModule.start();
  AutoStakeTokensModule.start();
  AutolockModule.start();
  AutolockModule.set(
    await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.AUTOLOCK,
    ),
  );
  MultisigModule.start();
};

/* istanbul ignore next */
const chromeMessageHandler = async (
  backgroundMessage: BackgroundMessage,
  sender: chrome.runtime.MessageSender,
  sendResp: (response?: any) => void,
) => {
  if (
    backgroundMessage.command !== BackgroundCommand.SEND_REQUEST &&
    !RuntimeMessageSenderUtils.isInternalExtensionSender(sender)
  ) {
    return;
  }

  if (
    backgroundMessage.command === BackgroundCommand.SEND_REQUEST ||
    backgroundMessage.command === BackgroundCommand.UNLOCK_FROM_DIALOG ||
    backgroundMessage.command === BackgroundCommand.REGISTER_FROM_DIALOG ||
    backgroundMessage.command === BackgroundCommand.ACCEPT_TRANSACTION ||
    backgroundMessage.command === BackgroundCommand.REJECT_TRANSACTION ||
    backgroundMessage.command === BackgroundCommand.KEYLESS_KEYCHAIN ||
    backgroundMessage.command === BackgroundCommand.KEYLESS_KEYCHAIN_REGISTER
  ) {
    await PendingRequestLifecycle.ready();
  }

  switch (backgroundMessage.command) {
    case BackgroundCommand.IMPORT_ACCOUNTS:
      AccountModule.sendBackImportedAccounts(backgroundMessage.value);
      break;
    case BackgroundCommand.SAVE_RPC:
      RPCModule.setActiveRpc(backgroundMessage.value);
      break;
    case BackgroundCommand.SEND_REQUEST:
      let requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      if (!requestHandler) {
        requestHandler = new HiveRequestsHandler();
      }
      await requestHandler.sendRequest(
        sender,
        backgroundMessage as KeychainRequestWrapper,
      );
      break;
    case BackgroundCommand.UNLOCK_FROM_DIALOG: {
      const { mk, data, request_id } = backgroundMessage.value;

      if (data.command === DialogCommand.UNLOCK) {
        const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
        const source: PendingRequestSource | undefined = data.requestSource;
        if (!source || !PendingRequestLifecycle.isCurrent(source)) break;
        const pending = requestHandler.getRequestDataByLocator({
          ...source, requestId: request_id,
        });
        if (pending?.approvalStage !== 'unlock' && pending?.approvalStage !== 'confirm') break;
        const login = await MkModule.login(mk);
        if (login) {
          await MkModule.saveMk(mk);
          if (pending.approvalStage === 'confirm') {
            await syncSharedDialogWindow();
            break;
          }
          const unlockedHandler = await HiveRequestsHandler.getFromLocalStorage();
          for (const requestData of [...unlockedHandler.requestsData]) {
            const locator = unlockedHandler.getRequestLocator(requestData);
            if (
              requestData.approvalStage !== 'unlock' ||
              !locator ||
              requestData.tab == null ||
              !requestData.request ||
              !requestData.domain ||
              !(await unlockedHandler.transitionApproval(locator, 'unlock', undefined))
            ) {
              continue;
            }
            await initHiveRequestHandler(
              requestData.request,
              requestData.tab,
              requestData.domain,
              unlockedHandler,
              requestData.source,
            );
          }
        } else {
          CommunicationUtils.runtimeSendMessage({
            ...data,
            msg: { ...data.msg, wrongMk: true },
          });
        }
      }

      break;
    }
    case BackgroundCommand.REGISTER_FROM_DIALOG: {
      const { mk, domain, data, tab, requestSource } =
        backgroundMessage.value;
      const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      if (
        !PendingRequestLifecycle.isCurrent(requestSource) ||
        !(await requestHandler.transitionApproval({
          ...requestSource,
          requestId: data.request_id,
        }, 'register', undefined))
      ) {
        break;
      }
      await MkModule.saveMk(mk);
      initHiveRequestHandler(
        data,
        tab,
        domain,
        requestHandler,
        requestSource,
      );
      break;
    }
    case BackgroundCommand.ACCEPT_TRANSACTION: {
      const { keep, options } = backgroundMessage.value;
      const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      const resolved = resolveAcceptedHiveRequest(
        requestHandler,
        backgroundMessage.value,
      );
      if (!resolved || !PendingRequestLifecycle.isCurrent(resolved.source)) {
        Logger.warn('Cannot perform Hive operation: pending request not found');
        break;
      }
      if (!(await requestHandler.transitionApproval(
        { ...resolved.source, requestId: resolved.request.request_id },
        'confirm', 'executing',
      ))) break;
      await performHiveOperation(
        requestHandler,
        resolved.request,
        resolved.tab,
        resolved.domain,
        keep,
        'dialog',
        options,
        resolved.source,
      );
      break;
    }
    case BackgroundCommand.REJECT_TRANSACTION: {
      const messageValue = backgroundMessage.value;
      const { request_id, tab, domain, requestSource } = messageValue;
      const origin = requestSource?.origin ?? domain;
      if (request_id == null || tab == null || !origin) {
        Logger.warn('Cannot reject Hive operation: missing request locator');
        break;
      }
      const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      const removed = await requestHandler.cancelApproval({
        requestId: request_id,
        tab,
        origin,
        frameId: requestSource?.frameId,
        documentId: requestSource?.documentId,
        documentIdentity: requestSource?.documentIdentity,
        lifecycleId: requestSource?.lifecycleId,
      });
      if (!removed) break;
      await DocumentResponseUtils.send(
        requestSource,
        {
          command: DialogCommand.ANSWER_REQUEST,
          msg: messageValue,
        },
      );
      break;
    }
    case BackgroundCommand.UPDATE_AUTOLOCK:
      AutolockModule.set(backgroundMessage.value);
      break;
    case BackgroundCommand.SEND_BACK_SETTINGS:
      SettingsModule.sendBackImportedFileContent(
        JSON.parse(backgroundMessage.value),
      );
      break;
    case BackgroundCommand.KEYLESS_KEYCHAIN: {
      const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      const resolved = resolveAcceptedHiveRequest(
        requestHandler,
        backgroundMessage.value,
        true,
      );
      if (!resolved || !PendingRequestLifecycle.isCurrent(resolved.source)) {
        Logger.warn('Cannot perform keyless Hive operation: pending request not found');
        break;
      }
      if (!(await requestHandler.transitionApproval(
        { ...resolved.source, requestId: resolved.request.request_id },
        'keyless', 'executing',
      ))) break;
      KeylessKeychainModule.handleOperation(
        requestHandler,
        resolved.request,
        resolved.domain,
        resolved.tab,
        resolved.source,
      );
      break;
    }
    case BackgroundCommand.KEYLESS_KEYCHAIN_REGISTER: {
      const requestHandler = await HiveRequestsHandler.getFromLocalStorage();
      const resolved = resolveAcceptedHiveRequest(
        requestHandler,
        backgroundMessage.value,
        true,
      );
      if (!resolved || !PendingRequestLifecycle.isCurrent(resolved.source)) {
        Logger.warn(
          'Cannot register keyless Hive operation: pending request not found',
        );
        break;
      }
      if (!(await requestHandler.transitionApproval(
        { ...resolved.source, requestId: resolved.request.request_id },
        'keyless', 'executing',
      ))) break;
      KeylessKeychainModule.register(
        requestHandler,
        resolved.request,
        resolved.domain,
        resolved.tab,
        resolved.source,
      );
      break;
    }
    case BackgroundCommand.PING:
      Logger.log('ping');
      break;
  }
  return true;
};

// When a chrome window is removed, check if there are no window left open
chrome.windows.onRemoved.addListener(() => {
  chrome.windows.getAll(async (windows) => {
    if (windows.length === 0) {
      if (await chrome.offscreen.hasDocument()) {
        VaultUtils.removeFromVault(VaultKey.__MK);
      }
    }
  });
});
export const performOperationFromIndex = async (
  requestHandler: HiveRequestsHandler,
  tab: number,
  request: KeychainRequest,
  domain?: string,
  source?: PendingRequestSource,
) => {
  if (source?.lifecycleId && !(await requestHandler.transitionApproval(
    { ...source, requestId: request.request_id }, undefined, 'executing',
  ))) {
    return;
  }
  await performHiveOperation(
    requestHandler,
    request,
    tab!,
    domain ?? request.domain,
    true,
    'silent',
    undefined,
    source,
  );
};

export const HiveServiceWorker = {
  initializeServiceWorker,
};

export const performKeylessOperation = async (
  requestHandler: HiveRequestsHandler,
  tab: number,
  request: KeychainRequest,
  domain: string,
  source: PendingRequestSource,
) => {
  if (source?.lifecycleId && !(await requestHandler.transitionApproval(
    { ...source, requestId: request.request_id }, undefined, 'executing',
  ))) {
    return;
  }
  KeylessKeychainModule.handleOperation(
    requestHandler,
    request,
    domain,
    tab,
    source,
  );
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    RuntimeMessageSenderUtils.isVaultRuntimeMessage(message) ||
    !HIVE_RUNTIME_COMMANDS.has(message?.command)
  ) {
    return false;
  }
  return chromeMessageHandler(message, sender, sendResponse);
});
