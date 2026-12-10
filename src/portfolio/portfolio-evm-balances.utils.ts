import { NativeAndErc20Token } from '@popup/evm/interfaces/active-account.interface';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { ethers } from 'ethers';
import {
  getPortfolioAccountTokenUsdValue,
  getPortfolioTokenDecimals,
  getPortfolioTokenUsdValue,
} from 'hive-keychain-commons/lib/portfolio/account-balances.utils';

const getTokenUsdValue = (token: NativeAndErc20Token): number | null =>
  getPortfolioTokenUsdValue(token, ethers.formatUnits);

const getAccountTokenUsdValue = (
  chain: EvmChain,
  token: NativeAndErc20Token,
): number | null => getPortfolioAccountTokenUsdValue(chain, token, ethers.formatUnits);

export const PortfolioEvmBalancesUtils = {
  getTokenDecimals: getPortfolioTokenDecimals,
  getTokenUsdValue,
  getAccountTokenUsdValue,
};
