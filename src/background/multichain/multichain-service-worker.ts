import { EvmServiceWorker } from '@background/evm/evm-service-worker';
import { registerLegacyWalletPicker } from '@background/evm/legacy-wallet-picker';
import { HiveServiceWorker } from '@background/hive/hive-service-worker';
import MkModule from '@background/hive/modules/mk.module';
import {
  BackgroundMessage,
  BaseBackgroundMessage,
} from '@background/multichain/background-message.interface';
import { SidePanelToolbarLifecycle } from '@background/multichain/side-panel-toolbar.lifecycle';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import { ExtensionUiLifecycle } from '@background/multichain/extension-ui.lifecycle';
import VaultModule from '@background/vault.module';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { VaultCommand, VaultKey } from '@reference-data/vault-message-key.enum';
import { BackgroundCommand } from 'src/reference-data/background-message-key.enum';
import { LocalStorageKeyEnum } from 'src/reference-data/local-storage-key.enum';
import { ensureEcosystemDappsCached } from 'src/utils/ecosystem-dapps-cache.utils';
import { I18nUtils } from 'src/utils/i18n.utils';
import Logger from 'src/utils/logger.utils';
import { RuntimeMessageSenderUtils } from 'src/utils/runtime-message-sender.utils';
import { SidePanelPreferenceUtils } from 'src/utils/side-panel-preference.utils';

Object.assign(global, { contextType: 'service_worker' });

void I18nUtils.initLanguageFromStorage();
PendingRequestLifecycle.register();
registerLegacyWalletPicker();
HiveServiceWorker.initializeServiceWorker();
EvmServiceWorker.initializeServiceWorker();

const syncSidePanelStartupSettings = () => {
  void SidePanelPreferenceUtils.syncSidePanelStartupSettings();
};

syncSidePanelStartupSettings();
chrome.runtime.onInstalled.addListener(syncSidePanelStartupSettings);
chrome.runtime.onStartup.addListener(syncSidePanelStartupSettings);

if (!process.env.IS_FIREFOX) {
  ExtensionUiLifecycle.registerExtensionUiLifecycle();
  SidePanelToolbarLifecycle.registerSidePanelToolbarLifecycle();
  chrome.action.onClicked.addListener(() => {
    void SidePanelToolbarLifecycle.handleToolbarClickWhileSidePanelSessionActive();
  });
}
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }

  if (changes[LocalStorageKeyEnum.OPEN_SIDE_PANEL_BY_DEFAULT]) {
    syncSidePanelStartupSettings();
  }

  const languageChange = changes[LocalStorageKeyEnum.ACTIVE_LANGUAGE];
  if (typeof languageChange?.newValue === 'string') {
    void I18nUtils.changeLanguage(languageChange.newValue);
  }
});

(async () => {
  if (!process.env.IS_FIREFOX) {
    Logger.log('Initializing vault');
    VaultModule.init();
  }
  await ChainUtils.initChains();
  void ensureEcosystemDappsCached();
})();

const chromeMessageHandler = (
  backgroundMessage: BackgroundMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => {
  if (
    process.env.IS_FIREFOX &&
    Object.values(VaultCommand).includes(
      backgroundMessage.command as VaultCommand,
    )
  ) {
    const vaultMessage = backgroundMessage as BaseBackgroundMessage;
    if (
      vaultMessage.key !== VaultKey.__MK ||
      !RuntimeMessageSenderUtils.isInternalExtensionSender(sender)
    )
      return false;
  }

  switch (backgroundMessage.command) {
    case BackgroundCommand.SIDE_PANEL_CLOSED:
      if (!process.env.IS_FIREFOX) {
        void SidePanelPreferenceUtils.markSidePanelInactive();
      }
      return true;
    // Firefox delivers runtime.onMessage replies only through sendResponse
    // or a returned promise. A plain return value never reaches the popup.
    case VaultCommand.GET_VALUE:
      if (!process.env.IS_FIREFOX) return false;
      void Promise.resolve(MkModule.getMk()).then(
        (mk) => sendResponse(mk),
        () => sendResponse(undefined),
      );
      return true;
    case VaultCommand.SET_VALUE:
      if (!process.env.IS_FIREFOX) return false;
      void MkModule.saveMk(backgroundMessage.value).then(
        () => sendResponse(true),
        () => sendResponse(false),
      );
      return true;
    case VaultCommand.REMOVE_VALUE:
      if (!process.env.IS_FIREFOX) return false;
      void Promise.resolve(MkModule.lock()).then(
        () => sendResponse(true),
        (error) => {
          Logger.error('Unable to lock the wallet', error);
          sendResponse(false);
        },
      );
      return true;
  }
  return false;
};

chrome.runtime.onMessage.addListener(chromeMessageHandler);
