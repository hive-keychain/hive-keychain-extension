import type { ExtendedAccount } from '@hiveio/dhive';
import type { CurrencyPrices } from '@interfaces/bittrex.interface';
import type { Token, TokenBalance, TokenMarket } from '@interfaces/tokens.interface';
import CurrencyPricesUtils from '@popup/hive/utils/currency-prices.utils';
import { DynamicGlobalPropertiesUtils } from '@popup/hive/utils/dynamic-global-properties.utils';
import { HiveEngineConfigUtils } from '@popup/hive/utils/hive-engine-config.utils';
import { HiveInternalMarketUtils } from '@popup/hive/utils/hive-internal-market.utils';
import { HiveTxUtils } from '@popup/hive/utils/hive-tx.utils';
import TokensUtils from '@popup/hive/utils/tokens.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import Config from 'src/config';
import type { UserPortfolio } from 'src/portfolio/portfolio.interface';
import { AsyncUtils } from 'src/utils/async.utils';
import FormatUtils from 'src/utils/format.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import { PortfolioUtils } from 'src/utils/porfolio.utils';

jest.mock('@popup/hive/utils/tokens.utils', () => ({
  __esModule: true,
  default: {
    getHiveEngineTokenValue: jest.fn().mockReturnValue(42.5),
    getHiveEngineTokenPrice: jest.fn().mockReturnValue(0.85),
    getUserBalance: jest.fn().mockResolvedValue([]),
    getTokensMarket: jest.fn().mockResolvedValue([]),
    getAllTokens: jest.fn().mockResolvedValue([]),
  },
}));

describe('porfolio.utils', () => {
  describe('getOrderedTokenFullList', () => {
    it('orders symbols by maximum usd value across accounts (descending)', () => {
      const portfolio: UserPortfolio[] = [
        {
          account: 'a',
          balances: [
            { symbol: 'AAA', balance: 0, usdValue: 5 },
            { symbol: 'BBB', balance: 0, usdValue: 100 },
          ],
          totalHive: 0,
          totalUSD: 0,
        },
        {
          account: 'b',
          balances: [
            { symbol: 'AAA', balance: 0, usdValue: 50 },
            { symbol: 'BBB', balance: 0, usdValue: 1 },
          ],
          totalHive: 0,
          totalUSD: 0,
        },
      ];

      expect(
        PortfolioUtils.getOrderedTokenFullList(['AAA', 'BBB'], portfolio),
      ).toEqual(['BBB', 'AAA']);
    });

    it('treats missing token balances as 0 for ordering', () => {
      const portfolio: UserPortfolio[] = [
        {
          account: 'only',
          balances: [{ symbol: 'X', balance: 0, usdValue: 3 }],
          totalHive: 0,
          totalUSD: 0,
        },
      ];

      expect(PortfolioUtils.getOrderedTokenFullList(['X', 'Y'], portfolio)).toEqual(
        ['X', 'Y'],
      );
    });
  });

  describe('sortHivePortfolioBalancesByDisplayOrder', () => {
    it('orders HIVE, HBD, and HP before Hive Engine tokens', () => {
      const balances = [
        { symbol: 'BEE', balance: 100, usdValue: 500 },
        { symbol: 'HP', balance: 50, usdValue: 200 },
        { symbol: 'HBD', balance: 10, usdValue: 10 },
        { symbol: 'DEC', balance: 1, usdValue: 1000 },
        { symbol: 'HIVE', balance: 5, usdValue: 5 },
      ];

      expect(
        PortfolioUtils.sortHivePortfolioBalancesByDisplayOrder(balances).map(
          (balance) => balance.symbol,
        ),
      ).toEqual(['HIVE', 'HBD', 'HP', 'DEC', 'BEE']);
    });

    it('sorts Hive Engine tokens by total value descending', () => {
      const balances = [
        { symbol: 'AAA', balance: 1, usdValue: 10 },
        { symbol: 'HIVE', balance: 1, usdValue: 1 },
        { symbol: 'BBB', balance: 1, usdValue: 50 },
        { symbol: 'CCC', balance: 1, usdValue: 25 },
      ];

      expect(
        PortfolioUtils.sortHivePortfolioBalancesByDisplayOrder(balances).map(
          (balance) => balance.symbol,
        ),
      ).toEqual(['HIVE', 'BBB', 'CCC', 'AAA']);
    });
  });

  describe('sortPortfolioDisplayItems', () => {
    it('sorts EVM portfolio rows by usd value descending', () => {
      const rows = [
        { symbol: 'MATIC', usdValue: 10 },
        { symbol: 'ETH', usdValue: 100 },
        { symbol: 'USDC', usdValue: 25 },
      ];

      expect(
        PortfolioUtils.sortPortfolioDisplayItems(rows, false).map(
          (row) => row.symbol,
        ),
      ).toEqual(['ETH', 'USDC', 'MATIC']);
    });

    it('uses Hive core token order when requested', () => {
      const rows = [
        { symbol: 'DEC', usdValue: 1000 },
        { symbol: 'HIVE', usdValue: 5 },
        { symbol: 'BEE', usdValue: 500 },
      ];

      expect(
        PortfolioUtils.sortPortfolioDisplayItems(rows, true).map(
          (row) => row.symbol,
        ),
      ).toEqual(['HIVE', 'DEC', 'BEE']);
    });
  });

  describe('getTotals', () => {
    it('sums balances and usd values per column symbol', () => {
      const data: UserPortfolio[] = [
        {
          account: 'u1',
          balances: [
            { symbol: 'HIVE', balance: 2, usdValue: 4 },
            { symbol: 'HBD', balance: 1, usdValue: 1 },
          ],
          totalHive: 0,
          totalUSD: 0,
        },
        {
          account: 'u2',
          balances: [{ symbol: 'HIVE', balance: 3, usdValue: 6 }],
          totalHive: 0,
          totalUSD: 0,
        },
      ];

      expect(PortfolioUtils.getTotals(['HIVE', 'HBD'], data)).toEqual([
        { symbol: 'HIVE', balance: 5, usdValue: 10 },
        { symbol: 'HBD', balance: 1, usdValue: 1 },
      ]);
    });
  });

  describe('generateUserLayerTwoPortolio', () => {
    it('skips hidden symbols and aggregates balances using TokensUtils value', () => {
      const tokensBalance: TokenBalance[] = [
        {
          _id: 1,
          account: 'alice',
          symbol: 'KEEP',
          balance: '10',
          delegationsIn: '0',
          delegationsOut: '2',
          stake: '3',
          pendingUndelegations: '0',
          pendingUnstake: '0',
        },
        {
          _id: 2,
          account: 'alice',
          symbol: 'HIDDEN',
          balance: '99',
          delegationsIn: '0',
          delegationsOut: '0',
          stake: '0',
          pendingUndelegations: '0',
          pendingUnstake: '0',
        },
      ];

      const prices = {
        hive: { usd: 0.5 },
        hive_dollar: { usd: 1 },
      } as unknown as CurrencyPrices;

      const result = PortfolioUtils.generateUserLayerTwoPortolio(
        { username: 'alice', tokensBalance },
        prices,
        [] as TokenMarket[],
        [] as Token[],
        ['HIDDEN'],
      );

      expect(result).toEqual([
        {
          symbol: 'KEEP',
          balance: 10,
          usdValue: 42.5,
          priceUsd: 0.425,
          breakdown: {
            liquid: 10,
            stake: 3,
            delegationsIn: 0,
            delegationsOut: 2,
            pendingUnstake: 0,
            pendingUndelegations: 0,
          },
        },
      ]);
    });

    it('uses liquid as main amount and rounds breakdown like the wallet', () => {
      const tokensBalance: TokenBalance[] = [
        {
          _id: 1,
          account: 'alice',
          symbol: 'LASSECASH',
          balance: '0.00002287',
          delegationsIn: '1.00000001',
          delegationsOut: '0',
          stake: '96153.84635176',
          pendingUndelegations: '0',
          pendingUnstake: '100000.00020583',
        },
      ];

      const result = PortfolioUtils.generateUserLayerTwoPortolio(
        { username: 'alice', tokensBalance },
        {
          hive: { usd: 0.5 },
          hive_dollar: { usd: 1 },
        } as unknown as CurrencyPrices,
        [] as TokenMarket[],
        [{ symbol: 'LASSECASH', precision: 3 } as Token],
        [],
      );

      expect(result).toEqual([
        {
          symbol: 'LASSECASH',
          balance: 0,
          usdValue: 42.5,
          priceUsd: 0.425,
          breakdown: {
            liquid: 0,
            stake: 96153.846,
            delegationsIn: 1,
            delegationsOut: 0,
            pendingUnstake: 100000,
            pendingUndelegations: 0,
          },
        },
      ]);
    });
  });

  describe('loadAndSetRPCsAndApis', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('configures the Hive RPC and selected Hive Engine RPC from storage', async () => {
      const rpc = { uri: 'https://saved.rpc', testnet: false };
      const hiveEngineConfig = {
        rpc: 'https://engine.hive.pizza',
        accountHistoryApi: 'https://history.hive-engine.com',
        mainnet: 'ssc-mainnet-hive',
        maxSpread: 100,
      };
      jest
        .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
        .mockImplementation(async (key) => {
          if (key === LocalStorageKeyEnum.CURRENT_RPC) return rpc;
          if (key === LocalStorageKeyEnum.HIVE_ENGINE_ACTIVE_CONFIG) {
            return hiveEngineConfig;
          }
          return undefined;
        });
      const setRpc = jest.spyOn(HiveTxUtils, 'setRpc').mockResolvedValue(undefined);
      const setActiveApi = jest
        .spyOn(HiveEngineConfigUtils, 'setActiveApi')
        .mockImplementation();

      await PortfolioUtils.loadAndSetRPCsAndApis();

      expect(setRpc).toHaveBeenCalledWith(rpc);
      expect(setActiveApi).toHaveBeenCalledWith(hiveEngineConfig.rpc);
    });

    it('falls back to Config.rpc.DEFAULT when no RPC is stored', async () => {
      jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockResolvedValue(undefined);
      const setRpc = jest.spyOn(HiveTxUtils, 'setRpc').mockResolvedValue(undefined);

      await PortfolioUtils.loadAndSetRPCsAndApis();

      expect(setRpc).toHaveBeenCalledWith(Config.rpc.DEFAULT);
    });
  });

  describe('getPortfolio', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('counts savings and open orders in owned HIVE and HBD but not in spendable balances', async () => {
      jest.spyOn(PortfolioUtils, 'loadAndSetRPCsAndApis').mockResolvedValue(undefined);
      jest
        .spyOn(DynamicGlobalPropertiesUtils, 'getDynamicGlobalProperties')
        .mockResolvedValue({
          total_vesting_fund_hive: '1000000',
          total_vesting_shares: '1000000000000',
        } as any);
      jest.spyOn(CurrencyPricesUtils, 'getPrices').mockResolvedValue({
        hive: { usd: 2 },
        hive_dollar: { usd: 1 },
      } as CurrencyPrices);
      (TokensUtils.getUserBalance as jest.Mock).mockResolvedValue([]);
      (TokensUtils.getTokensMarket as jest.Mock).mockResolvedValue([]);
      (TokensUtils.getAllTokens as jest.Mock).mockClear();
      const loadTokens = jest.fn().mockResolvedValue([]);
      jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockImplementation(
        async (key) => {
          if (key === LocalStorageKeyEnum.HIDDEN_TOKENS) return [];
          return undefined;
        },
      );
      jest
        .spyOn(HiveInternalMarketUtils, 'getHiveInternalMarketOrders')
        .mockResolvedValue({ hive: 1, hbd: 0.5 });
      jest.spyOn(FormatUtils, 'toHP').mockReturnValue(3);
      jest.spyOn(AsyncUtils, 'sleep').mockResolvedValue(undefined);

      const extended: ExtendedAccount = {
        name: 'alice',
        balance: '10.000 HIVE',
        savings_balance: '1.000 HIVE',
        hbd_balance: '2.000 HBD',
        savings_hbd_balance: '0.500 HBD',
        vesting_shares: '1000000.000000 VESTS',
      } as ExtendedAccount;

      const { portfolio, orderedTokenList, tokens } =
        await PortfolioUtils.getPortfolio([extended], { loadTokens });

      expect(orderedTokenList.slice(0, 3)).toEqual(['HIVE', 'HBD', 'HP']);
      expect(portfolio).toHaveLength(1);
      expect(portfolio[0].account).toBe('alice');
      const symbols = portfolio[0].balances.map((b) => b.symbol);
      expect(symbols).toContain('HIVE');
      expect(symbols).toContain('HBD');
      expect(symbols).toContain('HP');
      const hiveBalance = portfolio[0].balances.find(
        (balance) => balance.symbol === 'HIVE',
      );
      const hbdBalance = portfolio[0].balances.find(
        (balance) => balance.symbol === 'HBD',
      );
      expect(hiveBalance?.balance).toBe(12);
      expect(hiveBalance?.spendableBalance).toBe(10);
      expect(hbdBalance?.balance).toBe(3);
      expect(hbdBalance?.spendableBalance).toBe(2);
      expect(portfolio[0].totalUSD).toBe(33);
      expect(portfolio[0].totalHive).toBe(16.5);
      expect(tokens).toEqual([]);
      expect(loadTokens).toHaveBeenCalledTimes(1);
      expect(TokensUtils.getAllTokens).not.toHaveBeenCalled();
      expect(AsyncUtils.sleep).not.toHaveBeenCalled();
    });

    it('starts independent Hive requests concurrently after RPC initialization', async () => {
      (TokensUtils.getUserBalance as jest.Mock).mockClear();
      (TokensUtils.getTokensMarket as jest.Mock).mockClear();
      jest
        .spyOn(PortfolioUtils, 'loadAndSetRPCsAndApis')
        .mockResolvedValue(undefined);
      let resolveGlobals: (value: any) => void = () => undefined;
      let resolvePrices: (value: CurrencyPrices) => void = () => undefined;
      let resolveBalances: (value: TokenBalance[]) => void = () => undefined;
      let resolveMarkets: (value: TokenMarket[]) => void = () => undefined;
      let resolveTokens: (value: Token[]) => void = () => undefined;
      let resolveHidden: (value: string[]) => void = () => undefined;
      let resolveOrders: (value: { hive: number; hbd: number }) => void =
        () => undefined;
      jest
        .spyOn(
          DynamicGlobalPropertiesUtils,
          'getDynamicGlobalProperties',
        )
        .mockImplementation(
          () => new Promise((resolve) => (resolveGlobals = resolve)),
        );
      jest
        .spyOn(CurrencyPricesUtils, 'getPrices')
        .mockImplementation(
          () => new Promise((resolve) => (resolvePrices = resolve)),
        );
      (TokensUtils.getUserBalance as jest.Mock).mockImplementation(
        () => new Promise((resolve) => (resolveBalances = resolve)),
      );
      (TokensUtils.getTokensMarket as jest.Mock).mockImplementation(
        () => new Promise((resolve) => (resolveMarkets = resolve)),
      );
      const loadTokens = jest.fn(
        () => new Promise<Token[]>((resolve) => (resolveTokens = resolve)),
      );
      jest
        .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
        .mockImplementation(
          () => new Promise((resolve) => (resolveHidden = resolve)),
        );
      jest
        .spyOn(HiveInternalMarketUtils, 'getHiveInternalMarketOrders')
        .mockImplementation(
          () => new Promise((resolve) => (resolveOrders = resolve)),
        );
      jest.spyOn(FormatUtils, 'toHP').mockReturnValue(0);

      const portfolioPromise = PortfolioUtils.getPortfolio(
        [
          {
            name: 'alice',
            balance: '0.000 HIVE',
            savings_balance: '0.000 HIVE',
            hbd_balance: '0.000 HBD',
            savings_hbd_balance: '0.000 HBD',
            vesting_shares: '0.000000 VESTS',
          } as ExtendedAccount,
        ],
        { loadTokens },
      );
      await Promise.resolve();
      await Promise.resolve();

      expect(
        DynamicGlobalPropertiesUtils.getDynamicGlobalProperties,
      ).toHaveBeenCalledTimes(1);
      expect(CurrencyPricesUtils.getPrices).toHaveBeenCalledTimes(1);
      expect(TokensUtils.getUserBalance).toHaveBeenCalledTimes(1);
      expect(TokensUtils.getTokensMarket).toHaveBeenCalledTimes(1);
      expect(loadTokens).toHaveBeenCalledTimes(1);
      expect(LocalStorageUtils.getValueFromLocalStorage).toHaveBeenCalledTimes(1);
      expect(
        HiveInternalMarketUtils.getHiveInternalMarketOrders,
      ).toHaveBeenCalledTimes(1);

      resolveGlobals({
        total_vesting_fund_hive: '1',
        total_vesting_shares: '1',
      });
      resolvePrices({
        hive: { usd: 1 },
        hive_dollar: { usd: 1 },
      } as CurrencyPrices);
      resolveBalances([]);
      resolveMarkets([]);
      resolveTokens([]);
      resolveHidden([]);
      resolveOrders({ hive: 0, hbd: 0 });

      await expect(portfolioPromise).resolves.toMatchObject({
        orderedTokenList: ['HIVE', 'HBD', 'HP'],
        tokens: [],
      });
    });
  });
});
