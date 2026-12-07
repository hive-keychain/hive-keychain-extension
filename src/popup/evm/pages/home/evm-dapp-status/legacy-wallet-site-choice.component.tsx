import { KEYCHAIN_LEGACY_WALLET_ID } from '@interfaces/legacy-wallet.interface';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import React, { useEffect, useState } from 'react';
import ButtonComponent from 'src/common-ui/button/button.component';
import { I18nUtils } from 'src/utils/i18n.utils';

export const LegacyWalletSiteChoice = ({ origin }: { origin: string }) => {
  const [walletId, setWalletId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void LegacyWalletSettingsUtils.getSiteChoices().then((choices) => {
      if (current) setWalletId(choices[origin]);
    });
    return () => {
      current = false;
    };
  }, [origin]);

  const saveChoice = async (nextWalletId: string | null) => {
    setSaving(true);
    setSaveFailed(false);
    try {
      await LegacyWalletSettingsUtils.requestSiteChoice(origin, nextWalletId);
      setWalletId(nextWalletId ?? undefined);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="accounts-section">
      <div className="account-section-title">
        {I18nUtils.getMessage('evm_menu_provider_compatibility')}
      </div>
      {walletId && (
        <p>
          {walletId === KEYCHAIN_LEGACY_WALLET_ID ? 'Hive Keychain' : walletId}
        </p>
      )}
      {walletId !== KEYCHAIN_LEGACY_WALLET_ID && (
        <ButtonComponent
          label="evm_legacy_wallet_use_keychain_here"
          disabled={saving}
          onClick={() => saveChoice(KEYCHAIN_LEGACY_WALLET_ID)}
        />
      )}
      {walletId && (
        <ButtonComponent
          label="evm_legacy_wallet_clear_site"
          disabled={saving}
          onClick={() => saveChoice(null)}
        />
      )}
      <p>{I18nUtils.getMessage('evm_legacy_wallet_site_hint')}</p>
      {saveFailed && (
        <p role="alert">
          {I18nUtils.getMessage('evm_legacy_wallet_save_failed')}
        </p>
      )}
    </div>
  );
};
