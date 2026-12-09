import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { sendEvmTransaction } from '@background/evm/requests/operations/ops/send-transaction';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { EvmAccountSource } from '@popup/evm/interfaces/wallet.interface';
import { EvmWarningUtils } from 'src/utils/evm/evm-warning.utils';

const sendTransactionMock = jest.fn();

jest.mock('@popup/evm/utils/evm-transactions.utils', () => ({
  EvmTransactionsUtils: {
    send: (...args: unknown[]) => sendTransactionMock(...args),
  },
}));

describe('sendEvmTransaction operation', () => {
  const ledgerWallet = {
    source: EvmAccountSource.LEDGER,
    address: '0x0000000000000000000000000000000000000001',
    path: "m/44'/60'/0'/0/0",
    index: 0,
  };
  const requestHandler = {
    accounts: [{ wallet: ledgerWallet }],
    getRequestDataByLocator: jest.fn(() => ({ tab: 12 })),
  };
  const locator = {
    requestId: 1,
    tab: 12,
    origin: 'https://example.com',
  };
  const gasFee = {
    baseFeePerGasInGwei: 1,
    estimatedFeeInEth: 0.000021,
    gasPriceInGwei: 1,
    maxFeePerGasInGwei: 1,
    priorityFeeInGwei: 1,
    gasLimit: 21000,
    maxFeeInEth: 0.000021,
  };
  const transaction = {
    from: ledgerWallet.address,
    to: '0x0000000000000000000000000000000000000002',
    value: '0x0',
    data: '0x',
  };
  const request: EvmRequest = {
    request_id: 1,
    method: EvmRequestMethod.SEND_TRANSACTION,
    params: [transaction],
    chainId: '0x1',
  };
  const send = () =>
    sendEvmTransaction(requestHandler as any, request, locator, { gasFee });

  beforeEach(() => {
    sendTransactionMock.mockReset();
    requestHandler.getRequestDataByLocator.mockClear();
    jest.spyOn(EvmWarningUtils, 'recordSubmittedRequest').mockResolvedValue();
    global.chrome = {
      i18n: {
        getMessage: jest.fn(() => 'Transaction sent'),
      },
    } as any;
  });

  afterEach(() => jest.restoreAllMocks());

  it('routes Ledger send transaction requests through EvmTransactionsUtils', async () => {
    sendTransactionMock.mockImplementation(async () => {
      expect(EvmWarningUtils.recordSubmittedRequest).not.toHaveBeenCalled();
      return { hash: '0xtransactionhash' };
    });

    await expect(send()).resolves.toMatchObject({
      msg: {
        success: true,
        result: '0xtransactionhash',
        request_id: 1,
        tab: 12,
      },
    });

    expect(sendTransactionMock).toHaveBeenCalledWith(
      ledgerWallet,
      transaction,
      expect.objectContaining({
        gasLimit: expect.anything(),
        gasPriceInGwei: expect.anything(),
      }),
      '0x1',
    );
    expect(EvmWarningUtils.recordSubmittedRequest).toHaveBeenCalledWith(
      request,
      locator.origin,
    );
  });

  it('does not record a transaction when the send fails', async () => {
    sendTransactionMock.mockRejectedValue(new Error('RPC rejected the send'));
    await expect(send()).rejects.toThrow('RPC rejected the send');
    expect(EvmWarningUtils.recordSubmittedRequest).not.toHaveBeenCalled();
  });

  it('returns the submitted hash even when recording the notice fails', async () => {
    sendTransactionMock.mockResolvedValue({ hash: '0xtransactionhash' });
    jest
      .mocked(EvmWarningUtils.recordSubmittedRequest)
      .mockRejectedValue(new Error('Storage unavailable'));
    await expect(send()).resolves.toMatchObject({
      msg: { success: true, result: '0xtransactionhash' },
    });
  });
});
