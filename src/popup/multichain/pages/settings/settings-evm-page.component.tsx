import { EvmSettings } from '@popup/evm/interfaces/evm-settings.interface';
import {
  KEYCHAIN_LEGACY_WALLET_ID,
  LegacyWalletMode,
} from '@interfaces/legacy-wallet.interface';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import { setTitleContainerProperties } from '@popup/multichain/actions/title-container.actions';
import { RootState } from '@popup/multichain/store';
import React, { useEffect, useState } from 'react';
import { connect, ConnectedProps } from 'react-redux';
import ButtonComponent from 'src/common-ui/button/button.component';
import { CheckboxPanelComponent } from 'src/common-ui/checkbox/checkbox-panel/checkbox-panel.component';
import { ComplexeCustomSelect } from 'src/common-ui/custom-select/custom-select.component';
import { ArrayUtils } from 'src/utils/array.utils';

import { I18nUtils } from 'src/utils/i18n.utils';

const LEGACY_WALLET_MODES: { value: LegacyWalletMode; label: string }[] = [
  { value: 'ask', label: 'evm_legacy_wallet_ask' },
  {
    value: 'prefer-keychain',
    label: 'evm_provider_compatibility_prefer_title',
  },
  { value: 'browser-default', label: 'evm_legacy_wallet_browser_default' },
];

const SettingsEvmPage = ({ setTitleContainerProperties }: PropsFromRedux) => {
  const [evmSettings, setEvmSettings] = useState<EvmSettings>();
  const [displaySaveButton, setDisplaySaveButton] = useState(false);
  const [modeChanged, setModeChanged] = useState(false);
  const [siteChoices, setSiteChoices] = useState<Record<string, string>>({});
  const [siteSaveFailed, setSiteSaveFailed] = useState(false);

  useEffect(() => {
    setTitleContainerProperties({
      title: 'evm_settings',
      isBackButtonEnabled: true,
      isCloseButtonDisabled: false,
    });
    init();
  }, []);

  const init = async () => {
    const [settings, choices] = await Promise.all([
      EvmSettingsUtils.getSettings(),
      LegacyWalletSettingsUtils.getSiteChoices(),
    ]);
    setEvmSettings(settings);
    setSiteChoices(choices);
  };

  const updateField = (key: string, value: boolean) => {
    if (!evmSettings) return;
    const newSettings: EvmSettings = ArrayUtils.getSetDescendantProp(
      { ...evmSettings },
      key,
      value,
    );
    setEvmSettings(newSettings);
    setDisplaySaveButton(true);
  };

  const save = async () => {
    if (!evmSettings) return;
    const current = await EvmSettingsUtils.getSettings();
    await EvmSettingsUtils.saveSettings({
      ...current,
      smartContracts: evmSettings.smartContracts,
      providerCompatibility: modeChanged
        ? evmSettings.providerCompatibility
        : current.providerCompatibility,
    });
    setDisplaySaveButton(false);
    setModeChanged(false);
  };

  const clearSiteChoice = async (origin: string) => {
    setSiteSaveFailed(false);
    try {
      await LegacyWalletSettingsUtils.requestSiteChoice(origin, null);
      setSiteChoices(await LegacyWalletSettingsUtils.getSiteChoices());
    } catch {
      setSiteSaveFailed(true);
    }
  };

  const legacyWalletOptions = LEGACY_WALLET_MODES.map(({ value, label }) => ({
    value,
    label: I18nUtils.getMessage(label),
  }));
  const selectedLegacyWalletMode =
    legacyWalletOptions.find(
      ({ value }) =>
        value === evmSettings?.providerCompatibility.legacyWalletMode,
    ) ?? legacyWalletOptions[0];

  return (
    <div className="settings-evm-page" data-testid="SETTINGS_EVM-page">
      {evmSettings && (
        <div className="fields">
          <div className="settings-section advanced-settings-section">
            <div className="section-title">
              {I18nUtils.getMessage('evm_menu_provider_compatibility')}
            </div>
            <div className="provider-note warning-note">
              {I18nUtils.getMessage('evm_provider_compatibility_warning')}
            </div>
            <div className="provider-note reload-note">
              {I18nUtils.getMessage('evm_provider_compatibility_reload_note')}
            </div>
            <div className="section-fields">
              <ComplexeCustomSelect
                ariaLabel={I18nUtils.getMessage(
                  'evm_menu_provider_compatibility',
                )}
                options={legacyWalletOptions}
                selectedItem={selectedLegacyWalletMode}
                background="white"
                selectHandleDataTestId="evm-legacy-wallet-mode-select"
                setSelectedItem={({ value }) => {
                  if (value === selectedLegacyWalletMode.value) return;
                  setEvmSettings({
                    ...evmSettings,
                    providerCompatibility: {
                      legacyWalletMode: value,
                    },
                  });
                  setModeChanged(true);
                  setDisplaySaveButton(true);
                }}
              />
            </div>
            {Object.keys(siteChoices).length > 0 && (
              <div className="section-fields">
                <div className="section-title">
                  {I18nUtils.getMessage('evm_legacy_wallet_saved_sites')}
                </div>
                {Object.entries(siteChoices)
                  .sort()
                  .map(([origin, walletId]) => (
                    <div key={origin}>
                      <p>
                        {origin} ·{' '}
                        {walletId === KEYCHAIN_LEGACY_WALLET_ID
                          ? 'Hive Keychain'
                          : walletId}
                      </p>
                      <ButtonComponent
                        label="evm_legacy_wallet_clear_site"
                        onClick={() => clearSiteChoice(origin)}
                      />
                    </div>
                  ))}
              </div>
            )}
            {siteSaveFailed && (
              <p role="alert">
                {I18nUtils.getMessage('evm_legacy_wallet_save_failed')}
              </p>
            )}
          </div>
          <div className="settings-section advanced-settings-section">
            <div className="section-title">
              {I18nUtils.getMessage('evm_menu_security')}
            </div>
            <div className="section-fields">
              <CheckboxPanelComponent
                title="evm_menu_advanced_smart_contracts_display_spam_title"
                hint="evm_menu_advanced_smart_contracts_display_spam_hint"
                checked={evmSettings.smartContracts.displayPossibleSpam}
                onChange={(value) =>
                  updateField('smartContracts.displayPossibleSpam', value)
                }
              />
              <CheckboxPanelComponent
                title="evm_menu_advanced_smart_contracts_display_non_verified_title"
                hint="evm_menu_advanced_smart_contracts_display_non_verified_hint"
                checked={evmSettings.smartContracts.displayNonVerifiedContracts}
                onChange={(value) =>
                  updateField(
                    'smartContracts.displayNonVerifiedContracts',
                    value,
                  )
                }
              />
            </div>
          </div>
        </div>
      )}
      {displaySaveButton && (
        <ButtonComponent
          dataTestId="button-save"
          label="popup_html_save"
          onClick={save}
        />
      )}
    </div>
  );
};

const connector = connect((state: RootState) => ({}), {
  setTitleContainerProperties,
});

type PropsFromRedux = ConnectedProps<typeof connector>;

export const SettingsEvmPageComponent = connector(SettingsEvmPage);
