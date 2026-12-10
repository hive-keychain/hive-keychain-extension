import { ethers } from 'ethers';
import {
  getPortfolioAccountTokenUsdValue,
  getPortfolioTokenUsdValue,
  sumKnownPortfolioUsdValues,
} from 'hive-keychain-commons/lib/portfolio/account-balances.utils';

const native = {
  balance: BigInt('1500000000000000000'),
  tokenInfo: { type: 'NATIVE' as const, priceUsd: 2 },
};

const erc20 = {
  balance: BigInt(1250000),
  tokenInfo: {
    type: 'ERC20' as const,
    decimals: 6,
    priceUsd: 2,
    verifiedContract: true,
  },
};

describe('portfolio account balance rules', () => {
  it('values native units at 18 decimals and ERC20 units at contract precision', () => {
    expect(getPortfolioAccountTokenUsdValue({}, native, ethers.formatUnits)).toBe(3);
    expect(getPortfolioAccountTokenUsdValue({}, erc20, ethers.formatUnits)).toBe(2.5);
  });

  it.each([undefined, null, NaN, Infinity, 0])(
    'leaves a holding with price %s unvalued',
    (priceUsd) => {
      const token = { ...erc20, tokenInfo: { ...erc20.tokenInfo, priceUsd } };
      expect(getPortfolioTokenUsdValue(token, ethers.formatUnits)).toBeNull();
    },
  );

  it('leaves a nonfinite valuation unknown even when the price itself is finite', () => {
    const token = {
      ...native,
      tokenInfo: { ...native.tokenInfo, priceUsd: Number.MAX_VALUE },
    };
    expect(getPortfolioTokenUsdValue(token, ethers.formatUnits)).toBeNull();
  });

  it('preserves a known zero or negative valuation but omits it from account totals', () => {
    const zero = { ...erc20, balance: BigInt(0) };
    const negative = { ...erc20, tokenInfo: { ...erc20.tokenInfo, priceUsd: -2 } };
    expect(getPortfolioTokenUsdValue(zero, ethers.formatUnits)).toBe(0);
    expect(getPortfolioTokenUsdValue(negative, ethers.formatUnits)).toBe(-2.5);
    expect(getPortfolioAccountTokenUsdValue({}, zero, ethers.formatUnits)).toBeNull();
    expect(getPortfolioAccountTokenUsdValue({}, negative, ethers.formatUnits)).toBeNull();
  });

  it('keeps an unknown total distinct from a known zero', () => {
    expect(sumKnownPortfolioUsdValues([])).toBeNull();
    expect(sumKnownPortfolioUsdValues([null, null])).toBeNull();
    expect(sumKnownPortfolioUsdValues([null, 0])).toBe(0);
    expect(sumKnownPortfolioUsdValues([2.5, null, 3])).toBe(5.5);
  });
});
