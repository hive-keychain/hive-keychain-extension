import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { PortfolioHiveAccountsSection } from 'src/portfolio/ui/portfolio-hive-accounts-section.component';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import { PortfolioLoadResult } from 'src/utils/porfolio.utils';

const data: PortfolioLoadResult = {
  portfolio: [
    {
      account: 'alice',
      balances: [
        { symbol: 'HIVE', balance: 5, usdValue: 10 },
        { symbol: 'HBD', balance: 0, usdValue: 0 },
        { symbol: 'HP', balance: 1, usdValue: 2 },
        {
          symbol: 'BEE',
          balance: 1,
          usdValue: 10,
          breakdown: {
            liquid: 1, stake: 2, delegationsOut: 3, delegationsIn: 100,
            pendingUnstake: 4, pendingUndelegations: 5,
          },
        },
      ],
      totalHive: 11,
      totalUSD: 22,
    },
    {
      account: 'bob',
      balances: [{ symbol: 'HIVE', balance: 10, usdValue: 20 }],
      totalHive: 10,
      totalUSD: 20,
    },
  ],
  orderedTokenList: ['HIVE', 'HBD', 'HP', 'BEE', 'HIDDEN'],
  tokens: [],
};

describe('PortfolioHiveAccountsSection', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows the owned Hive Engine amount, missing balances, and filtered totals', async () => {
    jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockResolvedValue(['alice', 'removed-account', 'alice', 42]);
    const saveFilter = jest.spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue();
    render(<PortfolioHiveAccountsSection state={{ status: 'ready', data }} accountCount={2} />);

    const table = screen.getByRole('table', { name: 'All Hive accounts' });
    expect(within(table).getAllByRole('columnheader').map(({ textContent }) => textContent)).toEqual([
      'Account', 'HIVE', 'HBD', 'HP', 'BEE', 'Total Hive', 'Total USD',
    ]);
    const removeAlice = await screen.findByRole('button', { name: 'Remove @alice from the account filter' });
    expect(within(table).queryByRole('rowheader', { name: '@bob' })).toBeNull();
    const alice = within(table).getByRole('rowheader', { name: '@alice' });
    expect(alice.querySelector('img')).toHaveAttribute('src', 'https://images.hive.blog/u/alice/avatar');
    expect(within(alice.closest('tr')!).getAllByRole('cell').map(({ textContent }) => textContent)).toEqual([
      '5.000', '-', '1.000', '15.000', '11.000', '22.00',
    ]);
    const footer = within(table).getByRole('rowheader', { name: 'Total USD' }).closest('tr')!;
    expect(within(footer).getAllByRole('cell').slice(-1)[0]).toHaveTextContent('22.00');
    expect(screen.getByTestId('portfolio-hive-accounts-total')).toHaveTextContent('$42.00');
    expect(table.closest('[role="region"]')).toHaveAttribute('tabindex', '0');

    const search = screen.getByRole('searchbox', { name: 'Filter account' });
    fireEvent.change(search, { target: { value: 'unknown' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(saveFilter).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: 'bo' } });
    fireEvent.click(screen.getByRole('button', { name: '@bob' }));
    expect(search).toHaveFocus();
    expect(saveFilter).toHaveBeenLastCalledWith(LocalStorageKeyEnum.PORTFOLIO_FILTER, ['alice', 'bob']);
    const bob = within(table).getByRole('rowheader', { name: '@bob' });
    expect(within(bob.closest('tr')!).getAllByRole('cell')[3]).toHaveTextContent('-');

    fireEvent.click(removeAlice);
    expect(saveFilter).toHaveBeenLastCalledWith(LocalStorageKeyEnum.PORTFOLIO_FILTER, ['bob']);
    expect(within(footer).getAllByRole('cell').slice(-1)[0]).toHaveTextContent('20.00');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(saveFilter).toHaveBeenLastCalledWith(LocalStorageKeyEnum.PORTFOLIO_FILTER, []);
    expect(within(footer).getAllByRole('cell').slice(-1)[0]).toHaveTextContent('42.00');
  });

  it('shows all accounts when the stored filter only contains stale names', async () => {
    jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockResolvedValue(['removed-account']);
    render(<PortfolioHiveAccountsSection state={{ status: 'ready', data }} accountCount={2} />);
    await waitFor(() => expect(screen.getByRole('searchbox')).toBeEnabled());
    expect(screen.getByRole('rowheader', { name: '@alice' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: '@bob' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('shows a load error independently of the Assets tab', () => {
    render(<PortfolioHiveAccountsSection state={{ status: 'error' }} accountCount={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Unable to load portfolio data.');
    expect(screen.queryByRole('table')).toBeNull();
  });
});
