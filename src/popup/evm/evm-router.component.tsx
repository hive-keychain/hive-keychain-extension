import { Screen } from '@interfaces/screen.interface';
import { CreateNewWalletVerificationComponent } from '@popup/evm/pages/add-wallets/create-new-wallet/create-new-wallet-verification.component';
import { CreateNewWalletComponent } from '@popup/evm/pages/add-wallets/create-new-wallet/create-new-wallet.component';
import { ImportWalletFromKeyComponent } from '@popup/evm/pages/add-wallets/import-wallet-from-key/import-wallet-from-key.component';
import { ImportWalletConfirmationComponent } from '@popup/evm/pages/add-wallets/import-wallet-from-seed/import-wallet-confirmation.component';
import { ImportWalletFromSeedComponent } from '@popup/evm/pages/add-wallets/import-wallet-from-seed/import-wallet-from-seed.component';
import { EvmCustomNftsPageComponent } from '@popup/evm/pages/home/evm-custom-nfts-page/evm-custom-nfts-page.component';
import { EvmCustomTokensPageComponent } from '@popup/evm/pages/home/evm-custom-tokens-page/evm-custom-tokens-page.component';
import { EvmHomeComponent } from '@popup/evm/pages/home/evm-home.component';
import { EvmLifiSwapComponent } from '@popup/evm/pages/home/evm-lifi-swap/evm-lifi-swap.component';
import { LiFiConfirmationPageComponent } from '@popup/evm/pages/home/evm-lifi-swap/lifi-confirmation-page/lifi-confirmation-page.component';
import { LiFiHistoryPageComponent } from '@popup/evm/pages/home/evm-lifi-swap/lifi-history-page/lifi-history-page.component';
import { EvmNftAllCollectionsPageComponent } from '@popup/evm/pages/home/evm-nft-pages/evm-nft-all-collections-page/evm-nft-all-collections-page.component';
import { EvmNftDetailsPageComponent } from '@popup/evm/pages/home/evm-nft-pages/evm-nft-details/evm-nft-details-page.component';
import { EvmNftCollectionPageComponent } from '@popup/evm/pages/home/evm-nft-pages/evm-ntf-collection-page/evm-ntf-collection-page.component';
import { EvmNftTransferPageComponent } from '@popup/evm/pages/home/evm-nft-pages/evm-nft-transfer/evm-nft-transfer-page.component';
import { EvmReceiveComponent } from '@popup/evm/pages/home/receive/evm-receive.component';
import { EvmAccountsComponent } from '@popup/evm/pages/home/settings/evm-accounts/evm-accounts.component';
import { ExportedEvmAccountsQRComponent } from '@popup/evm/pages/home/settings/evm-accounts/exported-evm-accounts-qr/exported-evm-accounts-qr.component';
import { CustomEvmChainQrComponent } from '@popup/evm/pages/home/settings/evm-custom-chains/custom-evm-chain-qr.component';
import { EvmCustomChainsComponent } from '@popup/evm/pages/home/settings/evm-custom-chains/evm-custom-chains.component';
import { EvmTransactionResultComponent } from '@popup/evm/pages/home/transaction-result/transaction-result.component';
import { EvmTransferComponent } from '@popup/evm/pages/home/transfer/evm-transfer.component';
import { EvmScreen } from '@popup/evm/reference-data/evm-screen.enum';
import { BuyCoinsComponent } from '@popup/hive/pages/app-container/home/buy-coins/buy-coins.component';
import { ShortcutsComponent } from '@popup/hive/pages/app-container/settings/advanced-settings/shortcuts/shortcuts.component';
import { globalRouter } from '@popup/multichain/global-router';
import { MultichainScreen } from '@popup/multichain/reference-data/multichain-screen.enum';
import { RootState } from '@popup/multichain/store';
import React from 'react';
import { connect, ConnectedProps } from 'react-redux';
import { EVMConfirmationPageComponent } from 'src/common-ui/confirmation-page/evm-confirmation-page.component';
import { PageTitleComponent } from 'src/common-ui/page-title/page-title.component';
import { SettingsConnectedDappsPageComponent } from 'src/popup/multichain/pages/settings/settings-connected-dapps-page.component';
import { SettingsContactsPageComponent } from 'src/popup/multichain/pages/settings/settings-contacts-page.component';
import { SettingsEvmPageComponent } from 'src/popup/multichain/pages/settings/settings-evm-page.component';
import { UnifiedSettingsMainPageComponent } from 'src/popup/multichain/pages/settings/settings-main-page.component';
import { SettingsNetworkPageComponent } from 'src/popup/multichain/pages/settings/settings-network-page.component';

const EvmAppRouter = ({
  currentPage,
  titleProperties,
  hasTitle,
}: PropsFromRedux) => {
  const renderPage = (page: Screen) => {
    switch (page) {
      case EvmScreen.IMPORT_EVM_WALLET:
        return <ImportWalletFromSeedComponent />;
      case EvmScreen.IMPORT_EVM_WALLET_FROM_KEY:
        return <ImportWalletFromKeyComponent />;
      case EvmScreen.IMPORT_EVM_WALLET_CONFIRMATION:
        return <ImportWalletConfirmationComponent />;
      case EvmScreen.CREATE_EVM_WALLET:
        return <CreateNewWalletComponent />;
      case EvmScreen.CREATE_EVM_WALLET_VERIFICATION:
        return <CreateNewWalletVerificationComponent />;
      case MultichainScreen.HOME_PAGE:
        return <EvmHomeComponent />;

      case EvmScreen.LIFI_CONFIRMATION_PAGE:
        return <LiFiConfirmationPageComponent />;
      case EvmScreen.LIFI_HISTORY_PAGE:
        return <LiFiHistoryPageComponent />;
      case MultichainScreen.BUY_COINS_PAGE:
        return <BuyCoinsComponent />;
      case MultichainScreen.TRANSFER_FUND_PAGE:
        return <EvmTransferComponent />;
      case EvmScreen.EVM_RECEIVE_PAGE:
        return <EvmReceiveComponent />;
      case EvmScreen.EVM_TRANSFER_RESULT_PAGE:
        return <EvmTransactionResultComponent />;
      case MultichainScreen.CONFIRMATION_PAGE:
        return <EVMConfirmationPageComponent />;
      case MultichainScreen.TOKEN_SWAP_PAGE:
        return <EvmLifiSwapComponent />;
      case MultichainScreen.TOKENS_SWAP_HISTORY:
        return <LiFiHistoryPageComponent />;
      // NFT
      case EvmScreen.EVM_NFT_COLLECTION_PAGE:
        return <EvmNftCollectionPageComponent />;
      case EvmScreen.EVM_NFT_DETAILS_PAGE:
        return <EvmNftDetailsPageComponent />;
      case EvmScreen.EVM_NFT_TRANSFER_PAGE:
        return <EvmNftTransferPageComponent />;
      case EvmScreen.EVM_NFT_ALL_NFTS_PAGE:
        return <EvmNftAllCollectionsPageComponent />;

      // Settings
      case EvmScreen.EVM_SETTINGS:
        return <UnifiedSettingsMainPageComponent />;
      case EvmScreen.EVM_ACCOUNTS_SETTINGS:
        return <EvmAccountsComponent />;
      case EvmScreen.EVM_EXPORT_ACCOUNTS_QR:
        return <ExportedEvmAccountsQRComponent />;
      case EvmScreen.EVM_ADVANCED_SETTINGS:
        return <SettingsEvmPageComponent />;
      case EvmScreen.EVM_CONTACTS:
        return <SettingsContactsPageComponent />;
      case EvmScreen.EVM_CUSTOM_CHAINS:
        return <EvmCustomChainsComponent />;
      case EvmScreen.EVM_CUSTOM_CHAIN_QR:
        return <CustomEvmChainQrComponent />;
      case EvmScreen.EVM_DAPPS_CONNECTIONS:
        return <SettingsConnectedDappsPageComponent />;
      case EvmScreen.EVM_CUSTOM_TOKENS_PAGE:
        return <EvmCustomTokensPageComponent />;
      case EvmScreen.EVM_CUSTOM_NFTS_PAGE:
        return <EvmCustomNftsPageComponent />;
      case EvmScreen.EVM_RPC_NODES_SETTINGS:
        return <SettingsNetworkPageComponent />;
      case EvmScreen.EVM_SECURITY_SETTINGS:
        return <SettingsEvmPageComponent />;
      case EvmScreen.EVM_PROVIDER_SETTINGS:
        return <SettingsEvmPageComponent />;
      case Screen.SETTINGS_SHORTCUTS:
        return <ShortcutsComponent />;
      default:
        return globalRouter(page);
    }
  };

  return (
    <div
      className="app-router"
      style={{
        height: '100%',
        display: 'grid',
        gridTemplateRows: hasTitle ? '80px 1fr' : '1fr',
      }}>
      {hasTitle && (
        <PageTitleComponent {...titleProperties}></PageTitleComponent>
      )}
      <div
        className="page-content"
        style={{
          overflow: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}>
        {renderPage(currentPage!)}
      </div>
    </div>
  );
};

const mapStateToProps = (state: RootState) => {
  return {
    currentPage: state.navigation.stack[0]
      ? state.navigation.stack[0].currentPage
      : Screen.UNDEFINED,
    hasTitle: state.titleContainer?.title.length > 0,
    titleProperties: state.titleContainer,
  };
};

const connector = connect(mapStateToProps, {});
type PropsFromRedux = ConnectedProps<typeof connector>;

export const EvmRouterComponent = connector(EvmAppRouter);
