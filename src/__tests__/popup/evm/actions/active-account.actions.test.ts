import { EvmActionType } from '@popup/evm/actions/action-type.evm.enum';
import {
  loadEvmActiveAccount,
  loadEvmActiveAccountNfts,
  loadEvmHistory,
  loadMoreNftsInActiveAccount,
  loadMoreTokensInActiveAccount,
} from '@popup/evm/actions/active-account.actions';
import { EVMSmartContractType } from '@popup/evm/interfaces/evm-tokens.interface';
import { EvmDiscoveryCacheUtils } from '@popup/evm/utils/evm-discovery-cache.utils';
import {
  CatchupStatus,
  DiscoveredNftsResponse,
  EvmLightNodeUtils,
  PricingStatus,
} from '@popup/evm/utils/evm-light-node.utils';
import { EvmLocalHistoryUtils } from '@popup/evm/utils/evm-local-history.utils';
import { EvmTokensHistoryUtils } from '@popup/evm/utils/evm-tokens-history.utils';
import { EvmTokensUtils } from '@popup/evm/utils/evm-tokens.utils';
import {
  ChainType,
  EvmChain,
} from '@popup/multichain/interfaces/chains.interface';
import { HDNodeWallet } from 'ethers';
import {
  getFakeStore,
  initialEmptyStateStore,
} from 'src/__tests__/utils-for-testing/fake-store';

const baseEvmChain: EvmChain = {
  name: 'Ethereum',
  type: ChainType.EVM,
  logo: '',
  chainId: '0x1',
  rpcs: [{ url: 'https://rpc.example', isDefault: true }],
  mainToken: 'ETH',
  defaultTransactionType: 2 as any,
};

const customEvmChain: EvmChain = {
  ...baseEvmChain,
  name: 'Local',
  chainId: '0x539',
  isCustom: true,
};

const wallet = {
  address: '0x1111111111111111111111111111111111111111',
} as HDNodeWallet;
const otherWallet = {
  address: '0x2222222222222222222222222222222222222222',
} as HDNodeWallet;

const discoveredNftsResponse: DiscoveredNftsResponse = {
  chainId: 1,
  address: wallet.address,
  catchupStatus: CatchupStatus.DONE,
  collections: [
    {
      contractAddress: '0x00000000000000000000000000000000000000aa',
      contractType: 'ERC721',
      name: 'Collection',
      symbol: 'NFT',
      verifiedContract: true,
      possibleSpam: false,
      nfts: [
        {
          tokenId: '1',
          balance: '1',
          name: 'NFT #1',
          imageUrl: 'https://cdn.example/nft.png',
        },
      ],
    },
  ],
};

describe('EVM active-account.actions (custom chain)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest
      .spyOn(EvmLightNodeUtils, 'reconcileRegistrationState')
      .mockResolvedValue(undefined);
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredTokens').mockResolvedValue({
      address: wallet.address,
      chainId: '1',
      tokens: [],
      catchupStatus: CatchupStatus.DONE,
      pricingStatus: PricingStatus.READY,
    });
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredNfts').mockResolvedValue({
      address: wallet.address,
      chainId: 1,
      collections: [],
      catchupStatus: CatchupStatus.DONE,
    });
    jest
      .spyOn(EvmDiscoveryCacheUtils, 'saveDiscoveredTokens')
      .mockResolvedValue(undefined as any);
    jest
      .spyOn(EvmDiscoveryCacheUtils, 'getDiscoveredTokens')
      .mockResolvedValue(null);
    jest
      .spyOn(EvmDiscoveryCacheUtils, 'saveDiscoveredNfts')
      .mockResolvedValue(undefined as any);
    jest
      .spyOn(EvmDiscoveryCacheUtils, 'getDiscoveredNfts')
      .mockResolvedValue(null);
    jest.spyOn(EvmTokensHistoryUtils, 'fetchHistory2').mockResolvedValue({
      events: [],
      nextCursor: null,
      fullyFetch: true,
    });
    jest
      .spyOn(EvmLocalHistoryUtils, 'getLocalUserHistoryForCustomChain')
      .mockResolvedValue({
        events: [],
        nextCursor: null,
        fullyFetch: true,
      });
    jest
      .spyOn(EvmTokensUtils, 'getCustomErc20TokenInfos')
      .mockResolvedValue([]);
    jest
      .spyOn(EvmTokensUtils, 'getCustomNftCollectionsForWallet')
      .mockResolvedValue([]);
    jest.spyOn(EvmTokensUtils, 'getTokenBalances').mockResolvedValue([]);
  });

  it('loadEvmActiveAccount skips Light Node register and discovery for custom chains', async () => {
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(customEvmChain, wallet));

    expect(EvmLightNodeUtils.reconcileRegistrationState).not.toHaveBeenCalled();
    expect(EvmLightNodeUtils.getDiscoveredTokens).not.toHaveBeenCalled();
    expect(EvmLightNodeUtils.getDiscoveredNfts).not.toHaveBeenCalled();
    expect(
      EvmLocalHistoryUtils.getLocalUserHistoryForCustomChain,
    ).toHaveBeenCalledWith(customEvmChain.chainId, wallet.address);
    expect(EvmTokensUtils.getTokenBalances).toHaveBeenCalled();
    const tokenBalancesCall = (EvmTokensUtils.getTokenBalances as jest.Mock)
      .mock.calls[0];
    expect(tokenBalancesCall[2]).toHaveLength(1);
    expect(tokenBalancesCall[2][0].type).toBe('NATIVE');
    expect(tokenBalancesCall[2][0].symbol).toBe(customEvmChain.mainToken);

    const { activeAccount } = store.getState().evm;
    expect(activeAccount.nfts.initialized).toBe(true);
    expect(activeAccount.nfts.loading).toBe(false);
    expect(activeAccount.history.initialized).toBe(true);
    expect(activeAccount.history.loading).toBe(false);
    expect(activeAccount.history.value.fullyFetch).toBe(true);
    expect(activeAccount.isReady).toBe(true);
  });

  it('loadEvmActiveAccount includes saved custom NFTs for custom chains', async () => {
    (
      EvmTokensUtils.getCustomNftCollectionsForWallet as jest.Mock
    ).mockResolvedValue([
      {
        tokenInfo: {
          type: 'ERC721',
          name: 'Custom Collection',
          symbol: 'NFT',
          logo: '',
          chainId: customEvmChain.chainId,
          backgroundColor: '',
          priceUsd: 0,
          contractAddress: '0x00000000000000000000000000000000000000cc',
          possibleSpam: false,
          verifiedContract: true,
          isProxy: false,
          proxyTarget: null,
        },
        collection: [
          {
            id: '1',
            metadata: {
              name: 'NFT #1',
              description: '',
              image: 'https://cdn.example/nft.png',
              attributes: [],
            },
          },
        ],
      },
    ]);

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(customEvmChain, wallet));

    expect(store.getState().evm.activeAccount.nfts.value).toHaveLength(1);
    expect(
      store.getState().evm.activeAccount.nfts.value[0].tokenInfo
        .contractAddress,
    ).toBe('0x00000000000000000000000000000000000000cc');
  });

  it('loadEvmActiveAccount does not start when the store chain is not that EVM chain', async () => {
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: {
        name: '',
        type: ChainType.NONE,
        logo: '',
        chainId: '',
        rpcs: [],
      },
    });

    await store.dispatch<any>(loadEvmActiveAccount(baseEvmChain, wallet));

    expect(EvmTokensUtils.getTokenBalances).not.toHaveBeenCalled();
    expect(store.getState().evm.activeAccount.wallet?.address).toBeUndefined();
    expect(
      store.getState().evm.activeAccount.nativeAndErc20Tokens.loading,
    ).toBe(true);
  });

  it('loadEvmActiveAccount sets wallet identity before loading tokens', async () => {
    const getDiscoveredTokensSpy = jest
      .spyOn(EvmLightNodeUtils, 'getDiscoveredTokens')
      .mockImplementation(async () => {
        expect(store.getState().evm.activeAccount.wallet?.address).toBe(
          wallet.address,
        );
        return {
          address: wallet.address,
          chainId: '1',
          tokens: [],
          catchupStatus: CatchupStatus.DONE,
          pricingStatus: PricingStatus.READY,
        };
      });
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(baseEvmChain, wallet));

    expect(getDiscoveredTokensSpy).toHaveBeenCalled();
    expect(EvmLightNodeUtils.reconcileRegistrationState).not.toHaveBeenCalled();
  });

  it('loadEvmActiveAccount uses Light Node for default chains', async () => {
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(baseEvmChain, wallet));

    expect(EvmLightNodeUtils.reconcileRegistrationState).not.toHaveBeenCalled();
    expect(EvmLightNodeUtils.getDiscoveredTokens).toHaveBeenCalled();
    expect(EvmLightNodeUtils.getDiscoveredNfts).toHaveBeenCalled();
    expect(EvmTokensHistoryUtils.fetchHistory2).toHaveBeenCalled();
    expect(EvmDiscoveryCacheUtils.saveDiscoveredTokens).toHaveBeenCalled();
    expect(EvmDiscoveryCacheUtils.saveDiscoveredNfts).toHaveBeenCalled();
    expect(EvmTokensUtils.getCustomErc20TokenInfos).toHaveBeenCalledWith(
      baseEvmChain,
      wallet.address,
    );
    expect(store.getState().evm.activeAccount.nfts.initialized).toBe(true);
    expect(store.getState().evm.activeAccount.history.initialized).toBe(true);
  });

  it('loadEvmActiveAccount includes saved custom ERC20 tokens for default chains', async () => {
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredTokens').mockResolvedValue({
      address: wallet.address,
      chainId: '1',
      tokens: [
        {
          type: EVMSmartContractType.ERC20,
          name: 'Detected Token',
          symbol: 'DET',
          decimals: 18,
          logo: '',
          chainId: baseEvmChain.chainId,
          contractAddress: '0x00000000000000000000000000000000000000dd',
          backgroundColor: '',
          priceUsd: 0,
          possibleSpam: false,
          verifiedContract: true,
          isProxy: false,
          proxyTarget: null,
          validated: 0,
        },
      ],
      catchupStatus: CatchupStatus.DONE,
      pricingStatus: PricingStatus.READY,
    });
    (EvmTokensUtils.getCustomErc20TokenInfos as jest.Mock).mockResolvedValue([
      {
        type: EVMSmartContractType.ERC20,
        name: 'Custom Token',
        symbol: 'CUS',
        decimals: 6,
        logo: '',
        chainId: baseEvmChain.chainId,
        contractAddress: '0x00000000000000000000000000000000000000aa',
        backgroundColor: '',
        priceUsd: 0,
        possibleSpam: false,
        verifiedContract: true,
        isProxy: false,
        proxyTarget: null,
        validated: 0,
      },
    ]);

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(baseEvmChain, wallet));

    const tokenBalancesCall = (EvmTokensUtils.getTokenBalances as jest.Mock)
      .mock.calls[0];
    expect(tokenBalancesCall[2]).toHaveLength(2);
    expect(tokenBalancesCall[2]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contractAddress: '0x00000000000000000000000000000000000000dd',
        }),
        expect.objectContaining({
          contractAddress: '0x00000000000000000000000000000000000000aa',
        }),
      ]),
    );
  });

  it('loadEvmActiveAccount includes saved custom ERC20 tokens for custom chains', async () => {
    (EvmTokensUtils.getCustomErc20TokenInfos as jest.Mock).mockResolvedValue([
      {
        type: 'ERC20',
        name: 'USD Coin',
        symbol: 'USDC',
        decimals: 6,
        logo: '',
        chainId: customEvmChain.chainId,
        contractAddress: '0x00000000000000000000000000000000000000aa',
        backgroundColor: '',
        priceUsd: 0,
        possibleSpam: false,
        verifiedContract: true,
        isProxy: false,
        proxyTarget: null,
        validated: 0,
      },
    ]);

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
    });

    await store.dispatch<any>(loadEvmActiveAccount(customEvmChain, wallet));

    const tokenBalancesCall = (EvmTokensUtils.getTokenBalances as jest.Mock)
      .mock.calls[0];
    expect(tokenBalancesCall[2]).toHaveLength(2);
    expect(tokenBalancesCall[2][0].type).toBe('NATIVE');
    expect(tokenBalancesCall[2][1]).toMatchObject({
      type: 'ERC20',
      contractAddress: '0x00000000000000000000000000000000000000aa',
    });
  });

  it('loadEvmHistory does not call fetchHistory2 for custom chains', async () => {
    jest
      .spyOn(EvmLocalHistoryUtils, 'getLocalUserHistoryForCustomChain')
      .mockResolvedValue({
        events: [],
        nextCursor: null,
        fullyFetch: true,
      });
    jest.spyOn(EvmTokensHistoryUtils, 'fetchHistory2').mockResolvedValue({
      events: [],
      nextCursor: null,
      fullyFetch: true,
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmHistory());

    expect(EvmTokensHistoryUtils.fetchHistory2).not.toHaveBeenCalled();
  });

  it('loadEvmActiveAccountNfts short-circuits for custom chains', async () => {
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredNfts').mockResolvedValue({
      chainId: 1,
      address: wallet.address,
      catchupStatus: CatchupStatus.DONE,
      collections: [],
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmActiveAccountNfts(customEvmChain, wallet));

    expect(EvmLightNodeUtils.getDiscoveredNfts).not.toHaveBeenCalled();
    expect(
      EvmTokensUtils.getCustomNftCollectionsForWallet,
    ).toHaveBeenCalledWith(customEvmChain, wallet.address);
    expect(store.getState().evm.activeAccount.nfts.initialized).toBe(true);
    expect(store.getState().evm.activeAccount.nfts.loading).toBe(false);
  });

  it('loadMoreTokensInActiveAccount does not call Light Node for custom chains', async () => {
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: customEvmChain,
    });

    await store.dispatch<any>(
      loadMoreTokensInActiveAccount(customEvmChain, wallet),
    );

    expect(EvmLightNodeUtils.getDiscoveredTokens).not.toHaveBeenCalled();
  });

  it('loadMoreTokensInActiveAccount stops loading when discovery is complete with no balances', async () => {
    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
          nativeAndErc20Tokens: {
            value: [],
            loading: true,
          },
        },
      },
    });

    await store.dispatch<any>(
      loadMoreTokensInActiveAccount(baseEvmChain, wallet),
    );

    expect(store.getState().evm.activeAccount.nativeAndErc20Tokens).toEqual({
      value: [],
      loading: false,
      initialized: true,
    });
  });

  it('loadMoreNftsInActiveAccount keeps discovered NFTs visible while catchup is running', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation((() => 1) as any);
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredNfts').mockResolvedValue({
      chainId: 1,
      address: wallet.address,
      catchupStatus: CatchupStatus.RUNNING,
      collections: [
        {
          contractAddress: '0x00000000000000000000000000000000000000aa',
          contractType: 'ERC721',
          name: 'Collection',
          symbol: 'NFT',
          verifiedContract: true,
          possibleSpam: false,
          nfts: [
            {
              tokenId: '1',
              balance: '1',
              name: 'NFT #1',
              imageUrl: 'https://cdn.example/nft.png',
            },
          ],
        },
      ],
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
          nfts: {
            value: [],
            loading: true,
            initialized: false,
          },
        },
      },
    });

    await store.dispatch<any>(
      loadMoreNftsInActiveAccount(baseEvmChain, wallet),
    );

    expect(store.getState().evm.activeAccount.nfts.value).toHaveLength(1);
    expect(store.getState().evm.activeAccount.nfts.loading).toBe(false);
    expect(global.setTimeout).toHaveBeenCalled();
  });

  it('loadMoreNftsInActiveAccount displays NFTs with unknown collection metadata', async () => {
    jest.spyOn(EvmLightNodeUtils, 'getDiscoveredNfts').mockResolvedValue({
      chainId: 1,
      address: wallet.address,
      catchupStatus: CatchupStatus.DONE,
      collections: [
        {
          contractAddress: '0x00000000000000000000000000000000000000bb',
          contractType: 'UNKNOWN',
          name: null,
          symbol: null,
          verifiedContract: false,
          possibleSpam: false,
          nfts: [
            {
              tokenId: '42',
              balance: '1',
              name: null,
              imageUrl: null,
            },
          ],
        },
      ],
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
          nfts: {
            value: [],
            loading: true,
            initialized: false,
          },
        },
      },
    });

    await store.dispatch<any>(
      loadMoreNftsInActiveAccount(baseEvmChain, wallet),
    );

    const [collection] = store.getState().evm.activeAccount.nfts.value;
    expect(collection.tokenInfo.contractAddress).toBe(
      '0x00000000000000000000000000000000000000bb',
    );
    expect(collection.tokenInfo.name).toBe('0x00000...000bb');
    expect(collection.collection[0].metadata.name).toBe('#42');
    expect(store.getState().evm.activeAccount.nfts.loading).toBe(false);
  });

  it('loadEvmActiveAccountNfts caches successful light-node NFT discovery', async () => {
    (EvmLightNodeUtils.getDiscoveredNfts as jest.Mock).mockResolvedValue(
      discoveredNftsResponse,
    );

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmActiveAccountNfts(baseEvmChain, wallet));

    expect(EvmDiscoveryCacheUtils.saveDiscoveredNfts).toHaveBeenCalledWith(
      baseEvmChain.chainId,
      wallet.address,
      discoveredNftsResponse,
    );
    expect(store.getState().evm.activeAccount.nfts.value).toHaveLength(1);
    expect(store.getState().evm.activeAccount.nfts.lightNodeUnavailable).toBe(
      undefined,
    );
  });

  it('loadEvmActiveAccountNfts uses cached NFT metadata when light-node fails', async () => {
    (EvmLightNodeUtils.getDiscoveredNfts as jest.Mock).mockRejectedValue(
      new Error('light node unavailable'),
    );
    (EvmDiscoveryCacheUtils.getDiscoveredNfts as jest.Mock).mockResolvedValue({
      updatedAt: 1234,
      response: discoveredNftsResponse,
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmActiveAccountNfts(baseEvmChain, wallet));

    const nftState = store.getState().evm.activeAccount.nfts;
    expect(nftState.value).toHaveLength(1);
    expect(nftState.loading).toBe(false);
    expect(nftState.initialized).toBe(true);
    expect(nftState.source).toBe('cache');
    expect(nftState.cacheUpdatedAt).toBe(1234);
    expect(nftState.lightNodeUnavailable).toBe(true);
  });

  it('loadEvmActiveAccountNfts initializes empty NFT state when light-node fails with no cache', async () => {
    (EvmLightNodeUtils.getDiscoveredNfts as jest.Mock).mockRejectedValue(
      new Error('light node unavailable'),
    );
    (EvmDiscoveryCacheUtils.getDiscoveredNfts as jest.Mock).mockResolvedValue(
      null,
    );

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmActiveAccountNfts(baseEvmChain, wallet));

    const nftState = store.getState().evm.activeAccount.nfts;
    expect(nftState.value).toEqual([]);
    expect(nftState.loading).toBe(false);
    expect(nftState.initialized).toBe(true);
    expect(nftState.source).toBe('fallback');
    expect(nftState.lightNodeUnavailable).toBe(true);
  });

  it('loadEvmHistory keeps fetched events visible and retries while catchup is running', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation((() => 1) as any);
    jest.spyOn(EvmTokensHistoryUtils, 'fetchHistory2').mockResolvedValue({
      events: [
        {
          pageTitle: 'evm_history_smart_contract',
          type: 'SMART_CONTRACT' as any,
          blockNumber: 10,
          transactionHash:
            '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          transactionIndex: 0,
          timestamp: 100,
          label: 'Transaction',
          nonce: 1,
        },
      ],
      nextCursor: null,
      fullyFetch: false,
      catchupStatus: CatchupStatus.RUNNING,
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmHistory());

    expect(
      store.getState().evm.activeAccount.history.value.events,
    ).toHaveLength(1);
    expect(store.getState().evm.activeAccount.history.loading).toBe(false);
    expect(global.setTimeout).toHaveBeenCalled();
  });

  it('loadEvmHistory retries while catchup is partial', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation((() => 1) as any);
    jest.spyOn(EvmTokensHistoryUtils, 'fetchHistory2').mockResolvedValue({
      events: [],
      nextCursor: null,
      fullyFetch: false,
      catchupStatus: CatchupStatus.PARTIAL,
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmHistory());

    expect(store.getState().evm.activeAccount.history.loading).toBe(true);
    expect(global.setTimeout).toHaveBeenCalled();
  });

  it('loadEvmHistory stops retrying when catchup errored', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation((() => 1) as any);
    jest.spyOn(EvmTokensHistoryUtils, 'fetchHistory2').mockResolvedValue({
      events: [],
      nextCursor: null,
      fullyFetch: true,
      catchupStatus: CatchupStatus.ERROR,
    });

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
        },
      },
    });

    await store.dispatch<any>(loadEvmHistory());

    expect(store.getState().evm.activeAccount.history.loading).toBe(false);
    expect(global.setTimeout).not.toHaveBeenCalled();
  });

  it('loadEvmHistory marks history unavailable when light-node history fails', async () => {
    jest
      .spyOn(EvmTokensHistoryUtils, 'fetchHistory2')
      .mockRejectedValue(new Error('light node unavailable'));

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
          history: {
            value: {
              events: [],
              nextCursor: null,
              fullyFetch: false,
            },
            loading: false,
            initialized: false,
          },
        },
      },
    });

    await store.dispatch<any>(loadEvmHistory());

    expect(store.getState().evm.activeAccount.history).toMatchObject({
      value: {
        events: [],
        nextCursor: null,
        fullyFetch: false,
      },
      loading: false,
      initialized: true,
      lightNodeUnavailable: true,
    });
  });

  it('loadMoreTokensInActiveAccount ignores stale responses for a previous wallet', async () => {
    let resolveDiscovery!: (
      value: Awaited<ReturnType<typeof EvmLightNodeUtils.getDiscoveredTokens>>,
    ) => void;
    (EvmLightNodeUtils.getDiscoveredTokens as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDiscovery = resolve;
      }),
    );

    const store = getFakeStore({
      ...initialEmptyStateStore,
      chain: baseEvmChain,
      evm: {
        ...initialEmptyStateStore.evm,
        activeAccount: {
          ...initialEmptyStateStore.evm.activeAccount,
          address: wallet.address,
          wallet,
          nativeAndErc20Tokens: {
            value: [],
            loading: true,
          },
        },
      },
    });

    const loadPromise = store.dispatch<any>(
      loadMoreTokensInActiveAccount(baseEvmChain, wallet),
    );

    store.dispatch({
      type: EvmActionType.SET_ACTIVE_ACCOUNT,
      payload: {
        address: otherWallet.address,
        wallet: otherWallet,
        nativeAndErc20Tokens: {
          value: [],
          loading: true,
        },
      },
    });

    resolveDiscovery({
      address: wallet.address,
      chainId: '1',
      tokens: [],
      catchupStatus: CatchupStatus.DONE,
      pricingStatus: PricingStatus.READY,
    });
    await loadPromise;

    expect(EvmTokensUtils.getTokenBalances).not.toHaveBeenCalled();
    expect(store.getState().evm.activeAccount.wallet.address).toBe(
      otherWallet.address,
    );
    expect(store.getState().evm.activeAccount.nativeAndErc20Tokens).toEqual({
      value: [],
      loading: true,
    });
  });
});
