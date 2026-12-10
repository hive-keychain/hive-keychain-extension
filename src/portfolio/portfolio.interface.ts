export interface UserPortfolio {
  account: string;
  balances: PortfolioBalance[];
  totalHive: number;
  totalUSD: number;
}

export interface PortfolioHiveEngineBalanceBreakdown {
  liquid: number;
  stake: number;
  delegationsIn: number;
  delegationsOut: number;
  pendingUnstake: number;
  pendingUndelegations: number;
}

export interface PortfolioBalance {
  symbol: string;
  balance: number;
  usdValue: number;
  priceUsd?: number | null;
  /** Liquid HIVE/HBD available to swap, excluding savings and open orders. */
  spendableBalance?: number;
  breakdown?: PortfolioHiveEngineBalanceBreakdown;
}
