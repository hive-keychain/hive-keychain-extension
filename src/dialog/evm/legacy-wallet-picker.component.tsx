import {
  LEGACY_WALLET_DIALOG_PORT,
  LegacyWalletCandidate,
} from '@interfaces/legacy-wallet.interface';
import React, { useEffect, useRef, useState } from 'react';
import { Theme } from '@popup/theme.context';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import ButtonComponent from 'src/common-ui/button/button.component';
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
  const [selectedId, setSelectedId] = useState<number>();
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
    <main className={`theme ${theme} legacy-wallet-picker`}>
      <h1>{I18nUtils.getMessage('evm_legacy_wallet_picker_title')}</h1>
      <p>{pick.origin}</p>
      <fieldset disabled={submitting}>
        <legend>
          {I18nUtils.getMessage('evm_legacy_wallet_picker_wallets')}
        </legend>
        {pick.candidates.map((candidate) => (
          <label key={candidate.id}>
            <input
              type="radio"
              name="legacy-wallet"
              checked={selectedId === candidate.id}
              onChange={() => {
                setSelectedId(candidate.id);
                setRemember(false);
                setPrefer(false);
              }}
            />
            {candidate.name ??
              I18nUtils.getMessage('evm_legacy_wallet_picker_unknown', [
                String(candidate.id),
              ])}
          </label>
        ))}
      </fieldset>
      {selected?.walletId && (
        <label>
          <input
            type="checkbox"
            checked={remember}
            disabled={submitting}
            onChange={(event) => setRemember(event.target.checked)}
          />
          {I18nUtils.getMessage('evm_legacy_wallet_remember')}
        </label>
      )}
      {selected?.id === 0 && (
        <div>
          <label>
            <input
              type="checkbox"
              checked={prefer}
              disabled={submitting}
              aria-describedby="legacy-wallet-prefer-hint"
              onChange={(event) => setPrefer(event.target.checked)}
            />
            {I18nUtils.getMessage('evm_legacy_wallet_always_prefer')}
          </label>
          <p id="legacy-wallet-prefer-hint">
            {I18nUtils.getMessage('evm_legacy_wallet_always_prefer_hint')}
          </p>
        </div>
      )}
      <div className="legacy-wallet-picker-actions">
        <ButtonComponent
          label="dialog_cancel"
          onClick={() => port.current?.postMessage({ id: null })}
          disabled={submitting}
        />
        <ButtonComponent
          label="popup_html_confirm"
          onClick={onConfirm}
          disabled={!selected || submitting}
        />
      </div>
    </main>
  );
};
