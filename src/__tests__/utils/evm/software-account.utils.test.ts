import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { HDNodeWallet, ethers } from 'ethers';

jest.mock('ethers', () => {
  // ethers' Node hashes return Buffers; jsdom otherwise uses a different
  // Uint8Array realm and rejects those bytes before derivation.
  global.Uint8Array = Object.getPrototypeOf(Buffer);
  const actual = jest.requireActual('ethers');
  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      randomBytes: jest.fn((length: number) => new Uint8Array(length)),
    },
  };
});

describe('EVM software account compatibility', () => {
  afterEach(() => jest.restoreAllMocks());

  // Public BIP-39 all-zero entropy vectors; assert only public wallet fields.
  it.each([
    {
      words: 12,
      bytes: 16,
      lastWord: 'about',
      base: '0xB8Fd42000d00202DCbCF5e18d6640d656345FD6A',
      first: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
      second: '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0',
    },
    {
      words: 24,
      bytes: 32,
      lastWord: 'art',
      base: '0xe50f9f055BdF4a073d9777a146296e7d93C1C068',
      first: '0xF278cF59F82eDcf871d630F28EcC8056f25C1cdb',
      second: '0xf785bD075874b8423D3583728a981399f31e95aA',
    },
  ])('creates and restores the $words-word vector', (fixture) => {
    const generated = EvmWalletUtils.createWallet(fixture.words);
    expect(ethers.randomBytes).toHaveBeenLastCalledWith(fixture.bytes);
    expect(generated.mnemonic?.phrase.split(' ').length).toBe(fixture.words);
    expect(generated.path).toBe("m/44'/60'/0'/0/0");
    expect(generated.address).toBe(fixture.first);

    const { wallet } = EvmWalletUtils.getWalletFromSeedPhrase(
      'abandon '.repeat(fixture.words - 1) + fixture.lastWord,
    );
    expect(wallet?.path).toBe("m/44'/60'/0'/0");
    expect(wallet?.address).toBe(fixture.base);
    expect(wallet?.deriveChild(0).address).toBe(fixture.first);
    expect(wallet?.deriveChild(1).address).toBe(fixture.second);
  });

  it('maps malformed lengths, words and checksums to existing messages', () => {
    for (const [phrase, key, params] of [
      ['abandon', 'invalid_mnemonic_length', []],
      ['abandon '.repeat(11) + 'notaword', 'invalid_mnemonic_word', ['12']],
      ['abandon '.repeat(12).trim(), 'invalid_mnemonic_checksum', []],
    ] as const) {
      const { wallet, error, errorParams } =
        EvmWalletUtils.getWalletFromSeedPhrase(phrase);
      expect(wallet === undefined).toBe(true);
      expect(error).toBe(`html_popup_evm_${key}`);
      expect(errorParams).toEqual(params);
    }
  });

  it('does not create a shorter wallet if host entropy is incomplete', () => {
    jest.mocked(ethers.randomBytes).mockReturnValueOnce(new Uint8Array(16));
    expect(() => EvmWalletUtils.createWallet(24)).toThrow('Unexpected entropy length');
  });

  it('keeps the unmapped mnemonic error fallback without exposing error details', () => {
    jest.spyOn(HDNodeWallet, 'fromPhrase').mockImplementationOnce(() => {
      throw new Error('unrecognized host failure');
    });
    const result = EvmWalletUtils.getWalletFromSeedPhrase('');
    expect(result.wallet === undefined).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.errorParams).toEqual([]);
  });

  it('trims an imported key and rejects malformed or out-of-range scalars', () => {
    const result = EvmWalletUtils.getWalletFromPrivateKey(
      `  0x${'0'.repeat(63)}1\n`,
    );
    expect(result.wallet?.address).toBe(
      '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf',
    );
    for (const value of [
      '',
      '0x01',
      '0x' + 'zz'.repeat(32),
      '00'.repeat(32),
      'ff'.repeat(32),
    ]) {
      const { wallet, error } = EvmWalletUtils.getWalletFromPrivateKey(value);
      expect(wallet === undefined).toBe(true);
      expect(error).toBe('evm_invalid_private_key');
    }
  });
});
