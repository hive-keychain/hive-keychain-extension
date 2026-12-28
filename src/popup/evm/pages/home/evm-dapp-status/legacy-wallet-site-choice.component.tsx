import { KEYCHAIN_LEGACY_WALLET_ID } from '@interfaces/legacy-wallet.interface';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import React, { useEffect, useState } from 'react';
import { ComplexeCustomSelect } from 'src/common-ui/custom-select/custom-select.component';
import { I18nUtils } from 'src/utils/i18n.utils';

export const LegacyWalletSiteChoice = ({ origin }: { origin: string }) => {
  const [walletId, setWalletId] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void LegacyWalletSettingsUtils.getSiteChoices().then((choices) => {
      if (!current) return;
      setWalletId(choices[origin]);
      setLoaded(true);
    });
    return () => {
      current = false;
    };
  }, [origin]);

  const saveChoice = async (nextWalletId: string | null) => {
    if (saving || nextWalletId === (walletId ?? null)) return;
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

  const options = [
    {
      value: '',
      label: I18nUtils.getMessage('evm_legacy_wallet_use_global_setting'),
    },
    { value: KEYCHAIN_LEGACY_WALLET_ID, label: 'Hive Keychain' },
    ...(walletId && walletId !== KEYCHAIN_LEGACY_WALLET_ID
      ? [{ value: walletId, label: walletId }]
      : []),
  ];
  const selectedItem =
    options.find(({ value }) => value === walletId) ?? options[0];
  const title = I18nUtils.getMessage('evm_menu_provider_compatibility');

  return (
    <div className="legacy-wallet-site-choice" aria-busy={saving}>
      <div className="account-section-title">{title}</div>
      {loaded && (
        <ComplexeCustomSelect
          ariaLabel={title}
          options={options}
          selectedItem={selectedItem}
          background="white"
          selectHandleDataTestId="evm-legacy-wallet-site-select"
          setSelectedItem={({ value }) => void saveChoice(value || null)}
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
