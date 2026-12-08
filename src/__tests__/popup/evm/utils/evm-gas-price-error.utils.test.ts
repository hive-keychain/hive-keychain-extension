import { EvmGasPriceErrorUtils } from '@popup/evm/utils/evm-gas-price-error.utils';

describe('gas price warnings', () => {
  it('classifies nested RPC details without rounding the minimum wei', () => {
    const error = {
      error: {
        data: [
          'Transaction Gas Price Below Minimum',
          'Minimum needed: 9007199254740993',
        ],
      },
      cause: {} as unknown,
    };
    error.cause = error;
    expect(EvmGasPriceErrorUtils.isInsufficientGasPriceError(error)).toBe(true);
    expect(EvmGasPriceErrorUtils.getMinimumGasPriceWeiFromError(error)).toBe(
      '9007199254740993',
    );
  });

  it('recognizes underpriced errors even without a minimum; ignores unrelated errors', () => {
    expect(
      EvmGasPriceErrorUtils.isInsufficientGasPriceError(
        'transaction underpriced',
      ),
    ).toBe(true);
    expect(
      EvmGasPriceErrorUtils.getMinimumGasPriceWeiFromError(
        'transaction underpriced',
      ),
    ).toBeUndefined();
    expect(
      EvmGasPriceErrorUtils.isInsufficientGasPriceError({
        reason: 'insufficient funds',
      }),
    ).toBe(false);
  });
});
