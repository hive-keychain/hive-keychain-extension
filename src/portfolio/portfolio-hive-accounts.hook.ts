import { Token } from '@interfaces/tokens.interface';
import { useCallback } from 'react';
import AccountUtils from 'src/popup/hive/utils/account.utils';
import {
  AccountsPortfolioLoadOptions,
  AccountsPortfolioState,
  useAccountsPortfolio,
} from 'src/portfolio/portfolio-accounts.hook';
import Logger from 'src/utils/logger.utils';
import { PortfolioLoadResult, PortfolioUtils } from 'src/utils/porfolio.utils';

export type HiveAccountsPortfolioState = AccountsPortfolioState<PortfolioLoadResult>;

export const useHiveAccountsPortfolio = (
  accountNames: string[],
  isActive: boolean,
  loadTokens: () => Promise<Token[]>,
) => {
  const load = useCallback(
    async (
      names: string[],
      { shouldContinue, onProgress }: AccountsPortfolioLoadOptions,
    ) => {
      try {
        const extendedAccounts = await AccountUtils.getExtendedAccounts(names);
        if (!shouldContinue())
          return { portfolio: [], orderedTokenList: [], tokens: [] };

        const accountsByName = new Map(
          extendedAccounts.map((account) => [account.name, account]),
        );
        const orderedAccounts = names.map((name) => {
          const account = accountsByName.get(name);
          if (!account) throw new Error('Missing Hive account data');
          return account;
        });

        return await PortfolioUtils.getPortfolio(orderedAccounts, {
          loadTokens,
          onProgress,
        });
      } catch (error) {
        if (shouldContinue())
          Logger.error('Unable to load Hive accounts portfolio', error);
        throw error;
      }
    },
    [loadTokens],
  );

  return useAccountsPortfolio(accountNames, isActive, load);
};
