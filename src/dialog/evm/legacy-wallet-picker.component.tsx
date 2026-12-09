import {
  LEGACY_WALLET_DIALOG_PORT,
  LegacyWalletCandidate,
} from '@interfaces/legacy-wallet.interface';
import React, { useEffect, useRef, useState } from 'react';
import { Theme } from '@popup/theme.context';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import ButtonComponent, {
  ButtonType,
} from 'src/common-ui/button/button.component';
import CheckboxComponent from 'src/common-ui/checkbox/checkbox/checkbox.component';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { SelectionCardComponent } from 'src/common-ui/selection-card/selection-card.component';
import { I18nUtils } from 'src/utils/i18n.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

interface Props {
  pickerId: string;
}

export const LegacyWalletPicker = ({ pickerId }: Props) => {
  const port = useRef<chrome.runtime.Port>();
  const [pick, setPick] = useState<{
    origin: string;
    candidates: LegacyWalletCandidate[];
  }>();
  const [selectedId, setSelectedId] = useState(0);
  const [remember, setRemember] = useState(false);
  const [prefer, setPrefer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [theme, setTheme] = useState(Theme.LIGHT);

  useEffect(() => {
    const connection = chrome.runtime.connect({
      name: `${LEGACY_WALLET_DIALOG_PORT}${pickerId}`,
    });
    void LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.ACTIVE_THEME,
    ).then((value) => {
      if (value === Theme.DARK) setTheme(value);
    });
    port.current = connection;
    connection.onMessage.addListener(setPick);
    connection.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      window.close();
    });
    return () => connection.disconnect();
  }, [pickerId]);

  const selected = pick?.candidates.find(({ id }) => id === selectedId);
  const selectWallet = (id: number) => {
    if (selectedId === id) return;
    setSelectedId(id);
    setRemember(false);
    setPrefer(false);
  };
  const onConfirm = () => {
    if (!selected || submitting) return;
    setSubmitting(true);
    port.current?.postMessage({
      id: selected.id,
      remember,
      prefer: selected.id === 0 && prefer,
    });
  };

  if (!pick) return null;
  return (
    <main
      className={`theme ${theme} legacy-wallet-picker`}
      aria-labelledby="legacy-wallet-picker-title"
    >
      <header>
        <h1 id="legacy-wallet-picker-title">
          {I18nUtils.getMessage('evm_legacy_wallet_picker_title')}
        </h1>
        <p>{pick.origin}</p>
      </header>
      <div className="legacy-wallet-picker-content">
        <div
          className="legacy-wallet-picker-cards"
          role="group"
          aria-label={I18nUtils.getMessage('evm_legacy_wallet_picker_wallets')}
        >
          {pick.candidates
            .filter(({ name, isBrowserDefault }) => name || isBrowserDefault)
            .map((candidate) => (
              <SelectionCardComponent
                key={candidate.id}
                label={
                  candidate.name ??
                  I18nUtils.getMessage('evm_legacy_wallet_browser_default')
                }
                icon={
                  candidate.id === 0
                    ? SVGIcons.KEYCHAIN_LOGO_ROUND
                    : SVGIcons.RESOURCE_ITEM_WALLET
                }
                inlineIcon={candidate.id === 0 ? undefined : candidate.icon}
                className={
                  candidate.id === 0 ? undefined : 'browser-wallet-card'
                }
                selected={selectedId === candidate.id}
                disabled={submitting}
                onSelect={() => selectWallet(candidate.id)}
              />
            ))}
        </div>
        {selected?.walletId && (
          <div className="legacy-wallet-picker-preferences">
            <CheckboxComponent
              title="evm_legacy_wallet_remember"
              dataTestId="legacy-wallet-remember"
              checked={remember}
              disabled={submitting}
              onChange={setRemember}
            />
            {selected.id === 0 && (
              <div>
                <CheckboxComponent
                  title="evm_legacy_wallet_always_prefer"
                  dataTestId="legacy-wallet-prefer"
                  ariaDescribedBy="legacy-wallet-prefer-hint"
                  checked={prefer}
                  disabled={submitting}
                  onChange={setPrefer}
                />
                <p id="legacy-wallet-prefer-hint">
                  {I18nUtils.getMessage('evm_legacy_wallet_always_prefer_hint')}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
      <footer className="legacy-wallet-picker-actions">
        <ButtonComponent
          label="dialog_cancel"
          type={ButtonType.ALTERNATIVE}
          onClick={() => port.current?.postMessage({ id: null })}
          disabled={submitting}
        />
        <ButtonComponent
          label="popup_html_confirm"
          onClick={onConfirm}
          disabled={!selected || submitting}
        />
      </footer>
    </main>
  );
};
