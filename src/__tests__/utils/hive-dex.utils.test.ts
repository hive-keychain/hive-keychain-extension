import { HiveDexUtils } from '@popup/hive/utils/hive-dex.utils';
import { BaseApi } from 'src/api/base';
import Config from 'src/config';
import Logger from 'src/utils/logger.utils';

const [firstRpc, secondRpc] = Config.hiveDex.rpcs;

const token = (symbol: string, precision: number, metadata?: object) => ({
  symbol,
  precision,
  issuer: 'issuer',
  metadata,
});

const responses: Record<string, unknown> = {
  '/health': { ok: true },
  '/v1/tokens': {
    tokens: [
      token('BUBBLE', 3, {
        name: 'Hive Bubbles',
        icon_url: 'https://a.b/c.png',
      }),
      token('SWAP', 8),
      token('WHOLE', 0),
      token('IDLE', 3),
      token('NONE', 3),
    ],
  },
  '/v1/markets': {
    markets: [
      { symbol: 'BUBBLE', last_price_hive: 0.001, volume_24h_hive: '30490' },
      { symbol: 'SWAP', last_price_hive: 0.13, volume_24h_hive: '1550591' },
      { symbol: 'IDLE', last_price_hive: 900, volume_24h_hive: '0' },
    ],
  },
  '/v1/balances/user': {
    balances: { BUBBLE: '1108', SWAP: '5', IDLE: '1000' },
    staked: { SWAP: '43581112' },
    pending_unstake: { SWAP: '100000000' },
    delegated_in: { WHOLE: '7' },
    delegated_out: { SWAP: '2763913304586' },
  },
};

describe('hive-dex.utils tests:\n', () => {
  let failingRpcs: string[];
  let overrides: Record<string, unknown>;
  let requestedUrls: string[];

  beforeEach(() => {
    failingRpcs = [];
    overrides = {};
    requestedUrls = [];
    jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    jest.spyOn(BaseApi, 'getWithResponse').mockImplementation(async (url) => {
      requestedUrls.push(url);
      const rpc = Config.hiveDex.rpcs.find((r) => url.startsWith(r))!;
      const path = url.slice(rpc.length);
      return failingRpcs.includes(rpc) && path === '/health'
        ? { status: 503, data: { ok: false } }
        : { status: 200, data: { ...responses, ...overrides }[path] };
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('converts raw amounts with the precision of each token', async () => {
    const tokens = await HiveDexUtils.getTokenBalances('user');
    const swap = tokens.find((t) => t.symbol === 'SWAP');
    expect(swap).toMatchObject({
      balance: '0.00000005',
      staked: '0.43581112',
      pendingUnstake: '1.00000000',
      delegatedIn: '0',
      delegatedOut: '27639.13304586',
      priceInHive: 0.13,
    });
    expect(tokens.find((t) => t.symbol === 'BUBBLE')).toMatchObject({
      name: 'Hive Bubbles',
      icon: 'https://a.b/c.png',
      balance: '1.108',
    });
    expect(tokens.find((t) => t.symbol === 'WHOLE')?.delegatedIn).toBe('7');
  });

  it('orders by value and leaves out tokens that the account does not have', async () => {
    const tokens = await HiveDexUtils.getTokenBalances('user');
    expect(tokens.map((t) => t.symbol)).toEqual([
      'SWAP',
      'BUBBLE',
      'IDLE',
      'WHOLE',
    ]);
  });

  it('gives no price to a token without trades in the last 24 hours', async () => {
    const tokens = await HiveDexUtils.getTokenBalances('user');
    expect(
      tokens.find((t) => t.symbol === 'IDLE')?.priceInHive,
    ).toBeUndefined();
  });

  it('uses the next node when a node is behind the chain', async () => {
    failingRpcs = [firstRpc];
    const tokens = await HiveDexUtils.getTokenBalances('user');
    expect(tokens).toHaveLength(4);
    expect(requestedUrls).toContain(`${secondRpc}/v1/balances/user`);
  });

  it('does not contact other nodes when the first one replies', async () => {
    await HiveDexUtils.getTokenBalances('user');
    expect(requestedUrls.every((url) => url.startsWith(firstRpc))).toBe(true);
  });

  it('throws when no node is healthy', async () => {
    failingRpcs = Config.hiveDex.rpcs;
    await expect(HiveDexUtils.getTokenBalances('user')).rejects.toThrow('503');
  });

  it('throws instead of showing an invalid amount', async () => {
    overrides = {
      '/v1/balances/user': {
        ...(responses['/v1/balances/user'] as object),
        balances: { SWAP: '-1.5' },
      },
    };
    await expect(HiveDexUtils.getTokenBalances('user')).rejects.toThrow(
      'invalid amount',
    );
  });
});
