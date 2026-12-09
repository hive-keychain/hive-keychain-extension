import { setAccountsForOrigin } from '@background/evm/evm-provider-state.utils';
import { EvmScreen } from '@popup/evm/reference-data/evm-screen.enum';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { LegacyWalletSiteChoice } from '@popup/evm/pages/home/evm-dapp-status/legacy-wallet-site-choice.component';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import { navigateTo } from '@popup/multichain/actions/navigation.actions';
import { RootState } from '@popup/multichain/store';
import React, { useEffect, useState } from 'react';
import { connect, ConnectedProps } from 'react-redux';
import ButtonComponent, {
  ButtonType,
} from 'src/common-ui/button/button.component';
import {
  DappStatusComponent,
  DappStatusEnum,
} from 'src/common-ui/evm/dapp-status/dapp-status.component';
import { EvmAccountDisplayComponent } from 'src/common-ui/evm/evm-account-display/evm-account-display.component';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { PopupContainer } from 'src/common-ui/popup-container/popup-container.component';
import { SafeImage } from 'src/common-ui/safe-image/safe-image.component';
import { SVGIcon } from 'src/common-ui/svg-icon/svg-icon.component';
import { EvmAccountUtils } from 'src/popup/evm/utils/evm-account.utils';
import { EvmDappUtils } from 'src/popup/evm/utils/evm-dapp.utils';
import {
  getHostnameFromUrl,
  getOriginFromUrl,
} from 'src/utils/browser-origin.utils';
import { I18nUtils } from 'src/utils/i18n.utils';

const getActiveTab = () =>
  new Promise<chrome.tabs.Tab | undefined>((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs?.[0]);
    });
  });

const EvmDappStatus = ({
  activeAccount,
  accounts,
  navigateTo,
}: PropsFromRedux) => {
  const [dapp, setDapp] = useState<chrome.tabs.Tab>();
  const [status, setStatus] = useState<DappStatusEnum>(
    DappStatusEnum.DISCONNECTED,
  );
  const [showDetail, setShowDetail] = useState(false);
  const [connectedWallets, setConnectedWallets] = useState<string[]>([]);

  useEffect(() => {
    init();
  }, []);

  useEffect(() => {
    onAddressLoaded();
  }, [activeAccount.address, dapp]);

  const init = async () => {
    chrome.tabs.onActivated.addListener(async () => {
      const activeTab = await getActiveTab();
      if (activeTab?.url && activeTab.url.length > 0) setDapp(activeTab);
    });
    const activeTab = await getActiveTab();
    if (activeTab?.url && activeTab.url.length > 0) setDapp(activeTab);
  };

  const getCurrentOrigin = () => getOriginFromUrl(dapp?.url);

  const onAddressLoaded = async () => {
    const origin = getCurrentOrigin();
    if (!origin || !activeAccount.address.length) {
      return;
    }

    const normalizedActiveAddress = activeAccount.address.toLowerCase();
    const connectedOriginWallets =
      await EvmWalletUtils.getConnectedWallets(origin);

    setConnectedWallets(connectedOriginWallets);
    if (connectedOriginWallets.includes(normalizedActiveAddress)) {
      setStatus(DappStatusEnum.SELECTED);
    } else if (connectedOriginWallets.length) {
      setStatus(DappStatusEnum.CONNECTED);
    } else {
      setStatus(DappStatusEnum.DISCONNECTED);
    }
  };

  const connectedAccounts = accounts.filter((account) =>
    connectedWallets.includes(account.wallet.address.toLowerCase()),
  );
  const unconnectedAccounts = accounts.filter(
    (account) =>
      !connectedWallets.includes(account.wallet.address.toLowerCase()),
  );

  if (!dapp?.url) return null;

  const dappHostname = getHostnameFromUrl(dapp.url);
  const dappOrigin = getCurrentOrigin();
  const dappName = dappHostname || dapp.url;
  const fallbackDappIconUrl = dappHostname
    ? EvmDappUtils.getEvmDappFaviconUrl(dappHostname)
    : undefined;

  const handleDappIconError = (
    event: React.SyntheticEvent<HTMLImageElement>,
  ) => {
    if (
      fallbackDappIconUrl &&
      event.currentTarget.src !== fallbackDappIconUrl
    ) {
      event.currentTarget.src = fallbackDappIconUrl;
      return;
    }
    event.currentTarget.style.display = 'none';
  };

  return (
    <div className="dapp-status-wrapper">
      <DappStatusComponent
        imageUrl={dapp?.favIconUrl}
        fallbackImageUrl={fallbackDappIconUrl}
        onClick={() => setShowDetail(true)}
        status={status}
        ariaLabel={I18nUtils.getMessage(
          'popup_html_evm_dapp_status_open_details',
          [dappName],
        )}
      />
      {showDetail && (
        <PopupContainer
          className="dapp-status-details"
          aria-labelledby="evm-dapp-status-title"
          onClickOutside={() => setShowDetail(false)}>
          <div className="dapp-status-details-wrapper">
            <div className="popup-title">
              {(dapp?.favIconUrl || fallbackDappIconUrl) && (
                <SafeImage
                  src={dapp?.favIconUrl || fallbackDappIconUrl}
                  onError={handleDappIconError}
                />
              )}
              <div className="domain" id="evm-dapp-status-title">
                {dappHostname}
              </div>
              <SVGIcon
                icon={SVGIcons.TOP_BAR_CLOSE_BTN}
                className="dapp-status-close-icon"
                onClick={() => setShowDetail(false)}
                ariaLabel={I18nUtils.getMessage('popup_html_close')}
              />
            </div>
            <div className="caption">
              {I18nUtils.getMessage('popup_html_evm_dapp_status_caption')}
            </div>
            {LegacyWalletSettingsUtils.isSiteOrigin(dappOrigin) && <LegacyWalletSiteChoice key={dappOrigin} origin={dappOrigin} />}
            <div className="accounts-section">
              {connectedAccounts.length ? (
                <div className="account-section-title">
                  {I18nUtils.getMessage(
                    'popup_html_evm_dapp_status_connected_accounts',
                  )}
                </div>
              ) : null}
              {connectedAccounts.map((account) => (
                <div
                  className="account-section-item"
                  key={`connected-${account.wallet.address}`}>
                  <EvmAccountDisplayComponent
                    account={account}
                    activeAccount={activeAccount}
                    status={
                      account.wallet.address === activeAccount.address
                        ? DappStatusEnum.SELECTED
                        : DappStatusEnum.CONNECTED
                    }
                    fullName
                  />
                  <SVGIcon
                    icon={SVGIcons.GLOBAL_ERROR}
                    className="account-section-icon"
                    ariaLabel={I18nUtils.getMessage(
                      'popup_html_evm_dapp_status_disconnect_account',
                      [EvmAccountUtils.getAccountFullname(account)],
                    )}
                    onClick={async () => {
                      const origin = getCurrentOrigin();
                      if (!origin) return;

                      await setAccountsForOrigin(
                        origin,
                        connectedWallets.filter(
                          (address) =>
                            address !== account.wallet.address.toLowerCase(),
                        ),
                      );
                      onAddressLoaded();
                    }}
                  />
                </div>
              ))}
              {unconnectedAccounts.length ? (
                <div className="account-section-title">
                  {I18nUtils.getMessage(
                    'popup_html_evm_dapp_status_other_accounts',
                  )}
                </div>
              ) : null}
              {unconnectedAccounts.map((account) => (
                <div
                  className="account-section-item"
                  key={`unconnected-${account.wallet.address}`}>
                  <EvmAccountDisplayComponent
                    account={account}
                    activeAccount={activeAccount}
                    status={DappStatusEnum.DISCONNECTED}
                    fullName
                  />
                  <SVGIcon
                    icon={SVGIcons.GLOBAL_ADD_CIRCLE}
                    className="account-section-icon"
                    ariaLabel={I18nUtils.getMessage(
                      'popup_html_evm_dapp_status_connect_account',
                      [EvmAccountUtils.getAccountFullname(account)],
                    )}
                    onClick={async () => {
                      const origin = getCurrentOrigin();
                      if (!origin) return;

                      await setAccountsForOrigin(origin, [
                        ...connectedWallets,
                        account.wallet.address,
                      ]);
                      onAddressLoaded();
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="dapp-status-details-footer">
              <button
                type="button"
                className="dapp-status-show-all-connected"
                data-testid="evm-dapp-status-show-all-connected"
                onClick={() => {
                  setShowDetail(false);
                  navigateTo(EvmScreen.EVM_DAPPS_CONNECTIONS);
                }}>
                {I18nUtils.getMessage(
                  'popup_html_evm_dapp_status_show_all_connected',
                )}
              </button>
              {connectedAccounts.length > 0 && (
                <ButtonComponent
                  type={ButtonType.IMPORTANT}
                  height="small"
                  label="popup_html_evm_dapp_status_disconnect_all"
                  onClick={async () => {
                    const origin = getCurrentOrigin();
                    if (!origin) return;

                    await setAccountsForOrigin(origin, []);
                    onAddressLoaded();
                  }}
                />
              )}
            </div>
          </div>
        </PopupContainer>
      )}
    </div>
  );
};

const connector = connect(
  (state: RootState) => {
    return {
      activeAccount: state.evm.activeAccount,
      accounts: state.evm.accounts,
    };
  },
  { navigateTo },
);

type PropsFromRedux = ConnectedProps<typeof connector>;

export const EvmDappStatusComponent = connector(EvmDappStatus);
