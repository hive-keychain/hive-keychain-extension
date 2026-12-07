import { NativeAndErc20Token } from '@popup/evm/interfaces/active-account.interface';
import {
  EvmSmartContractInfoErc20,
  EVMSmartContractType,
} from '@popup/evm/interfaces/evm-tokens.interface';
import { EvmTransactionType } from '@popup/evm/interfaces/evm-transactions.interface';
import {
  ChainType,
  EvmChain,
} from '@popup/multichain/interfaces/chains.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { EvmAccountsPortfolio } from 'src/portfolio/portfolio-evm-accounts.hook';
import { PortfolioEvmAccountsSection } from 'src/portfolio/ui/portfolio-evm-accounts-section.component';
import LocalStorageUtils from 'src/utils/localStorage.utils';

const ethereum: EvmChain = {
  name: 'Ethereum',
  type: ChainType.EVM,
  logo: '',
  chainId: '0x1',
  rpcs: [],
  mainToken: 'ETH',
  defaultTransactionType: EvmTransactionType.EIP_1559,
};
const polygon = { ...ethereum, name: 'Polygon', chainId: '0x89' };
const sepolia = {
  ...ethereum,
  name: 'Sepolia',
  chainId: '0xaa36a7',
  testnet: true,
};
const token = (
  chain: EvmChain,
  contractAddress: string,
  balance: number,
  metadata: Partial<EvmSmartContractInfoErc20> = {},
): NativeAndErc20Token => ({
  balance: BigInt(balance) * BigInt(1000000),
  balanceInteger: balance,
  formattedBalance: String(balance),
  shortFormattedBalance: String(balance),
  tokenInfo: {
    name: 'USD Coin',
    symbol: 'USDC',
    chainId: chain.chainId,
    logo: '',
    backgroundColor: '',
    priceUsd: 1,
    contractAddress,
    type: EVMSmartContractType.ERC20,
    decimals: 6,
    possibleSpam: false,
    verifiedContract: true,
    isProxy: false,
    proxyTarget: null,
    validated: 1,
    ...metadata,
  },
});

describe('PortfolioEvmAccountsSection', () => {
  afterEach(() => jest.restoreAllMocks());

  it('separates matching symbols by network and contract and filters totals by wallet', async () => {
    const firstAddress = '0x1111111111111111111111111111111111111111';
    const secondAddress = '0x2222222222222222222222222222222222222222';
    const contractA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const contractB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const accounts = [
      {
        address: firstAddress,
        label: 'First wallet',
        seedName: 'Main wallet seed',
      },
      {
        address: secondAddress,
        label: 'Second wallet',
        seedName: 'Long-term savings and vault seed',
      },
    ];
    const data: EvmAccountsPortfolio = {
      chains: [ethereum, polygon, sepolia],
      accounts: [
        {
          address: firstAddress,
          tokensByChain: new Map([
            [
              ethereum.chainId,
              [token(ethereum, contractA, 2), token(ethereum, contractB, 5)],
            ],
            [polygon.chainId, [token(polygon, contractA, 7)]],
            [sepolia.chainId, [token(sepolia, contractA, 100)]],
          ]),
          failedChains: new Set(),
        },
        {
          address: secondAddress,
          tokensByChain: new Map([
            [ethereum.chainId, [token(ethereum, contractA, 3)]],
          ]),
          failedChains: new Set([polygon.chainId]),
        },
      ],
    };
    const loadFilter = jest
      .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockResolvedValue([]);
    const saveFilter = jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockResolvedValue();
    render(
      <PortfolioEvmAccountsSection
        state={{ status: 'ready', data }}
        accounts={accounts}
      />,
    );

    const table = screen.getByRole('table', { name: 'All EVM accounts' });
    expect(
      within(table).getByRole('columnheader', { name: 'Ethereum' }),
    ).toHaveAttribute('colspan', '2');
    expect(
      within(table).getByRole('columnheader', { name: 'Polygon' }),
    ).toHaveAttribute('colspan', '1');
    expect(
      within(table).getByRole('columnheader', { name: /USDC · 0xaaaaa/ }),
    ).toHaveAttribute('title', contractA);
    expect(
      within(table).getByRole('columnheader', { name: /USDC · 0xbbbbb/ }),
    ).toHaveAttribute('title', contractB);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Some networks could not be loaded: Polygon',
    );
    expect(
      screen.getByTestId('portfolio-evm-accounts-total'),
    ).toHaveTextContent('$17.00');

    const secondRow = within(table)
      .getByRole('rowheader', { name: /Second wallet/ })
      .closest('tr')!;
    const names = within(secondRow).getByText(
      'Long-term savings and vault seed',
    ).parentElement;
    expect(Array.from(names!.children, (name) => name.textContent)).toEqual([
      'Long-term savings and vault seed',
      'Second wallet',
    ]);
    expect(
      within(secondRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['3', '-', '—', '$3.00']);
    const totals = within(table)
      .getByRole('rowheader', { name: 'Total' })
      .closest('tr')!;
    expect(
      within(totals)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['5', '5', '7', '-']);
    expect(
      within(table).queryByRole('columnheader', { name: 'Sepolia' }),
    ).toBeNull();

    const search = screen.getByRole('searchbox');
    await waitFor(() => expect(search).toBeEnabled());
    expect(loadFilter).toHaveBeenCalledWith(
      LocalStorageKeyEnum.PORTFOLIO_EVM_FILTER,
    );
    fireEvent.change(search, { target: { value: secondAddress } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(
      saveFilter,
    ).toHaveBeenCalledWith(LocalStorageKeyEnum.PORTFOLIO_EVM_FILTER, [
      secondAddress,
    ]);
    expect(
      within(table).queryByRole('rowheader', { name: /First wallet/ }),
    ).toBeNull();
    const usdTotals = within(table)
      .getByRole('rowheader', { name: 'Total USD' })
      .closest('tr')!;
    expect(within(usdTotals).getAllByRole('cell').at(-1)).toHaveTextContent(
      '$3.00',
    );
    expect(
      screen.getByTestId('portfolio-evm-accounts-total'),
    ).toHaveTextContent('$17.00');
  });

  it('excludes zero-value, spam, and unverified holdings from columns and totals', () => {
    const address = '0x1111111111111111111111111111111111111111';
    const contract = (index: number) =>
      `0x${index.toString(16).padStart(40, '0')}`;
    const accounts = [{ address, label: 'Account 1', seedName: 'Seed 1' }];
    jest
      .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockResolvedValue([]);
    const data: EvmAccountsPortfolio = {
      chains: [ethereum, polygon],
      accounts: [
        {
          address,
          failedChains: new Set(),
          tokensByChain: new Map([
            [
              ethereum.chainId,
              [
                token(ethereum, contract(1), 3),
                token(ethereum, contract(2), 100, {
                  symbol: 'UNPRICED',
                  priceUsd: null,
                }),
                token(ethereum, contract(3), 100, {
                  symbol: 'WORTHLESS',
                  priceUsd: 0,
                }),
                token(ethereum, contract(4), 0, { symbol: 'EMPTY' }),
                token(ethereum, contract(5), 100, {
                  symbol: 'SPAM',
                  possibleSpam: true,
                }),
                token(ethereum, contract(6), 100, {
                  symbol: 'UNVERIFIED',
                  verifiedContract: false,
                }),
                token(ethereum, contract(8), 100, {
                  symbol: 'CUSTOM',
                  isUserDefinedMetadata: true,
                }),
              ],
            ],
            [
              polygon.chainId,
              [token(polygon, contract(7), 100, { priceUsd: null })],
            ],
          ]),
        },
      ],
    };
    render(
      <PortfolioEvmAccountsSection
        state={{ status: 'ready', data }}
        accounts={accounts}
      />,
    );

    const table = screen.getByRole('table', { name: 'All EVM accounts' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Account', 'Ethereum', 'Total USD', 'USDC']);
    expect(
      screen.getByTestId('portfolio-evm-accounts-total'),
    ).toHaveTextContent('$3.00');
  });
});
