import {
  getEvmTransferDisplayAmount,
  getEvmTransferErrorMessage,
  getEvmTransferMaxAmount,
  getEvmTransferValueHex,
} from '@popup/evm/pages/home/transfer/evm-transfer.component';
import Decimal from 'decimal.js';
import { KeychainError } from 'src/keychain-error';

describe('EvmTransferComponent helpers', () => {
  describe('getEvmTransferDisplayAmount', () => {
    it('formats transfer display amounts with the token symbol', () => {
      expect(getEvmTransferDisplayAmount('1.230000', 18, 'ETH')).toBe(
        '1.23 ETH',
      );
      expect(getEvmTransferDisplayAmount('1000', 18, 'TKN')).toBe(
        '1,000 TKN',
      );
    });
  });

  describe('getEvmTransferValueHex', () => {
    const largestFixedNumber = `0x7${'f'.repeat(127)}`;

    it('converts decimal native token amounts to valid hex wei without floating point math', () => {
      expect(getEvmTransferValueHex('0.0493', 18)).toBe('0xaf2616bb6d4000');
    });

    it('keeps the smallest unit exact', () => {
      expect(getEvmTransferValueHex('0.000000000000000001', 18)).toBe('0x1');
    });

    it.each<[string | number, number, string]>([
      ['9007199254740993', 0, '0x20000000000001'],
      ['000.00123000', 5, '0x7b'],
      ['1.23e+3', 0, '0x4ce'],
      [1e-18, 18, '0x1'],
      ['0b1.1p+2', 0, '0x6'],
      ['+1_000', 0, '0x3e8'],
      ['-0', 18, '0x0'],
      ['1', -1, '0x1'],
      ['1e-80', 80, '0x1'],
      [BigInt(largestFixedNumber).toString(), 0, largestFixedNumber],
    ])('encodes %s with %s decimals as %s', (amount, decimals, hex) => {
      expect(getEvmTransferValueHex(amount, decimals)).toBe(hex);
    });

    it.each<[string | number, number, string]>([
      ['', 18, '[DecimalError] Invalid argument'],
      [' 1', 18, '[DecimalError] Invalid argument'],
      ['1,000', 0, '[DecimalError] Invalid argument'],
      [NaN, 18, 'invalid FixedNumber string value'],
      [Infinity, 18, 'invalid FixedNumber string value'],
      ['-1', 18, 'unsigned value cannot be negative'],
      ['0.0000011', 6, 'too many decimals for format'],
      ['1', 1.5, 'underflow'],
      ['1', 81, 'invalid FixedNumber decimals'],
      [(BigInt(largestFixedNumber) + BigInt(1)).toString(), 0, 'overflow'],
    ])('rejects %s with %s decimals: %s', (amount, decimals, message) => {
      expect(() => getEvmTransferValueHex(amount, decimals)).toThrow(message);
    });
  });

  describe('getEvmTransferMaxAmount', () => {
    it('reserves the estimated native transfer fee from MAX amount', () => {
      expect(getEvmTransferMaxAmount('1', new Decimal('0.000441'))).toBe(
        '0.999559',
      );
    });

    it('does not return a negative amount when the fee exceeds balance', () => {
      expect(getEvmTransferMaxAmount('0.0001', new Decimal('0.000441'))).toBe(
        '0',
      );
    });

    it('rounds down to the token precision after reserving the native transfer fee', () => {
      const maxAmount = getEvmTransferMaxAmount(
        '1',
        new Decimal('0.0000000000000000001'),
        18,
      );

      expect(maxAmount).toBe('0.999999999999999999');
      expect(getEvmTransferValueHex(maxAmount, 18)).toBe(
        '0xde0b6b3a763ffff',
      );
    });
  });

  describe('getEvmTransferErrorMessage', () => {
    it('keeps specific Keychain errors from Ledger signing', () => {
      expect(
        getEvmTransferErrorMessage(
          new KeychainError('evm_ledger_open_ethereum_app'),
        ),
      ).toEqual({
        key: 'evm_ledger_open_ethereum_app',
        params: [],
      });
    });

    it('uses the generic transfer failure for unknown errors', () => {
      expect(getEvmTransferErrorMessage(new Error('boom'))).toEqual({
        key: 'popup_html_transfer_failed',
        params: [],
      });
    });
  });
});
