import '@testing-library/jest-dom';
import { KeychainApi } from '@api/keychain';
import {
  KeychainRequestTypes,
  RequestId,
  RequestRecurrentTransfer,
  RequestTransfer,
} from '@interfaces/keychain.interface';
import { DefaultRpcs } from '@reference-data/default-rpc.list';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import objects from 'src/__tests__/utils-for-testing/helpers/objects';
import * as TransferCheckModule from 'src/dialog/hooks/transfer-check';
import RecurrentTransfer from 'src/dialog/hive/requests/recurrent-transfer';
import Transfer from 'src/dialog/hive/requests/transfer';
import AccountUtils from 'src/popup/hive/utils/account.utils';

import { I18nUtils } from 'src/utils/i18n.utils';

jest.mock('src/dialog/hive/operation/operation', () => ({
  __esModule: true,
  default: ({
    header,
    redHeader,
    children,
  }: {
    header?: string;
    redHeader?: boolean;
    children: React.ReactNode;
  }) => (
    <div>
      <div data-testid="transfer-header">{header}</div>
      <div data-testid="transfer-red-header">{String(!!redHeader)}</div>
      {children}
    </div>
  ),
}));

describe('transfer-check.ts tests:\n', () => {
  const data = {
    domain: 'domain',
    type: KeychainRequestTypes.transfer,
    username: mk.user.one,
    to: 'theghost1980',
    amount: '10.000',
    memo: '',
    currency: 'HIVE',
  } as RequestTransfer & RequestId;

  afterEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    jest.restoreAllMocks();
    cleanup();
  });
  describe('useTransferCheck cases:\n', () => {
    it('Must call useTransferCheck without phishing warning', async () => {
      const sUseTransferCheck = jest.spyOn(
        TransferCheckModule,
        'useTransferCheck',
      );
      jest.spyOn(AccountUtils, 'getExtendedAccount').mockResolvedValue({
        balance: '100.000 HIVE',
        hbd_balance: '100.000 HBD',
      } as any);
      jest.spyOn(KeychainApi, 'get').mockResolvedValue([]);
      await act(async () => {
        render(
          <Transfer
            data={data}
            domain={'domain'}
            tab={0}
            rpc={DefaultRpcs[1]}
            afterCancel={jest.fn()}
          />,
        );
      });
      expect(sUseTransferCheck).toHaveBeenLastCalledWith(
        { ...data },
        DefaultRpcs[1],
      );
    });

    it('Must call useTransferCheck with a phishing warning', async () => {
      const sUseTransferCheck = jest.spyOn(
        TransferCheckModule,
        'useTransferCheck',
      );
      jest.spyOn(AccountUtils, 'getExtendedAccount').mockResolvedValue({
        balance: '100.000 HIVE',
        hbd_balance: '100.000 HBD',
      } as any);
      jest.spyOn(KeychainApi, 'get').mockResolvedValue(['bittrex']);
      const clonedData = objects.clone(data) as RequestTransfer & RequestId;
      clonedData.to = 'bittrex';
      clonedData.memo = 'Hi there bittrex!';
      await act(async () => {
        render(
          <Transfer
            data={clonedData}
            domain={'domain'}
            tab={0}
            rpc={DefaultRpcs[1]}
            afterCancel={jest.fn()}
          />,
        );
      });
      expect(sUseTransferCheck).toHaveBeenLastCalledWith(
        { ...clonedData },
        DefaultRpcs[1],
      );
    });
  });

  describe('recurrent transfer warning cases:\n', () => {
    const recurrentData = {
      domain: 'domain',
      type: KeychainRequestTypes.recurrentTransfer,
      username: mk.user.one,
      to: 'theghost1980',
      amount: '10.000',
      memo: '',
      currency: 'HIVE',
      recurrence: 24,
      executions: 2,
    } as RequestRecurrentTransfer & RequestId;

    beforeEach(() => {
      jest
        .spyOn(I18nUtils, 'getMessage')
        .mockImplementation((key: string, params?: string[]) =>
          params ? `${key}:${params.join(',')}` : key,
        );
    });

    const renderRecurrentTransfer = async (
      data: RequestRecurrentTransfer & RequestId,
    ) => {
      await act(async () => {
        render(
          <RecurrentTransfer
            data={data}
            domain={'domain'}
            tab={0}
            rpc={DefaultRpcs[1]}
            afterCancel={jest.fn()}
          />,
        );
      });
    };

    it('shows the phishing warning for a recurrent transfer to a listed account', async () => {
      jest.spyOn(KeychainApi, 'get').mockResolvedValue(['bittrex']);
      const clonedData = objects.clone(
        recurrentData,
      ) as RequestRecurrentTransfer & RequestId;
      clonedData.to = 'bittrex';

      await renderRecurrentTransfer(clonedData);

      await waitFor(() => {
        expect(screen.getByTestId('transfer-header')).toHaveTextContent(
          'popup_warning_phishing:bittrex',
        );
      });
      expect(screen.getByTestId('transfer-red-header')).toHaveTextContent(
        'true',
      );
    });

    it('omits the phishing warning for a recurrent transfer to a normal account', async () => {
      jest.spyOn(KeychainApi, 'get').mockResolvedValue([]);

      await renderRecurrentTransfer(recurrentData);

      await waitFor(() => {
        expect(KeychainApi.get).toHaveBeenCalledWith('hive/phishingAccounts');
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByTestId('transfer-header')).toHaveTextContent('');
    });

    it('shows the recurrent exchange warning for a recurrent transfer to an exchange', async () => {
      jest.spyOn(KeychainApi, 'get').mockResolvedValue([]);
      const clonedData = objects.clone(
        recurrentData,
      ) as RequestRecurrentTransfer & RequestId;
      clonedData.to = 'user.dunamu';
      clonedData.memo = 'deposit';

      await renderRecurrentTransfer(clonedData);

      await waitFor(() => {
        expect(screen.getByTestId('transfer-header')).toHaveTextContent(
          'popup_html_transfer_recurrent_exchange_warning',
        );
      });
    });
  });
});
