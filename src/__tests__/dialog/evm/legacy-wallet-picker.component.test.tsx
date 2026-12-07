import { LegacyWalletPicker } from '@dialog/evm/legacy-wallet-picker.component';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import LocalStorageUtils from 'src/utils/localStorage.utils';

jest.mock('src/utils/i18n.utils', () => ({
  I18nUtils: { getMessage: (key: string) => key },
}));

const setupPickerDialog = () => {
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
        { id: 1, name: 'Rabby', walletId: 'io.rabby' },
      ],
    }),
  );
  return connection;
};

afterEach(() => jest.restoreAllMocks());

it('only shows an unchecked global preference with the settings hint for Keychain', () => {
  const connection = setupPickerDialog();
  fireEvent.click(screen.getByLabelText('Rabby'));
  expect(screen.queryByLabelText('evm_legacy_wallet_always_prefer')).toBeNull();
  fireEvent.click(screen.getByLabelText('Hive Keychain'));
  const preference = screen.getByLabelText('evm_legacy_wallet_always_prefer');
  expect(preference).not.toBeChecked();
  expect(
    screen.getByText('evm_legacy_wallet_always_prefer_hint'),
  ).toBeInTheDocument();
  fireEvent.click(preference);
  fireEvent.click(screen.getByRole('button', { name: 'popup_html_confirm' }));
  expect(connection.postMessage).toHaveBeenCalledWith({
    id: 0,
    prefer: true,
    remember: false,
  });
});

it('sends only cancellation when the user cancels after checking both options', () => {
  const connection = setupPickerDialog();
  fireEvent.click(screen.getByLabelText('Hive Keychain'));
  fireEvent.click(screen.getByLabelText('evm_legacy_wallet_always_prefer'));
  fireEvent.click(screen.getByLabelText('evm_legacy_wallet_remember'));
  fireEvent.click(screen.getByRole('button', { name: 'dialog_cancel' }));
  expect(connection.postMessage.mock.calls).toEqual([[{ id: null }]]);
});
