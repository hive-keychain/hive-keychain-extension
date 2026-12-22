import '@testing-library/jest-dom';
import {
  KeychainKeyTypes,
  KeychainRequestTypes,
  RequestId,
  RequestSignBuffer,
} from '@interfaces/keychain.interface';
import { Rpc } from '@interfaces/rpc.interface';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import SignBuffer from 'src/dialog/hive/requests/sign-buffer';
import { SignBufferMessageUtils } from 'src/utils/sign-buffer-message.utils';

import { I18nUtils } from 'src/utils/i18n.utils';

jest.mock('src/dialog/hive/operation/operation', () => ({
  __esModule: true,
  default: ({
    title,
    header,
    redHeader,
    canWhitelist,
    children,
  }: {
    title: string;
    header: string;
    redHeader?: boolean;
    canWhitelist?: boolean;
    children: React.ReactNode;
  }) => (
    <div>
      <div data-testid="sign-buffer-title">{title}</div>
      <div data-testid="sign-buffer-header">{header}</div>
      <div data-testid="sign-buffer-red-header">{String(!!redHeader)}</div>
      <div data-testid="sign-buffer-can-whitelist">
        {String(!!canWhitelist)}
      </div>
      {children}
    </div>
  ),
}));

const operations = require('@hiveio/hive-js/lib/auth/serializer/src/operations');

const createTransactionMessage = () => {
  const transaction = {
    ref_block_num: 1,
    ref_block_prefix: 2,
    expiration: '2026-12-21T12:00:00',
    operations: [
      [
        'transfer',
        { from: 'alice', to: 'bob', amount: '1000.000 HIVE', memo: '' },
      ],
    ],
    extensions: [],
  };
  return JSON.stringify(
    Buffer.concat([
      Buffer.from(SignBufferMessageUtils.HIVE_MAINNET_CHAIN_ID, 'hex'),
      operations.transaction.toBuffer(transaction),
    ]),
  );
};

describe('sign-buffer dialog tests:\n', () => {
  const rpc = { uri: 'https://api.hive.blog', testnet: false } as Rpc;
  const baseData = {
    domain: 'example.com',
    type: KeychainRequestTypes.signBuffer,
    username: 'alice',
    method: KeychainKeyTypes.posting,
    title: 'Login',
    request_id: 1,
  } as RequestSignBuffer & RequestId;

  beforeEach(() => {
    I18nUtils.getMessage = jest.fn((key: string) => key);
  });

  afterEach(() => {
    jest.clearAllMocks();
    cleanup();
  });

  it('keeps the login confirmation for a plain message', () => {
    render(
      <SignBuffer
        data={{ ...baseData, message: 'login-challenge' }}
        domain="example.com"
        tab={0}
        rpc={rpc}
        afterCancel={jest.fn()}
      />,
    );

    expect(screen.getByTestId('sign-buffer-title')).toHaveTextContent('Login');
    expect(screen.getByTestId('sign-buffer-header')).toHaveTextContent(
      'dialog_desc_sign',
    );
    expect(screen.getByTestId('sign-buffer-red-header')).toHaveTextContent(
      'false',
    );
    expect(screen.getByTestId('sign-buffer-can-whitelist')).toHaveTextContent(
      'true',
    );
    expect(screen.getByText('login-challenge')).toBeInTheDocument();
  });

  it('warns and shows the decoded transaction payload', () => {
    render(
      <SignBuffer
        data={{ ...baseData, message: createTransactionMessage() }}
        domain="example.com"
        tab={0}
        rpc={rpc}
        afterCancel={jest.fn()}
      />,
    );

    expect(screen.getByTestId('sign-buffer-title')).toHaveTextContent(
      'dialog_title_sign_tx',
    );
    expect(screen.getByTestId('sign-buffer-header')).toHaveTextContent(
      'dialog_sign_buffer_transaction_warning',
    );
    expect(screen.getByTestId('sign-buffer-red-header')).toHaveTextContent(
      'true',
    );
    expect(screen.getByTestId('sign-buffer-can-whitelist')).toHaveTextContent(
      'false',
    );
    expect(screen.getByText('dialog_tx')).toBeInTheDocument();
    expect(screen.getByText(/"transfer"/)).toBeInTheDocument();
    expect(screen.getByText(/"from": "alice"/)).toBeInTheDocument();
    expect(screen.getByText(/"to": "bob"/)).toBeInTheDocument();
    expect(screen.getByText(/"amount": "1000.000 HIVE"/)).toBeInTheDocument();
  });
});
