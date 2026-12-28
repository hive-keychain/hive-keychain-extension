import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import React, { useMemo } from 'react';
import RotatingLogoComponent from 'src/common-ui/rotating-logo/rotating-logo.component';
import { HiveAccountsPortfolioState } from 'src/portfolio/portfolio-hive-accounts.hook';
import { PortfolioAccountAvatar } from 'src/portfolio/ui/portfolio-account-avatar.component';
import { PortfolioAccountMatrix } from 'src/portfolio/ui/portfolio-account-matrix.component';
import FormatUtils from 'src/utils/format.utils';
import { I18nUtils } from 'src/utils/i18n.utils';
import { PortfolioLoadResult, PortfolioUtils } from 'src/utils/porfolio.utils';

const formatAmount = (value: number, digits = 3) =>
  Number.isFinite(value) ? FormatUtils.formatCurrencyValue(value, digits) : '—';

const HiveAccountsTable = ({ data }: { data: PortfolioLoadResult }) => {
  const { accounts, columns, totalUsd } = useMemo(() => {
    const accounts = data.portfolio.map((account) => ({
      ...account,
      balances: account.balances.map((token) => {
        const { breakdown } = token;
        if (!breakdown) return token;
        // The v3 matrix shows owned tokens, including stake and outgoing delegations.
        return {
          ...token,
          balance:
            breakdown.liquid +
            breakdown.stake +
            breakdown.delegationsOut +
            breakdown.pendingUnstake +
            breakdown.pendingUndelegations,
        };
      }),
    }));
    const symbols = new Set(
      accounts.flatMap(({ balances }) => balances.map(({ symbol }) => symbol)),
    );
    return {
      accounts,
      columns: [...new Set(data.orderedTokenList)].filter((symbol) =>
        symbols.has(symbol),
      ),
      totalUsd: accounts.reduce(
        (total, account) => total + account.totalUSD,
        0,
      ),
    };
  }, [data]);
  const title = I18nUtils.getMessage('portfolio_hive_accounts');

  const renderTable = (selectedKeys: ReadonlySet<string>) => {
    const visibleAccounts = selectedKeys.size
      ? accounts.filter(({ account }) => selectedKeys.has(account))
      : accounts;
    const totals = PortfolioUtils.getTotals(columns, visibleAccounts);
    const totalHive = visibleAccounts.reduce(
      (total, row) => total + row.totalHive,
      0,
    );
    const visibleUsd = visibleAccounts.reduce(
      (total, row) => total + row.totalUSD,
      0,
    );

    return (
      <table aria-label={title}>
        <thead>
          <tr>
            <th scope="col">
              {I18nUtils.getMessage('portfolio_table_column_header_account')}
            </th>
            {columns.map((symbol) => (
              <th key={symbol} scope="col">
                {symbol}
              </th>
            ))}
            <th scope="col">
              {I18nUtils.getMessage('portfolio_table_column_total_hive')}
            </th>
            <th scope="col">
              {I18nUtils.getMessage('portfolio_table_column_sticky_total_usd')}
            </th>
          </tr>
        </thead>
        <tbody>
          {visibleAccounts.map(({ account, balances, totalHive, totalUSD }) => {
            const balancesBySymbol = new Map(
              balances.map(({ symbol, balance }) => [symbol, balance]),
            );
            return (
              <tr key={account}>
                <th scope="row">
                  <span className="portfolio-account-row">
                    <PortfolioAccountAvatar kind="hive" username={account} />@
                    {account}
                  </span>
                </th>
                {columns.map((symbol) => {
                  const balance = balancesBySymbol.get(symbol);
                  return (
                    <td key={symbol}>
                      {balance === undefined || balance === 0
                        ? '-'
                        : formatAmount(balance)}
                    </td>
                  );
                })}
                <td>{formatAmount(totalHive)}</td>
                <td>{formatAmount(totalUSD, 2)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              {I18nUtils.getMessage('portfolio_table_column_sticky_totals')}
            </th>
            {totals.map(({ symbol, balance }) => (
              <td key={symbol}>{formatAmount(balance)}</td>
            ))}
            <td>{formatAmount(totalHive)}</td>
            <td>-</td>
          </tr>
          <tr>
            <th scope="row">
              {I18nUtils.getMessage('portfolio_table_column_sticky_total_usd')}
            </th>
            {totals.map(({ symbol, usdValue }) => (
              <td key={symbol}>{formatAmount(usdValue, 2)}</td>
            ))}
            <td>-</td>
            <td>{formatAmount(visibleUsd, 2)}</td>
          </tr>
        </tfoot>
      </table>
    );
  };

  return (
    <PortfolioAccountMatrix
      accounts={accounts.map(({ account }) => ({
        key: account,
        label: `@${account}`,
      }))}
      filterKey={LocalStorageKeyEnum.PORTFOLIO_FILTER}
      title={title}
      totalUsd={
        Number.isFinite(totalUsd) ? `$${formatAmount(totalUsd, 2)}` : '—'
      }
      totalTestId="portfolio-hive-accounts-total"
      description={I18nUtils.getMessage(
        'portfolio_caption_message_total_value',
      )}>
      {renderTable}
    </PortfolioAccountMatrix>
  );
};

interface Props {
  state: HiveAccountsPortfolioState;
  accountCount: number;
}

export const PortfolioHiveAccountsSection = ({
  state,
  accountCount,
}: Props) => {
  if (state.status === 'loading') {
    return (
      <div
        className="rotating-logo-wrapper portfolio-account-matrix__loading"
        role="status"
        aria-busy="true">
        <RotatingLogoComponent />
        {state.progress &&
          I18nUtils.getMessage('portfolio_fetch_progress', [
            String(state.progress.index),
            String(accountCount),
            state.progress.label,
          ])}
      </div>
    );
  }

  if (state.status === 'ready' && state.data.portfolio.length > 0) {
    return <HiveAccountsTable data={state.data} />;
  }

  return (
    <div className="portfolio-status" role="status">
      {I18nUtils.getMessage(
        state.status === 'empty'
          ? 'no_account_found_on_portfolio_error'
          : 'portfolio_load_error',
      )}
    </div>
  );
};
