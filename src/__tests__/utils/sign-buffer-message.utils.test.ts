import { Rpc } from '@interfaces/rpc.interface';
import { SignBufferMessageUtils } from 'src/utils/sign-buffer-message.utils';

const operations = require('@hiveio/hive-js/lib/auth/serializer/src/operations');

const createTransactionMessage = (chainId: string) => {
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
  const payload = Buffer.concat([
    Buffer.from(chainId, 'hex'),
    operations.transaction.toBuffer(transaction),
  ]);
  return JSON.stringify(payload);
};

describe('sign-buffer-message.utils tests:\n', () => {
  const mainnetRpc = { uri: 'https://api.hive.blog', testnet: false } as Rpc;
  const customChainId =
    '18dcf0a285365fc58b71f18b3d3fec954aa0c141c44e4e5cb4cf777b9eab274e';
  const customRpc = {
    uri: 'https://testnet.example',
    testnet: false,
    chainId: customChainId,
  } as Rpc;

  it('parses Buffer JSON messages into raw bytes', () => {
    const bufferMessage = JSON.stringify(Buffer.from([0x62, 0x75, 0x66]));
    expect(
      SignBufferMessageUtils.parseSignBufferMessage(bufferMessage),
    ).toEqual(Buffer.from([0x62, 0x75, 0x66]));
  });

  it('keeps plain login messages as strings', () => {
    expect(SignBufferMessageUtils.parseSignBufferMessage('42')).toBe('42');
  });

  it('detects a mainnet transaction payload', () => {
    expect(
      SignBufferMessageUtils.isHiveTransactionMessage(
        createTransactionMessage(SignBufferMessageUtils.HIVE_MAINNET_CHAIN_ID),
        mainnetRpc,
      ),
    ).toBe(true);
  });

  it('detects a transaction payload for the active RPC chain id', () => {
    expect(
      SignBufferMessageUtils.isHiveTransactionMessage(
        createTransactionMessage(customChainId),
        customRpc,
      ),
    ).toBe(true);
  });

  it('does not treat a login challenge as a transaction', () => {
    expect(
      SignBufferMessageUtils.isHiveTransactionMessage('42', mainnetRpc),
    ).toBe(false);
  });

  it('does not treat an unrelated Buffer payload as a transaction', () => {
    expect(
      SignBufferMessageUtils.isHiveTransactionMessage(
        JSON.stringify(Buffer.from('login-challenge')),
        mainnetRpc,
      ),
    ).toBe(false);
  });

  it('decodes a disguised transfer transaction for display', () => {
    expect(
      SignBufferMessageUtils.decodeHiveTransactionMessage(
        createTransactionMessage(SignBufferMessageUtils.HIVE_MAINNET_CHAIN_ID),
        mainnetRpc,
      ),
    ).toEqual({
      ref_block_num: 1,
      ref_block_prefix: 2,
      expiration: '2026-12-21T12:00:00',
      operations: [
        [
          'transfer',
          {
            from: 'alice',
            to: 'bob',
            amount: '1000.000 HIVE',
            memo: '',
          },
        ],
      ],
      extensions: [],
    });
  });

  it('does not decode a login challenge', () => {
    expect(
      SignBufferMessageUtils.decodeHiveTransactionMessage('42', mainnetRpc),
    ).toBeUndefined();
  });
});
