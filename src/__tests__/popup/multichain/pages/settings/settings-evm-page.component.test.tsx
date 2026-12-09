import {
  DEFAULT_EVM_SETTINGS,
  EvmSettingsUtils,
} from '@popup/evm/utils/evm-settings.utils';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';
import { SettingsEvmPageComponent } from '@popup/multichain/pages/settings/settings-evm-page.component';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import '@testing-library/jest-dom';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { customRender } from 'src/__tests__/utils-for-testing/setups/render';
import { LegacyWalletSiteChoice } from 'src/popup/evm/pages/home/evm-dapp-status/legacy-wallet-site-choice.component';
import LocalStorageUtils from 'src/utils/localStorage.utils';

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

it('puts security first and clears preferences from individual website cards', async () => {
  const firstSite = 'https://example.test';
  const secondSite = 'https://wallet.test';
  const logo = `${firstSite}/favicon.png`;
  jest
    .spyOn(EvmSettingsUtils, 'getSettings')
    .mockResolvedValue(DEFAULT_EVM_SETTINGS);
  const getLogos = jest
    .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
    .mockResolvedValue({ 'example.test': logo });
  jest
    .spyOn(LegacyWalletSettingsUtils, 'getSiteChoices')
    .mockResolvedValueOnce({ [secondSite]: 'io.rabby', [firstSite]: 'keychain' })
    .mockResolvedValue({ [secondSite]: 'io.rabby' });
  const clearChoice = jest
    .spyOn(LegacyWalletSettingsUtils, 'requestSiteChoice')
    .mockResolvedValue();
  customRender(<SettingsEvmPageComponent />);

  const websiteList = await screen.findByRole('list');
  expect(
    screen.getAllByRole('heading', { level: 2 }).map(
      (title) => title.textContent,
    ),
  ).toEqual(['Security', 'Provider compatibility']);
  expect(getLogos).toHaveBeenCalledWith(LocalStorageKeyEnum.EVM_DAPPS_LOGO);

  const [firstCard, secondCard] = within(websiteList).getAllByRole('listitem');
  expect(firstCard).toHaveClass('evm-dapp-card');
  expect(firstCard).toHaveTextContent(firstSite);
  expect(firstCard).toHaveTextContent('Hive Keychain');
  await waitFor(() =>
    expect(firstCard.querySelector('img')).toHaveAttribute('src', logo),
  );
  expect(secondCard).toHaveTextContent(secondSite);
  expect(secondCard).toHaveTextContent('io.rabby');

  const clearFirstSite = within(firstCard).getByRole('button', {
    name: 'Clear wallet preference',
  });
  expect(clearFirstSite).toHaveAccessibleDescription(firstSite);
  fireEvent.click(clearFirstSite);
  await waitFor(() => expect(firstCard).not.toBeInTheDocument());
  expect(clearChoice).toHaveBeenCalledWith(firstSite, null);
  expect(secondCard).toBeInTheDocument();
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
