import { NativeAndErc20Token } from '@popup/evm/interfaces/active-account.interface';
import { EVMSmartContractType } from '@popup/evm/interfaces/evm-tokens.interface';
import { ethers } from 'ethers';

const getTokenDecimals = ({ tokenInfo }: NativeAndErc20Token): number =>
  tokenInfo.type === EVMSmartContractType.ERC20
    ? Number(tokenInfo.decimals)
    : 18;

const getTokenUsdValue = (token: NativeAndErc20Token): number | null => {
  const price = token.tokenInfo.priceUsd;
  if (price == null || !Number.isFinite(price) || price === 0) return null;

  const value =
    Number(ethers.formatUnits(token.balance, getTokenDecimals(token))) * price;
  return Number.isFinite(value) ? value : null;
};

export const PortfolioEvmBalancesUtils = { getTokenDecimals, getTokenUsdValue };
