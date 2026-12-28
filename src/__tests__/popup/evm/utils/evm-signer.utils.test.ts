// eth-sig-util checks Buffer instances against Uint8Array from the same realm.
global.Uint8Array = Object.getPrototypeOf(Buffer);

import {
  SignTypedDataVersion,
  TypedDataUtils,
} from '@metamask/eth-sig-util';
import { EvmAccountSource } from '@popup/evm/interfaces/wallet.interface';
import { EvmLedgerUtils } from '@popup/evm/utils/evm-ledger.utils';
import { EvmSignerUtils } from '@popup/evm/utils/evm-signer.utils';
import { ethers, Provider } from 'ethers';

jest.mock('@popup/evm/utils/evm-ledger.utils', () => ({
  EvmLedgerUtils: {
    signPersonalMessage: jest.fn(),
    signEIP712HashedMessage: jest.fn(),
    signTransaction: jest.fn(),
  },
}));

describe('evm signer utils', () => {
  const ledgerWallet = {
    source: EvmAccountSource.LEDGER,
    address: '0x0000000000000000000000000000000000000001',
    path: "m/44'/60'/0'/0/0",
    index: 0,
  };
  const ledgerSignature = {
    r: '1'.padStart(64, '0'),
    s: '2'.padStart(64, '0'),
    v: '1b',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (EvmLedgerUtils.signPersonalMessage as jest.Mock).mockResolvedValue(
      ledgerSignature,
    );
    (EvmLedgerUtils.signEIP712HashedMessage as jest.Mock).mockResolvedValue(
      ledgerSignature,
    );
    (EvmLedgerUtils.signTransaction as jest.Mock).mockResolvedValue(
      ledgerSignature,
    );
  });

  it('signs personal messages with Ledger using hex message bytes', async () => {
    const signature = await EvmSignerUtils.signMessage(
      ledgerWallet,
      'hello ledger',
    );

    expect(EvmLedgerUtils.signPersonalMessage).toHaveBeenCalledWith(
      ledgerWallet.path,
      ethers.hexlify(ethers.toUtf8Bytes('hello ledger')).replace(/^0x/, ''),
    );
    expect(signature).toBe(
      ethers.Signature.from({
        r: `0x${ledgerSignature.r}`,
        s: `0x${ledgerSignature.s}`,
        v: 27,
      }).serialized,
    );
  });

  describe.each([SignTypedDataVersion.V3, SignTypedDataVersion.V4])(
    'typed data %s',
    (version) => {
      const wallet = new ethers.Wallet('0x' + '11'.repeat(32));
      const types = { Permit: [{ name: 'allowed', type: 'bool' }] };
      const permit = (allowed: unknown) => ({
        types: { EIP712Domain: [], ...types },
        primaryType: 'Permit',
        domain: {},
        message: { allowed },
      });

      it('refuses string booleans before software or Ledger signing', async () => {
        await expect(
          EvmSignerUtils.signTypedMessage(
            wallet,
            JSON.stringify(permit('false')),
            version,
          ),
        ).rejects.toThrow('Invalid typed data');
        await expect(
          EvmSignerUtils.signTypedMessage(
            ledgerWallet,
            permit('false'),
            version,
          ),
        ).rejects.toThrow('Invalid typed data');
        expect(EvmLedgerUtils.signEIP712HashedMessage).not.toHaveBeenCalled();
      });

      it.each([true, false])('signs the exact boolean %s', async (allowed) => {
        const data = permit(allowed);
        const signature = await EvmSignerUtils.signTypedMessage(
          wallet,
          data,
          version,
        );
        expect(
          ethers.verifyTypedData(data.domain, types, data.message, signature),
        ).toBe(wallet.address);

        await EvmSignerUtils.signTypedMessage(ledgerWallet, data, version);
        expect(EvmLedgerUtils.signEIP712HashedMessage).toHaveBeenCalledWith(
          ledgerWallet.path,
          ethers.TypedDataEncoder.hashDomain(data.domain).slice(2),
          ethers.TypedDataEncoder.hashStruct('Permit', types, data.message).slice(2),
        );
      });
    },
  );

  it('keeps the legacy software signing format separate from EIP-712', async () => {
    const wallet = new ethers.Wallet('0x' + '11'.repeat(32));
    const data = [{ name: 'text', type: 'string', value: 'false' }];
    await expect(
      EvmSignerUtils.signTypedMessage(wallet, data, SignTypedDataVersion.V1),
    ).resolves.toMatch(/^0x[0-9a-f]{130}$/i);
  });

  it('signs typed data v4 with Ledger hashed EIP-712 values', async () => {
    jest
      .spyOn(TypedDataUtils, 'eip712DomainHash')
      .mockReturnValue(Buffer.from('aa'.repeat(32), 'hex'));
    jest
      .spyOn(TypedDataUtils, 'hashStruct')
      .mockReturnValue(Buffer.from('bb'.repeat(32), 'hex'));
    const typedData = {
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }],
        Message: [{ name: 'contents', type: 'string' }],
      },
      primaryType: 'Message',
      domain: { name: 'Hive Keychain' },
      message: { contents: 'hello' },
    };

    await EvmSignerUtils.signTypedMessage(
      ledgerWallet,
      typedData,
      SignTypedDataVersion.V4,
    );

    expect(EvmLedgerUtils.signEIP712HashedMessage).toHaveBeenCalledWith(
      ledgerWallet.path,
      'aa'.repeat(32),
      'bb'.repeat(32),
    );
  });

  it('rejects unsupported Ledger typed data versions', async () => {
    await expect(
      EvmSignerUtils.signTypedMessage(
        ledgerWallet,
        {},
        SignTypedDataVersion.V1,
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_OPERATION' });
  });

  it('signs Ledger transactions and broadcasts the raw transaction', async () => {
    const provider = {
      broadcastTransaction: jest.fn(async (rawTransaction: string) => ({
        hash: '0xtransactionhash',
        rawTransaction,
      })),
    } as unknown as Provider;

    const response = await EvmSignerUtils.sendTransaction(
      ledgerWallet,
      {
        from: ledgerWallet.address,
        to: '0x0000000000000000000000000000000000000002',
        nonce: 0,
        gasLimit: 21000n,
        gasPrice: 1n,
        chainId: 1,
        data: '',
        value: 0n,
      },
      provider,
    );

    expect(EvmLedgerUtils.signTransaction).toHaveBeenCalledWith(
      ledgerWallet.path,
      expect.stringMatching(/^0x/),
    );
    expect(provider.broadcastTransaction).toHaveBeenCalledWith(
      expect.stringMatching(/^0x/),
    );
    expect(response).toMatchObject({ hash: '0xtransactionhash' });
  });

  it('recovers the Ledger account from a typed-transaction parity byte', async () => {
    const wallet = new ethers.Wallet('0x' + '11'.repeat(32));
    const request = {
      to: '0x0000000000000000000000000000000000000002',
      nonce: 4,
      gasLimit: 21000n,
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
      chainId: 56,
      type: 2,
      value: 1n,
      data: '0x',
    };
    const unsigned = ethers.Transaction.from(request);
    const signature = wallet.signingKey.sign(unsigned.unsignedHash);
    (EvmLedgerUtils.signTransaction as jest.Mock).mockResolvedValue({
      r: signature.r.slice(2),
      s: signature.s.slice(2),
      v: signature.yParity === 0 ? '00' : '01',
    });

    const raw = await EvmSignerUtils.signTransaction(
      { ...ledgerWallet, address: wallet.address },
      { ...request, from: wallet.address },
    );
    const signed = ethers.Transaction.from(raw);

    expect(signed.from).toBe(wallet.address);
    expect(signed.chainId).toBe(56n);
    expect(signed.nonce).toBe(4);
  });

  it('uses the other parity when the Ledger v byte recovers a different account', async () => {
    const wallet = new ethers.Wallet('0x' + '11'.repeat(32));
    const request = {
      to: '0x0000000000000000000000000000000000000002',
      nonce: 4,
      gasLimit: 21000n,
      chainId: 1,
      type: 0,
      value: 1n,
      gasPrice: 1n,
      data: '0x',
    };
    const unsigned = ethers.Transaction.from(request);
    const signature = wallet.signingKey.sign(unsigned.unsignedHash);
    (EvmLedgerUtils.signTransaction as jest.Mock).mockResolvedValue({
      r: signature.r.slice(2),
      s: signature.s.slice(2),
      v: signature.yParity === 0 ? '01' : '00',
    });

    const raw = await EvmSignerUtils.signTransaction(
      { ...ledgerWallet, address: wallet.address },
      { ...request, from: wallet.address },
    );

    expect(ethers.Transaction.from(raw).from).toBe(wallet.address);
  });
});
