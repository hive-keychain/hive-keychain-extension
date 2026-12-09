import { LegacyWalletPicker } from '@dialog/evm/legacy-wallet-picker.component';
import type { LegacyWalletCandidate } from '@interfaces/legacy-wallet.interface';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import LocalStorageUtils from 'src/utils/localStorage.utils';

jest.mock('src/utils/i18n.utils', () => ({
  I18nUtils: { getMessage: (key: string) => key },
}));

const rabbyIcon =
  'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E';

const setupPickerDialog = (
  icon = rabbyIcon,
  alternatives: LegacyWalletCandidate[] = [
    { id: 1, name: 'Rabby', walletId: 'io.rabby', icon },
  ],
) => {
  const connection = {
    onMessage: { addListener: jest.fn() },
    onDisconnect: { addListener: jest.fn() },
    postMessage: jest.fn(),
    disconnect: jest.fn(),
  };
  chrome.runtime.connect = jest.fn().mockReturnValue(connection);
  jest
    .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
    .mockResolvedValue(undefined);
  render(<LegacyWalletPicker pickerId="test" />);
  act(() =>
    connection.onMessage.addListener.mock.calls[0][0]({
      origin: 'https://dapp.example',
      candidates: [
        { id: 0, name: 'Hive Keychain', walletId: 'keychain' },
        ...alternatives,
      ],
    }),
  );
  return connection;
};

afterEach(() => jest.restoreAllMocks());

it('labels the browser default and hides unidentified alternatives', () => {
  const connection = setupPickerDialog(undefined, [
    { id: 1, isBrowserDefault: true },
    { id: 2 },
  ]);
  const group = screen.getByRole('group');
  expect(group.querySelectorAll('button')).toHaveLength(2);
  fireEvent.click(
    screen.getByRole('button', { name: 'evm_legacy_wallet_browser_default' }),
  );
  expect(screen.queryByLabelText('evm_legacy_wallet_remember')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'popup_html_confirm' }));
  expect(connection.postMessage).toHaveBeenCalledWith({
    id: 1,
    remember: false,
    prefer: false,
  });
});

it('only shows an unchecked global preference with the settings hint for Keychain', () => {
  const connection = setupPickerDialog();
  const rabby = screen.getByRole('button', { name: 'Rabby' });
  const keychain = screen.getByRole('button', { name: 'Hive Keychain' });
  const confirm = screen.getByRole('button', { name: 'popup_html_confirm' });
  expect(confirm).toBeEnabled();
  expect(keychain).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(rabby);
  expect(rabby).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByLabelText('evm_legacy_wallet_always_prefer')).toBeNull();
  fireEvent.click(keychain);
  expect(keychain).toHaveClass('selection-card', 'selected');
  expect(keychain).toHaveAttribute('aria-pressed', 'true');
  expect(rabby).toHaveAttribute('aria-pressed', 'false');
  const preference = screen.getByLabelText('evm_legacy_wallet_always_prefer');
  expect(preference).not.toBeChecked();
  expect(
    screen.getByText('evm_legacy_wallet_always_prefer_hint'),
  ).toBeInTheDocument();
  fireEvent.click(preference);
  fireEvent.click(confirm);
  expect(connection.postMessage).toHaveBeenCalledWith({
    id: 0,
    prefer: true,
    remember: false,
  });
});

it('preselects Keychain without confirming or enabling either preference', () => {
  const connection = setupPickerDialog();
  expect(
    screen.getByRole('button', { name: 'Hive Keychain', pressed: true }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('evm_legacy_wallet_remember')).not.toBeChecked();
  expect(
    screen.getByLabelText('evm_legacy_wallet_always_prefer'),
  ).not.toBeChecked();
  expect(connection.postMessage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'popup_html_confirm' }));
  expect(connection.postMessage).toHaveBeenCalledWith({
    id: 0,
    remember: false,
    prefer: false,
  });
});

it('shows the wallet logo as an image and falls back when decoding fails', () => {
  setupPickerDialog();
  const rabby = screen.getByRole('button', { name: 'Rabby' });
  const logo = rabby.querySelector('img');
  expect(logo).toHaveAttribute('src', rabbyIcon);
  expect(logo).toHaveAttribute('alt', '');
  fireEvent.error(logo!);
  expect(rabby.querySelector('img')).toBeNull();
  expect(rabby.querySelector('.svg-icon')).toBeInTheDocument();
});

it('uses the generic icon for a network URL', () => {
  setupPickerDialog('https://example.test/wallet-logo.svg');
  const rabby = screen.getByRole('button', { name: 'Rabby' });
  expect(rabby.querySelector('img')).toBeNull();
  expect(rabby.querySelector('.svg-icon')).toBeInTheDocument();
});

it('sends only cancellation when the user cancels after checking both options', () => {
  const connection = setupPickerDialog();
  fireEvent.click(screen.getByRole('button', { name: 'Hive Keychain' }));
  fireEvent.click(screen.getByLabelText('evm_legacy_wallet_always_prefer'));
  fireEvent.click(screen.getByLabelText('evm_legacy_wallet_remember'));
  fireEvent.click(screen.getByRole('button', { name: 'dialog_cancel' }));
  expect(connection.postMessage.mock.calls).toEqual([[{ id: null }]]);
});
