import '@testing-library/jest-dom';
import { MultisigStep } from '@interfaces/multisig.interface';
import { KeychainKeyTypes } from 'hive-keychain-commons';
import { MultisigDialogCommand } from '@reference-data/dialog-message-key.enum';
import { act, screen, waitFor } from '@testing-library/react';
import LocalStorageUtils from 'src/utils/localStorage.utils';

import { I18nUtils } from 'src/utils/i18n.utils';

describe('multisig dialog', () => {
  const listeners: Array<
    (
      message: unknown,
      sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ) => void
  > = [];

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    listeners.length = 0;
    jest
      .spyOn(LocalStorageUtils, 'getMultipleValueFromLocalStorage')
      .mockResolvedValue({ ACTIVE_THEME: 'light' } as any);
    I18nUtils.getMessage = jest.fn((key: string) => key);
    (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue(undefined);
    jest
      .spyOn(chrome.runtime.onMessage, 'addListener')
      .mockImplementation((listener: any) => {
        listeners.push(listener);
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it('shows the signing key type on the accept/reject screen', async () => {
    await act(async () => {
      require('src/multisig/multisig-dialog');
    });

    await waitFor(() => {
      expect(listeners.length).toBeGreaterThan(0);
    });

    await act(async () => {
      listeners[0](
        {
          command: MultisigDialogCommand.MULTISIG_SEND_DATA_TO_POPUP,
          value: {
            multisigStep: MultisigStep.ACCEPT_REJECT_TRANSACTION,
            data: {
              username: 'bob',
              signer: {
                id: 1,
                publicKey: 'STMposting',
                encryptedTransaction: 'enc',
              },
              signatureRequest: {
                initiator: 'alice',
                keyType: KeychainKeyTypes.posting,
              },
              decodedTransaction: { operations: [] },
            },
          },
        },
        {} as chrome.runtime.MessageSender,
        jest.fn(),
      );
    });

    expect(await screen.findByText('multisig_requested_key_type')).toBeInTheDocument();
    expect(screen.getByText('posting')).toBeInTheDocument();
  });
});
