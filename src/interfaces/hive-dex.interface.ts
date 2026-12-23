/** Amounts are whole tokens, as decimal strings. */
export interface HiveDexTokenBalance {
  symbol: string;
  name: string;
  issuer: string;
  icon: string;
  precision: number;
  balance: string;
  staked: string;
  pendingUnstake: string;
  delegatedIn: string;
  delegatedOut: string;
  /** Undefined when the token was not traded in the last 24 hours. */
  priceInHive?: number;
}

type HiveDexRawAmounts = Record<string, string>;

/** Raw amounts are integers in the smallest unit of the token. */
export interface HiveDexBalancesResponse {
  balances: HiveDexRawAmounts;
  staked: HiveDexRawAmounts;
  pending_unstake: HiveDexRawAmounts;
  delegated_in: HiveDexRawAmounts;
  delegated_out: HiveDexRawAmounts;
}

export interface HiveDexTokensResponse {
  tokens: {
    symbol: string;
    issuer: string;
    precision: number;
    metadata?: { name?: string; icon_url?: string };
  }[];
}

export interface HiveDexMarketsResponse {
  markets: {
    symbol: string;
    last_price_hive: number | null;
    volume_24h_hive: string;
  }[];
}
