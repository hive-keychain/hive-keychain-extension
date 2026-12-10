import { NativeAndErc20Token } from '@popup/evm/interfaces/active-account.interface';
import { EvmAccountTokensLoadUtils } from '@popup/evm/utils/evm-account-tokens-load.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { useCallback } from 'react';
import {
  AccountsPortfolioLoadOptions,
  AccountsPortfolioState,
  useAccountsPortfolio,
} from 'src/portfolio/portfolio-accounts.hook';
import Logger from 'src/utils/logger.utils';

interface EvmAccountBalances {
  address: string;
  tokensByChain: Map<string, NativeAndErc20Token[]>;
  failedChains: Set<string>;
}

export interface EvmAccountsPortfolio {
  chains: EvmChain[];
  accounts: EvmAccountBalances[];
}

export type EvmAccountsPortfolioState = AccountsPortfolioState<EvmAccountsPortfolio>;

export const useEvmAccountsPortfolio = (
  addresses: string[],
  isActive: boolean,
  getSetupChains: () => Promise<EvmChain[]>,
) => {
  const load = useCallback(
    async (
      accountAddresses: string[],
      { onProgress, shouldContinue }: AccountsPortfolioLoadOptions,
    ): Promise<EvmAccountsPortfolio> => {
      try {
        const chains = await getSetupChains();
        const accounts: EvmAccountBalances[] = [];

        // Limit requests to one wallet at a time. The wallet loader handles its chains in parallel.
        for (const address of accountAddresses) {
          if (!shouldContinue()) break;
          onProgress(accounts.length + 1, address);
          const tokensByChain = new Map<string, NativeAndErc20Token[]>();
          const failedChains = new Set<string>();
          await EvmAccountTokensLoadUtils.loadVisibleNativeAndErc20TokensForSetupChains(
            chains,
            address,
            {
              maxRetries:
                EvmAccountTokensLoadUtils.DEFAULT_MAX_LOAD_MORE_RETRIES,
              shouldContinue,
              onChainReady: (chain, tokens) =>
                tokensByChain.set(chain.chainId, tokens),
              onChainError: (chain, error) => {
                if (!shouldContinue()) return;
                failedChains.add(chain.chainId);
                Logger.error(
                  `Unable to load EVM accounts portfolio for ${chain.name}`,
                  error,
                );
              },
            },
          );
          accounts.push({ address, tokensByChain, failedChains });
        }

        return { chains, accounts };
      } catch (error) {
        if (shouldContinue())
          Logger.error('Unable to load EVM accounts portfolio', error);
        throw error;
      }
    },
    [getSetupChains],
  );

  return useAccountsPortfolio(addresses, isActive, load);
};
