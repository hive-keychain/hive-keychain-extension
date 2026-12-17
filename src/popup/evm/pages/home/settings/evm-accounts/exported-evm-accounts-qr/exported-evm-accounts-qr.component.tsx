import { EvmScreen } from '@popup/evm/reference-data/evm-screen.enum';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { buildEvmAccountQrExportUrls } from '@popup/evm/utils/evm-account-qr-export.utils';
import { navigateTo } from '@popup/multichain/actions/navigation.actions';
import { setTitleContainerProperties } from '@popup/multichain/actions/title-container.actions';
import { RootState } from '@popup/multichain/store';
import React, { useEffect, useState } from 'react';
import QRCode from 'react-qr-code';
import { ConnectedProps, connect } from 'react-redux';
import ButtonComponent, {
  ButtonType,
} from 'src/common-ui/button/button.component';
import { CheckboxPanelComponent } from 'src/common-ui/checkbox/checkbox-panel/checkbox-panel.component';
import { I18nUtils } from 'src/utils/i18n.utils';
import './exported-evm-accounts-qr.component.scss';

const ExportedEvmAccountsQR = ({
  setTitleContainerProperties,
  mk,
  navigateTo,
}: PropsFromRedux) => {
  const [qrPages, setQrPages] = useState<string[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [check1, setCheck1] = useState(false);
  const [check2, setCheck2] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setTitleContainerProperties({
      title: 'evm_exported_accounts_QR',
      isBackButtonEnabled: true,
    });
    void loadExportPages();
  }, []);

  const loadExportPages = async () => {
    if (!mk) {
      setLoadError(true);
      return;
    }
    try {
      const sources = await EvmWalletUtils.getAccountsFromLocalStorage(mk);
      const pages = buildEvmAccountQrExportUrls(sources);
      setQrPages(pages);
      setLoadError(pages.length === 0);
    } catch {
      setLoadError(true);
    }
  };

  const moveNext = () => {
    setPageIndex((index) => Math.min(index + 1, qrPages.length - 1));
  };

  const movePrevious = () => {
    setPageIndex((index) => Math.max(index - 1, 0));
  };

  return (
    <div
      data-testid={`${EvmScreen.EVM_EXPORT_ACCOUNTS_QR}-page`}
      className="settings-exported-evm-accounts-qr">
      {loadError && (
        <div className="qr-exported-item">
          {I18nUtils.getMessage('evm_exported_accounts_QR_empty')}
        </div>
      )}
      {!loadError && qrPages.length > 0 && (
        <div className="qr-exported-item">
          <div className="qr-code-disclaimer">
            <div>
              {I18nUtils.getMessage('popup_html_qr_exported_set_disclaimer1') +
                ' '}
            </div>
            <div className="red">
              {I18nUtils.getMessage('popup_html_qr_disclaimer2')}
            </div>
            <div>{I18nUtils.getMessage('popup_html_qr_disclaimer3')}</div>
          </div>
          {!showQR ? (
            <div>
              <CheckboxPanelComponent
                text="popup_html_qr_exported_check1"
                onChange={setCheck1}
                checked={check1}
              />
              <CheckboxPanelComponent
                text="popup_html_qr_exported_check2"
                onChange={setCheck2}
                checked={check2}
              />
              <div className="submit-button-container">
                <ButtonComponent
                  label="popup_html_qr_exported_show_button"
                  onClick={() => {
                    if (check1 && check2) {
                      setShowQR(true);
                    }
                  }}
                  type={ButtonType.IMPORTANT}
                />
              </div>
            </div>
          ) : (
            <div>
              <div className="qr-code-container">
                <div>
                  {I18nUtils.getMessage('evm_exported_accounts_QR_page', [
                    String(pageIndex + 1),
                    String(qrPages.length),
                  ])}
                </div>
                <QRCode
                  data-testid="evm-export-qrcode"
                  className="qrcode"
                  size={300}
                  value={qrPages[pageIndex]}
                  bgColor="var(--qrcode-background-color)"
                  fgColor="var(--qrcode-foreground-color)"
                />
              </div>
              {qrPages.length > 1 && (
                <div className="buttons-container">
                  <ButtonComponent
                    label="popup_html_whats_new_previous"
                    onClick={movePrevious}
                    type={ButtonType.ALTERNATIVE}
                    additionalClass={`button-export-accounts-qr ${
                      pageIndex === 0 ? 'hidden' : ''
                    }`}
                  />
                  <ButtonComponent
                    label="popup_html_whats_new_next"
                    onClick={moveNext}
                    additionalClass={`button-export-accounts-qr ${
                      pageIndex === qrPages.length - 1 ? 'hidden' : ''
                    }`}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <div className="submit-button-container">
        <ButtonComponent
          label="popup_html_close"
          onClick={() => navigateTo(EvmScreen.EVM_ACCOUNTS_SETTINGS, true)}
          type={ButtonType.ALTERNATIVE}
        />
      </div>
    </div>
  );
};

const mapStateToProps = (state: RootState) => ({
  mk: state.mk,
});

const connector = connect(mapStateToProps, {
  setTitleContainerProperties,
  navigateTo,
});
type PropsFromRedux = ConnectedProps<typeof connector>;

export const ExportedEvmAccountsQRComponent = connector(ExportedEvmAccountsQR);
