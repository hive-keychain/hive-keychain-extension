import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequestItem } from '@dialog/evm/components/evm-request-item/evm-request-item';
import { SignTypedData } from '@dialog/evm/requests/sign-typed-data';
import type { TransactionConfirmationField } from '@popup/evm/interfaces/evm-transactions.interface';
import { EvmChainUtils } from '@popup/evm/utils/evm-chain.utils';
import { EvmFormatUtils } from '@popup/evm/utils/evm-format.utils';
import { EvmTransactionParserUtils } from '@popup/evm/utils/evm-transaction-parser.utils';
import { render, waitFor } from '@testing-library/react';
import React from 'react';
import { validateEvmRequest } from 'src/content-scripts/evm/evm-request-validation';
import { useTransactionHook } from 'src/dialog/evm/requests/transaction-warnings/transaction.hook';

import { I18nUtils } from 'src/utils/i18n.utils';

jest.mock(
  'src/dialog/evm/requests/transaction-warnings/transaction.hook',
  () => ({
    useTransactionHook: jest.fn(),
  }),
);

jest.mock('src/dialog/evm/evm-operation/evm-operation', () => ({
  EvmOperation: () => <div data-testid="evm-operation" />,
}));

jest.mock(
  'src/dialog/evm/requests/transaction-warnings/transaction-warning.component',
  () => ({
    EvmTransactionWarningsComponent: () => null,
  }),
);

const SPENDER = '0x00000000000000000000000000000000000000ab';
const TOKEN = '0x00000000000000000000000000000000000000aa';
const OWNER = '0x00000000000000000000000000000000000000ff';
const MAX_UINT160 = (BigInt(1) << BigInt(160)) - BigInt(1);
const MAX_UINT256 = (BigInt(1) << BigInt(256)) - BigInt(1);
const SECOND_TOKEN = '0x00000000000000000000000000000000000000ac';

describe('SignTypedData spending permissions', () => {
  const transactionHook = {
    setFields: jest.fn(),
    setLoading: jest.fn(),
    setReady: jest.fn(),
    setUnableToReachBackend: jest.fn(),
    hydrateDomainFieldWarnings: jest.fn(),
    buildInitialDomainField: jest.fn().mockReturnValue({
      name: 'dialog_evm_domain',
      type: 'string',
      value: 'app.example',
      warnings: [],
    }),
    getWalletAddressInput: jest.fn().mockResolvedValue({
      name: 'evm_target_account',
      type: 'wallet-address',
      value: OWNER,
    }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useTransactionHook as jest.Mock).mockReturnValue(transactionHook);
    I18nUtils.getMessage = jest.fn((key: string) => key) as any;
    jest.spyOn(EvmChainUtils, 'getLastEvmChain').mockResolvedValue({
      chainId: '0x1',
    } as any);
    jest
      .spyOn(EvmChainUtils, 'getLastEvmChainIdForOrigin')
      .mockResolvedValue('0x1');
    jest
      .spyOn(EvmTransactionParserUtils, 'verifyTransactionInformation')
      .mockResolvedValue({} as any);
  });

  const renderRequest = (typedData: object | string) => {
    render(
      <SignTypedData
        accounts={[{ address: OWNER } as any]}
        afterCancel={jest.fn()}
        data={
          {
            dappInfo: { domain: 'app.example', origin: 'https://app.example' },
            tab: 1,
          } as any
        }
        request={validateEvmRequest({
          method: EvmRequestMethod.ETH_SIGN_DATA_4,
          params: [OWNER, typedData],
          request_id: 4,
        })}
      />,
    );
  };

  const getDisplayedFields = async (): Promise<
    TransactionConfirmationField[]
  > => {
    await waitFor(() =>
      expect(transactionHook.hydrateDomainFieldWarnings).toHaveBeenCalled(),
    );
    return transactionHook.setFields.mock.calls.at(-1)[0].otherFields;
  };

  it.each([
    ['uint256', '0xde0b6b3a7640000', '1,000,000,000,000,000,000'],
    ['uint160', '0X3E8', '1,000'],
    ['uint8', '0b101', '5'],
    ['uint48', '0o17', '15'],
    ['uint256', '1000', '1,000'],
    ['uint256', '9007199254740993', '9,007,199,254,740,993'],
    ['uint256', 0, '0'],
  ])(
    'shows the exact %s order amount for %s',
    async (type, amount, expected) => {
      renderRequest({
        primaryType: 'Order',
        domain: {},
        types: { Order: [{ name: 'amount', type }] },
        message: { amount },
      });

      expect(await getDisplayedFields()).toContainEqual(
        expect.objectContaining({ name: 'amount', value: expected }),
      );
    },
  );

  it('falls back to the original data instead of parsing a partial integer', async () => {
    const payload = {
      primaryType: 'Order',
      domain: {},
      types: { Order: [{ name: 'amount', type: 'uint256' }] },
      message: { amount: '12abc' },
    };
    renderRequest(payload);
    expect(await getDisplayedFields()).toContainEqual(
      expect.objectContaining({
        name: 'evm_raw_data',
        value: JSON.stringify(payload),
      }),
    );
  });

  it('shows the same full integer in a permit summary and its value field', async () => {
    const value = '0x' + 'f'.repeat(63);
    const expected = BigInt(value).toLocaleString('en-US');
    renderRequest({
      primaryType: 'Permit',
      domain: { chainId: 1, verifyingContract: TOKEN },
      types: {
        Permit: [
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
        ],
      },
      message: { spender: SPENDER, value },
    });

    const fields = await getDisplayedFields();
    for (const name of ['evm_operation_amount', 'value']) {
      const field = fields.find((item) => item.name === name)!;
      expect(field.value).toBe(expected);
      expect(
        render(<EvmRequestItem field={field} />).container.textContent,
      ).toContain(expected);
    }
  });

  it('displays the amount alongside the bytes32 nonce of a transfer authorization', async () => {
    const nonce = '0x' + '12'.repeat(32);
    renderRequest(
      JSON.stringify({
        primaryType: 'TransferWithAuthorization',
        domain: { chainId: 1, verifyingContract: TOKEN },
        types: {
          TransferWithAuthorization: [
            { name: 'from', type: 'address' },
            { name: 'to', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'validAfter', type: 'uint256' },
            { name: 'validBefore', type: 'uint256' },
            { name: 'nonce', type: 'bytes32' },
          ],
        },
        message: {
          from: OWNER,
          to: SPENDER,
          value: '0x3e8',
          validAfter: 0,
          validBefore: '2000000000',
          nonce,
        },
      }),
    );
    expect(await getDisplayedFields()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'value', value: '1,000' }),
        expect.objectContaining({ name: 'nonce', value: nonce }),
      ]),
    );
  });

  it.each(['uint256[]', 'uint256[2]'])(
    'formats each item of %s',
    async (type) => {
      renderRequest({
        primaryType: 'Order',
        domain: {},
        types: { Order: [{ name: 'amounts', type }] },
        message: { amounts: ['0b101', '0x3e8'] },
      });
      const fields = await getDisplayedFields();
      const amounts = fields.find((field) => field.name === 'amounts')!;
      const { getByText } = render(amounts.value);
      expect(getByText('5')).toBeTruthy();
      expect(getByText('1,000')).toBeTruthy();
    },
  );

  it.each([true, false])(
    'displays allowed=%s and warns only for unlimited permits',
    async (allowed) => {
      renderRequest(
        JSON.stringify({
          types: {
            Permit: [
              { name: 'spender', type: 'address' },
              { name: 'allowed', type: 'bool' },
            ],
          },
          primaryType: 'Permit',
          domain: { name: 'DAI', chainId: 1, verifyingContract: TOKEN },
          message: { spender: SPENDER, allowed },
        }),
      );

      await waitFor(() => {
        const fields = transactionHook.setFields.mock.calls.at(-1)?.[0];
        expect(fields?.otherFields).toContainEqual(
          expect.objectContaining({ name: 'allowed', value: String(allowed) }),
        );
        const warning = expect.objectContaining({
          warnings: expect.arrayContaining([
            expect.objectContaining({ message: 'evm_warning_unlimited_approval' }),
          ]),
        });
        if (allowed) {
          expect(fields.otherFields).toContainEqual(warning);
        } else {
          expect(fields.otherFields).not.toContainEqual(warning);
        }
      });
    },
  );

  it('prepends a Permit2 PermitSingle summary and unlimited warning', async () => {
    const typedData = {
      domain: {
        name: 'Permit2',
        chainId: '1',
        verifyingContract: '0x000000000022d473030f116ddee9f6b43ac78ba3',
      },
      primaryType: 'PermitSingle',
      types: {
        PermitDetails: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint160' },
          { name: 'expiration', type: 'uint48' },
          { name: 'nonce', type: 'uint48' },
        ],
        PermitSingle: [
          { name: 'details', type: 'PermitDetails' },
          { name: 'spender', type: 'address' },
          { name: 'sigDeadline', type: 'uint256' },
        ],
      },
      message: {
        details: {
          token: TOKEN,
          amount: MAX_UINT160.toString(),
          expiration: '1',
          nonce: '0',
        },
        spender: SPENDER,
        sigDeadline: '2',
      },
    };

    renderRequest(typedData);

    await waitFor(() => {
      const latest = transactionHook.setFields.mock.calls.at(-1)?.[0];
      expect(latest?.operationName).toBe('evm_operation_unlimited_approval');
    });

    const fields = transactionHook.setFields.mock.calls.at(-1)[0];
    expect(fields.operationName).toBe('evm_operation_unlimited_approval');
    expect(fields.otherFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'evm_spending_permission_token',
          value: TOKEN,
        }),
        expect.objectContaining({
          name: 'evm_operation_spender',
          value: SPENDER,
        }),
        expect.objectContaining({
          name: 'evm_operation_amount',
          value: 'evm_history_unlimited_approval_value',
          warnings: [
            expect.objectContaining({
              ignored: false,
              level: 'high',
              message: 'evm_warning_unlimited_approval',
              messageParams: [
                EvmFormatUtils.formatAddress(SPENDER),
                EvmFormatUtils.formatAddress(TOKEN),
              ],
            }),
          ],
        }),
      ]),
    );
    expect(
      fields.otherFields.some(
        (field: { name: string }) =>
          field.name === 'evm_sign_typed_data_message_primary_type',
      ),
    ).toBe(true);
  });

  it('prepends a Permit2 batch transfer summary and unlimited warning', async () => {
    const typedData = {
      domain: {
        name: 'Permit2',
        chainId: '1',
        verifyingContract: '0x000000000022d473030f116ddee9f6b43ac78ba3',
      },
      primaryType: 'PermitBatchTransferFrom',
      types: {
        TokenPermissions: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
        PermitBatchTransferFrom: [
          { name: 'permitted', type: 'TokenPermissions[]' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      },
      message: {
        permitted: [
          { token: TOKEN, amount: '10' },
          { token: SECOND_TOKEN, amount: MAX_UINT256.toString() },
        ],
        spender: SPENDER,
        nonce: '0',
        deadline: '2',
      },
    };

    renderRequest(typedData);

    await waitFor(() => {
      const latest = transactionHook.setFields.mock.calls.at(-1)?.[0];
      expect(latest?.operationName).toBe('evm_operation_unlimited_approval');
    });

    const fields = transactionHook.setFields.mock.calls.at(-1)[0];
    expect(fields.otherFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'evm_spending_permission_token',
          value: TOKEN,
        }),
        expect.objectContaining({
          name: 'evm_spending_permission_token',
          value: SECOND_TOKEN,
        }),
        expect.objectContaining({
          name: 'evm_operation_spender',
          value: SPENDER,
        }),
        expect.objectContaining({
          name: 'evm_operation_amount',
          value: 'evm_history_unlimited_approval_value',
          warnings: [
            expect.objectContaining({
              ignored: false,
              level: 'high',
              message: 'evm_warning_unlimited_approval',
            }),
          ],
        }),
      ]),
    );
  });
});
