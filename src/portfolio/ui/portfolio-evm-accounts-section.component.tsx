import { NativeAndErc20Token } from '@popup/evm/interfaces/active-account.interface';
import { EVMSmartContractType } from '@popup/evm/interfaces/evm-tokens.interface';
import { EvmFormatUtils } from '@popup/evm/utils/evm-format.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { ethers } from 'ethers';
import React, { useMemo } from 'react';
import RotatingLogoComponent from 'src/common-ui/rotating-logo/rotating-logo.component';
import {
  EvmAccountsPortfolio,
  EvmAccountsPortfolioState,
} from 'src/portfolio/portfolio-evm-accounts.hook';
import { PortfolioEvmBalancesUtils } from 'src/portfolio/portfolio-evm-balances.utils';
import { PortfolioFlowUtils } from 'src/portfolio/portfolio-flow.utils';
import { PortfolioAccountAvatar } from 'src/portfolio/ui/portfolio-account-avatar.component';
import { PortfolioAccountMatrix } from 'src/portfolio/ui/portfolio-account-matrix.component';
import { I18nUtils } from 'src/utils/i18n.utils';

interface EvmMatrixAccount {
  address: string;
  label: string;
  seedName: string;
}

const getTokenKey = (token: NativeAndErc20Token): string =>
  token.tokenInfo.type === EVMSmartContractType.ERC20
    ? token.tokenInfo.contractAddress.toLowerCase()
    : 'native';

const sumUsd = (values: Iterable<number | null>): number | null => {
  let total: number | null = null;
  for (const value of values) {
    if (value !== null) total = (total ?? 0) + value;
  }
  return total;
};

const formatUsd = (value: number | null) =>
  value === null ? '—' : PortfolioFlowUtils.formatPortfolioUsdValue(value);

const formatBalance = (balance: bigint, decimals: number) =>
  EvmFormatUtils.formatTokenBalance(
    ethers.formatUnits(balance, decimals),
    Math.min(decimals, 8),
  );

const getEvmMatrix = ({ chains, accounts }: EvmAccountsPortfolio) => {
  const tokensByNetwork = new Map<string, Map<string, NativeAndErc20Token>>();
  const rows = accounts.map(({ address, tokensByChain, failedChains }) => {
    const balances = new Map<string, { amount: bigint; usd: number }>();
    for (const chain of chains) {
      if (chain.testnet) continue;
      const tokens =
        tokensByNetwork.get(chain.chainId) ??
        new Map<string, NativeAndErc20Token>();
      for (const token of tokensByChain.get(chain.chainId) ?? []) {
        const { tokenInfo } = token;
        if (
          tokenInfo.type === EVMSmartContractType.ERC20 &&
          (tokenInfo.possibleSpam ||
            tokenInfo.verifiedContract !== true ||
            tokenInfo.isUserDefinedMetadata)
        ) {
          continue;
        }

        const usd = PortfolioEvmBalancesUtils.getTokenUsdValue(token);
        if (usd === null || usd <= 0) continue;

        const key = getTokenKey(token);
        if (!tokens.has(key)) tokens.set(key, token);
        balances.set(`${chain.chainId}:${key}`, { amount: token.balance, usd });
      }
      if (tokens.size > 0) tokensByNetwork.set(chain.chainId, tokens);
    }
    return {
      address,
      failedChains,
      balances,
      usd: sumUsd([...balances.values()].map(({ usd }) => usd)),
    };
  });

  const groups = chains.flatMap((chain) => {
    const tokens = tokensByNetwork.get(chain.chainId);
    if (!tokens?.size) return [];

    const symbolCounts = new Map<string, number>();
    for (const { tokenInfo } of tokens.values()) {
      const symbol = tokenInfo.symbol.toLowerCase();
      symbolCounts.set(symbol, (symbolCounts.get(symbol) ?? 0) + 1);
    }
    const columns = [...tokens].map(([key, token]) => {
      const { symbol } = token.tokenInfo;
      return {
        key: `${chain.chainId}:${key}`,
        chainId: chain.chainId,
        label:
          key !== 'native' && (symbolCounts.get(symbol.toLowerCase()) ?? 0) > 1
            ? `${symbol} · ${EvmFormatUtils.formatAddress(key)}`
            : symbol,
        contractAddress: key !== 'native' ? key : undefined,
        decimals: PortfolioEvmBalancesUtils.getTokenDecimals(token),
        isNative: key === 'native',
      };
    });
    columns.sort(
      (left, right) =>
        Number(right.isNative) - Number(left.isNative) ||
        left.label.localeCompare(right.label),
    );
    return [{ chain, columns }];
  });

  return {
    rows,
    groups,
    columns: groups.flatMap(({ columns }) => columns),
    totalUsd: sumUsd(rows.map(({ usd }) => usd)),
  };
};

const EvmAccountsTable = ({
  data,
  accounts,
}: {
  data: EvmAccountsPortfolio;
  accounts: EvmMatrixAccount[];
}) => {
  const { rows, groups, columns, totalUsd } = useMemo(
    () => getEvmMatrix(data),
    [data],
  );
  const title = I18nUtils.getMessage('portfolio_evm_accounts');
  const accountsByAddress = new Map(
    accounts.map((account) => [account.address, account]),
  );
  const failedNames = data.chains
    .filter(
      ({ chainId, testnet }) =>
        !testnet && rows.some(({ failedChains }) => failedChains.has(chainId)),
    )
    .map(({ name }) => name);
  const totalUsdLabel = I18nUtils.getMessage(
    'portfolio_table_column_sticky_total_usd',
  );

  const renderTable = (selectedKeys: ReadonlySet<string>) => {
    const visibleRows = selectedKeys.size
      ? rows.filter(({ address }) => selectedKeys.has(address))
      : rows;
    const columnTotals = columns.map((column) => {
      const balances = visibleRows.flatMap((row) => {
        const balance = row.balances.get(column.key);
        return balance ? [balance] : [];
      });
      return {
        ...column,
        amount: balances.reduce(
          (total, balance) => total + balance.amount,
          BigInt(0),
        ),
        usd: sumUsd(balances.map(({ usd }) => usd)),
        unavailable:
          balances.length === 0 &&
          visibleRows.some((row) => row.failedChains.has(column.chainId)),
      };
    });

    return (
      <table
        aria-label={title}
        className="portfolio-account-matrix__grouped-table">
        <colgroup span={1} />
        {groups.map(({ chain, columns }) => (
          <colgroup key={chain.chainId} span={columns.length} />
        ))}
        <colgroup span={1} />
        <thead>
          <tr>
            <th scope="col" rowSpan={groups.length ? 2 : 1}>
              {I18nUtils.getMessage('portfolio_table_column_header_account')}
            </th>
            {groups.map(({ chain, columns }) => (
              <th key={chain.chainId} scope="colgroup" colSpan={columns.length}>
                {chain.name}
              </th>
            ))}
            <th scope="col" rowSpan={groups.length ? 2 : 1}>
              {totalUsdLabel}
            </th>
          </tr>
          {groups.length > 0 && (
            <tr>
              {columns.map(({ key, label, contractAddress }) => (
                <th key={key} scope="col" title={contractAddress}>
                  {label}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {visibleRows.map(({ address, balances, usd, failedChains }) => {
            const account = accountsByAddress.get(address);
            return (
              <tr key={address}>
                <th scope="row" title={address}>
                  <span className="portfolio-account-row portfolio-account-matrix__wallet">
                    <PortfolioAccountAvatar kind="evm" address={address} />
                    <span className="portfolio-account-matrix__wallet-names">
                      {account && (
                        <span className="portfolio-account-matrix__seed-name">
                          {account.seedName}
                        </span>
                      )}
                      <span>
                        {account?.label ??
                          EvmFormatUtils.formatAddress(address)}
                      </span>
                    </span>
                  </span>
                </th>
                {columns.map(({ key, chainId, decimals }) => {
                  const balance = balances.get(key);
                  return (
                    <td key={key}>
                      {failedChains.has(chainId)
                        ? '—'
                        : balance?.amount
                        ? formatBalance(balance.amount, decimals)
                        : '-'}
                    </td>
                  );
                })}
                <td>{formatUsd(usd)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              {I18nUtils.getMessage('portfolio_table_column_sticky_totals')}
            </th>
            {columnTotals.map(({ key, amount, decimals, unavailable }) => (
              <td key={key}>
                {unavailable ? '—' : formatBalance(amount, decimals)}
              </td>
            ))}
            <td>-</td>
          </tr>
          <tr>
            <th scope="row">{totalUsdLabel}</th>
            {columnTotals.map(({ key, usd }) => (
              <td key={key}>{formatUsd(usd)}</td>
            ))}
            <td>{formatUsd(sumUsd(visibleRows.map(({ usd }) => usd)))}</td>
          </tr>
        </tfoot>
      </table>
    );
  };

  return (
    <>
      {failedNames.length > 0 && (
        <div className="portfolio-status" role="status">
          {I18nUtils.getMessage('portfolio_partial_load_error', [
            failedNames.join(', '),
          ])}
        </div>
      )}
      <PortfolioAccountMatrix
        accounts={accounts.map(({ address, label, seedName }) => ({
          key: address,
          label,
          detail: `${seedName} · ${EvmFormatUtils.formatAddress(address)}`,
        }))}
        filterKey={LocalStorageKeyEnum.PORTFOLIO_EVM_FILTER}
        title={title}
        totalUsd={formatUsd(totalUsd)}
        totalTestId="portfolio-evm-accounts-total">
        {renderTable}
      </PortfolioAccountMatrix>
    </>
  );
};

interface Props {
  state: EvmAccountsPortfolioState;
  accounts: EvmMatrixAccount[];
}

export const PortfolioEvmAccountsSection = ({ state, accounts }: Props) => {
  if (state.status === 'loading') {
    return (
      <div
        className="rotating-logo-wrapper portfolio-account-matrix__loading"
        role="status"
        aria-busy="true">
        <RotatingLogoComponent />
        <span>
          {I18nUtils.getMessage('popup_html_evm_loading_balances')}
          {state.progress && ` ${state.progress.index}/${accounts.length}`}
        </span>
      </div>
    );
  }

  if (
    state.status === 'ready' &&
    state.data.accounts.some(({ tokensByChain }) => tokensByChain.size > 0)
  ) {
    return <EvmAccountsTable data={state.data} accounts={accounts} />;
  }

  const messageKey =
    state.status === 'empty'
      ? 'no_account_found_on_portfolio_error'
      : state.status === 'ready' && state.data.chains.length === 0
      ? 'portfolio_no_assets'
      : 'portfolio_load_error';
  return (
    <div className="portfolio-status" role="status">
      {I18nUtils.getMessage(messageKey)}
    </div>
  );
};
