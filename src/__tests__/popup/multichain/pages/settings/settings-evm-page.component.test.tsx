import {
  DEFAULT_EVM_SETTINGS,
  EvmSettingsUtils,
} from '@popup/evm/utils/evm-settings.utils';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import { SettingsEvmPageComponent } from '@popup/multichain/pages/settings/settings-evm-page.component';
import '@testing-library/jest-dom';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { customRender } from 'src/__tests__/utils-for-testing/setups/render';
import { LegacyWalletSiteChoice } from 'src/popup/evm/pages/home/evm-dapp-status/legacy-wallet-site-choice.component';

afterEach(() => jest.restoreAllMocks());

it('selects and saves the global compatibility mode through the shared dropdown', async () => {
  jest
    .spyOn(EvmSettingsUtils, 'getSettings')
    .mockResolvedValue(DEFAULT_EVM_SETTINGS);
  const saveSettings = jest
    .spyOn(EvmSettingsUtils, 'saveSettings')
    .mockResolvedValue();
  jest.spyOn(LegacyWalletSettingsUtils, 'getSiteChoices').mockResolvedValue({});
  customRender(<SettingsEvmPageComponent />);

  fireEvent.click(await screen.findByTestId('evm-legacy-wallet-mode-select'));
  fireEvent.click(
    await screen.findByTestId('custom-select-item-prefer-keychain'),
  );
  expect(saveSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-save'));

  await waitFor(() =>
    expect(saveSettings).toHaveBeenCalledWith({
      ...DEFAULT_EVM_SETTINGS,
      providerCompatibility: { legacyWalletMode: 'prefer-keychain' },
    }),
  );
});

it('returns a saved site choice to the global setting through the shared dropdown', async () => {
  const origin = 'https://example.test';
  jest
    .spyOn(LegacyWalletSettingsUtils, 'getSiteChoices')
    .mockResolvedValue({ [origin]: 'io.rabby' });
  const saveChoice = jest
    .spyOn(LegacyWalletSettingsUtils, 'requestSiteChoice')
    .mockResolvedValue();
  customRender(<LegacyWalletSiteChoice origin={origin} />);

  expect(await screen.findByText('io.rabby')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('evm-legacy-wallet-site-select'));
  fireEvent.click(
    await screen.findByRole('option', { name: 'Use global setting' }),
  );

  await waitFor(() => expect(saveChoice).toHaveBeenCalledWith(origin, null));
  await waitFor(() => expect(screen.queryByText('io.rabby')).toBeNull());
});
