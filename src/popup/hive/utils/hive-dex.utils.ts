import {
  HiveDexBalancesResponse,
  HiveDexMarketsResponse,
  HiveDexTokenBalance,
  HiveDexTokensResponse,
} from '@interfaces/hive-dex.interface';
import { BaseApi } from 'src/api/base';
import Config from 'src/config';
import Logger from 'src/utils/logger.utils';

const getFromRpc = async <T>(rpc: string, path: string): Promise<T> => {
  const response = await BaseApi.getWithResponse(
    `${rpc}${path}`,
    AbortSignal.timeout(Config.hiveDex.timeoutMs),
  );
  if (response.status !== 200 || !response.data) {
    throw new Error(`${path} returned HTTP ${response.status}`);
  }
  return response.data as T;
};

const formatRawAmount = (rawAmount: string | undefined, precision: number) => {
  if (!rawAmount) return '0';
  if (!/^\d+$/.test(rawAmount)) {
    throw new Error('HiveDEX returned an invalid amount');
  }
  if (precision === 0) return rawAmount;
  const digits = rawAmount.padStart(precision + 1, '0');
  return `${digits.slice(0, -precision)}.${digits.slice(-precision)}`;
};

const getTotalAmount = (token: HiveDexTokenBalance) =>
  parseFloat(token.balance) +
  parseFloat(token.staked) +
  parseFloat(token.pendingUnstake) +
  parseFloat(token.delegatedOut);

const getValueInHive = (token: HiveDexTokenBalance) =>
  getTotalAmount(token) * (token.priceInHive ?? 0);

const getTokenBalancesFromRpc = async (
  rpc: string,
  username: string,
): Promise<HiveDexTokenBalance[]> => {
  const [amounts, { tokens }, { markets }] = await Promise.all([
    getFromRpc<HiveDexBalancesResponse>(
      rpc,
      `/v1/balances/${encodeURIComponent(username)}`,
    ),
    getFromRpc<HiveDexTokensResponse>(rpc, '/v1/tokens'),
    getFromRpc<HiveDexMarketsResponse>(rpc, '/v1/markets'),
    // Replies with an error status when the node is behind the chain.
    getFromRpc<unknown>(rpc, '/health'),
  ]);

  return tokens
    .map(({ symbol, issuer, precision, metadata }) => {
      const market = markets.find((m) => m.symbol === symbol);
      const isTraded = Number(market?.volume_24h_hive) > 0;
      return {
        symbol,
        name: metadata?.name?.trim() || symbol,
        issuer,
        icon: metadata?.icon_url ?? '',
        precision,
        balance: formatRawAmount(amounts.balances[symbol], precision),
        staked: formatRawAmount(amounts.staked[symbol], precision),
        pendingUnstake: formatRawAmount(
          amounts.pending_unstake[symbol],
          precision,
        ),
        delegatedIn: formatRawAmount(amounts.delegated_in[symbol], precision),
        delegatedOut: formatRawAmount(amounts.delegated_out[symbol], precision),
        priceInHive: isTraded
          ? (market?.last_price_hive ?? undefined)
          : undefined,
      };
    })
    .filter(
      (token) => getTotalAmount(token) > 0 || parseFloat(token.delegatedIn) > 0,
    )
    .sort(
      (a, b) =>
        getValueInHive(b) - getValueInHive(a) ||
        a.symbol.localeCompare(b.symbol),
    );
};

const getTokenBalances = async (
  username: string,
): Promise<HiveDexTokenBalance[]> => {
  let lastError: unknown;
  for (const rpc of Config.hiveDex.rpcs) {
    try {
      return await getTokenBalancesFromRpc(rpc, username);
    } catch (error) {
      Logger.warn(
        `HiveDEX balances unavailable (${rpc}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      lastError = error;
    }
  }
  throw lastError;
};

export const HiveDexUtils = {
  getTokenBalances,
  getTotalAmount,
};
