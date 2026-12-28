/// <reference types="jest" />

import { ChainType } from '@popup/multichain/interfaces/chains.interface';
import { EvmTransactionType } from '@popup/evm/interfaces/evm-transactions.interface';
import { defaultChainList } from '@popup/multichain/reference-data/chains.list';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';

jest.mock('@api/evm-light-node', () => ({
  EvmLightNodeApi: {
    get: jest.fn(),
  },
}));

jest.mock('@popup/evm/utils/evm-light-node.utils', () => ({
  EvmLightNodeUtils: {
    getCoingeckoNativeCoinId: jest.fn(),
  },
}));

jest.mock('src/utils/localStorage.utils', () => ({
  __esModule: true,
  default: {
    getValueFromLocalStorage: jest.fn(),
    saveValueInLocalStorage: jest.fn(),
  },
}));

jest.mock('src/utils/logger.utils', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    log: jest.fn(),
    debug: jest.fn(),
  },
}));

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const loadTestContext = async () => {
  const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
  const { EvmLightNodeApi } = await import('@api/evm-light-node');
  const { EvmLightNodeUtils } = await import(
    '@popup/evm/utils/evm-light-node.utils'
  );
  const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
    .default as unknown as {
    getValueFromLocalStorage: jest.Mock;
    saveValueInLocalStorage: jest.Mock;
  };
  const Logger = (await import('src/utils/logger.utils'))
    .default as unknown as {
    info: jest.Mock;
    warn: jest.Mock;
    error: jest.Mock;
    log: jest.Mock;
    debug: jest.Mock;
  };
  return {
    ChainUtils,
    EvmLightNodeApi,
    EvmLightNodeUtils,
    LocalStorageUtils,
    Logger,
  };
};

describe('ChainUtils', () => {
  const apiChains = [
    {
      name: 'HIVE',
      type: ChainType.HIVE,
      logo: 'https://example.com/hive.svg',
      chainId:
        'beeab0de00000000000000000000000000000000000000000000000000000000',
      mainTokens: {
        hbd: 'HBD',
        hive: 'HIVE',
        hp: 'HP',
      },
      rpcs: [],
      isPopular: true,
      active: true,
    },
    {
      name: 'Ethereum',
      type: ChainType.EVM,
      logo: 'https://example.com/eth.svg',
      chainId: '0x1',
      mainToken: 'ETH',
      defaultTransactionType: '0x2',
      blockExplorer: {
        url: 'https://etherscan.io',
      },
      testnet: false,
      isEth: true,
      rpcs: [{ url: 'https://rpc.ethereum.org', isDefault: true }],
      isPopular: true,
      active: true,
    },
  ];
  const cachedChains = clone(apiChains);

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('finds configured public EVM chains from the cache without contacting the API', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const dynamicPublic = { ...apiChains[1], chainId: '0x1234' };
    const custom = { ...apiChains[1], chainId: '0x4321', isCustom: true };
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.SETUP_CHAINS) {
          return ['0x1', '0x1234', '0x4321', apiChains[0].chainId];
        }
        if (key === LocalStorageKeyEnum.DEFAULT_CHAINS) {
          return [...apiChains, dynamicPublic, custom];
        }
      },
    );
    const chains = await ChainUtils.getConfiguredPublicEvmChains();
    expect(chains.map((chain) => chain.chainId)).toEqual(['0x1', '0x1234']);
    expect(EvmLightNodeApi.get).not.toHaveBeenCalled();
  });

  it('loads chains from the API, caches them, and reuses the in-memory list', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils, Logger } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(undefined);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.initChains();
    const secondResult = await ChainUtils.getDefaultChains();

    expect(result).toEqual(apiChains);
    expect(secondResult).toEqual(apiChains);
    expect(EvmLightNodeApi.get).toHaveBeenCalledTimes(1);
    expect(EvmLightNodeApi.get).toHaveBeenCalledWith('chains');
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DEFAULT_CHAINS,
      apiChains,
    );
    expect(LocalStorageUtils.getValueFromLocalStorage).not.toHaveBeenCalledWith(
      LocalStorageKeyEnum.DEFAULT_CHAINS,
    );
    expect(Logger.info).toHaveBeenCalledWith('Initialized chains from api');
  });

  it('falls back to cached chains when the API request fails', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils, Logger } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockRejectedValue(new Error('offline'));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) =>
        key === LocalStorageKeyEnum.DEFAULT_CHAINS
          ? clone(cachedChains)
          : undefined,
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.initChains();

    expect(result).toEqual(cachedChains);
    expect(LocalStorageUtils.saveValueInLocalStorage).not.toHaveBeenCalled();
    expect(LocalStorageUtils.getValueFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DEFAULT_CHAINS,
    );
    expect(Logger.info).toHaveBeenCalledWith('Initialized chains from cache');
  });

  it('keeps bundled Hive first when API defaults only include EVM chains', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const evmOnlyApiChains = apiChains.filter(
      (chain) => chain.type === ChainType.EVM,
    );
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(
      clone(evmOnlyApiChains),
    );
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(undefined);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.initChains();

    expect(result[0]).toEqual(defaultChainList[0]);
    expect(result.slice(1)).toEqual(evmOnlyApiChains);
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DEFAULT_CHAINS,
      [defaultChainList[0], ...evmOnlyApiChains],
    );
  });

  it('falls back to bundled chains when both the API and cache are unavailable', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils, Logger } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockRejectedValue(new Error('offline'));
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(undefined);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.initChains();

    expect(result).toEqual(defaultChainList);
    expect(LocalStorageUtils.saveValueInLocalStorage).not.toHaveBeenCalled();
    expect(LocalStorageUtils.getValueFromLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.DEFAULT_CHAINS,
    );
    expect(Logger.info).toHaveBeenCalledWith('Initialized chains from bundle');
  });

  it('keeps forced base chains available when running from cached defaults', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockRejectedValue(new Error('offline'));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.DEFAULT_CHAINS) {
          return clone(cachedChains);
        }
        if (key === LocalStorageKeyEnum.SETUP_CHAINS) {
          return [];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.getSetupChains(true);

    expect(result).toHaveLength(2);
    expect(result.find((chain) => chain.type === ChainType.HIVE)?.chainId).toBe(
      'beeab0de00000000000000000000000000000000000000000000000000000000',
    );
    expect(result.find((chain) => chain.type === ChainType.EVM)?.chainId).toBe(
      '0x1',
    );
  });

  it('keeps forced base chains available when running from bundled defaults', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockRejectedValue(new Error('offline'));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.SETUP_CHAINS) {
          return [];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const result = await ChainUtils.getSetupChains(true);

    expect(result).toEqual(defaultChainList);
    expect(result.find((chain) => chain.type === ChainType.HIVE)?.chainId).toBe(
      'beeab0de00000000000000000000000000000000000000000000000000000000',
    );
    expect(result.find((chain) => chain.type === ChainType.EVM)).toBeUndefined();
  });

  it('returns setup chains in SETUP_CHAINS storage order', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const hiveChainId =
      'beeab0de00000000000000000000000000000000000000000000000000000000';
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.SETUP_CHAINS) {
          return ['0x1', hiveChainId];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.initChains();
    const result = await ChainUtils.getSetupChains();

    expect(result.map((chain) => chain.chainId)).toEqual([
      '0x1',
      hiveChainId,
    ]);
  });

  it('reorderChainIds moves a chain id to a new index', async () => {
    const { ChainUtils } = await loadTestContext();
    const chainIds = ['0x1', '0x89', '0xa'];

    const reordered = ChainUtils.reorderChainIds(chainIds, 0, 2);

    expect(reordered).toEqual(['0x89', '0xa', '0x1']);
  });

  it('reorderSetupChains persists the ordered chain ids', async () => {
    const { ChainUtils, LocalStorageUtils } = await loadTestContext();
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);
    const orderedChainIds = ['0xa', '0x1'];

    await ChainUtils.reorderSetupChains(orderedChainIds);

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.SETUP_CHAINS,
      orderedChainIds,
    );
  });

  it('addChainToSetupChains appends new chain ids at the end', async () => {
    const { ChainUtils, LocalStorageUtils } = await loadTestContext();
    const hiveChain = apiChains[0];
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(['0x1']);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.addChainToSetupChains(hiveChain);

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.SETUP_CHAINS,
      ['0x1', hiveChain.chainId],
    );
  });

  it('removeCustomChain deletes the chain, setup entry, and clears keyed EVM storage', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [customChain];
        }
        if (key === LocalStorageKeyEnum.SETUP_CHAINS) {
          return ['0x539', '0x1'];
        }
        if (key === LocalStorageKeyEnum.EVM_ACTIVE_RPCS) {
          return { '0x539': 'https://rpc.example' };
        }
        if (key === LocalStorageKeyEnum.EVM_LAST_CHAIN_USED) {
          return '0x539';
        }
        if (key === LocalStorageKeyEnum.EVM_ORIGIN_CHAIN_WHITELIST) {
          return {
            'https://dapp.example': ['0x539', '0x1'],
            'https://other.example': ['0xa'],
          };
        }
        if (key === LocalStorageKeyEnum.EVM_CUSTOM_ERC20_EMPTY_CARD_HIDDEN) {
          return { '0x539': true, '0x1': true };
        }
        if (key === LocalStorageKeyEnum.EVM_CUSTOM_NFT_EMPTY_CARD_HIDDEN) {
          return { '0x539': true };
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.removeCustomChain('0x539');

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [],
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.SETUP_CHAINS,
      ['0x1'],
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_LAST_CHAIN_USED,
      '0x1',
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_ACTIVE_RPCS,
      {},
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_ORIGIN_CHAIN_WHITELIST,
      {
        'https://dapp.example': ['0x1'],
        'https://other.example': ['0xa'],
      },
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_CUSTOM_ERC20_EMPTY_CARD_HIDDEN,
      { '0x1': true },
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_CUSTOM_NFT_EMPTY_CARD_HIDDEN,
      {},
    );
  });

  it('removeCustomChain throws when the chain is not in custom list', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [];
        }
        return undefined;
      },
    );

    await expect(ChainUtils.removeCustomChain('0x539')).rejects.toThrow(
      'custom_chain_not_found',
    );
  });

  it('addCustomChain stores the resolved nativeCoinId when available', async () => {
    const { ChainUtils, EvmLightNodeApi, EvmLightNodeUtils, LocalStorageUtils } =
      await loadTestContext();
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };

    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    (EvmLightNodeUtils.getCoingeckoNativeCoinId as jest.Mock).mockResolvedValue(
      'ethereum',
    );
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(undefined);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.addCustomChain(customChain as any);

    expect(EvmLightNodeUtils.getCoingeckoNativeCoinId).toHaveBeenCalledWith(
      '0x539',
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [expect.objectContaining({ nativeCoinId: 'ethereum' })],
    );
  });

  it('addCustomChain still saves when Coingecko lookup fails', async () => {
    const {
      ChainUtils,
      EvmLightNodeApi,
      EvmLightNodeUtils,
      LocalStorageUtils,
    } = await loadTestContext();
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };

    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    (EvmLightNodeUtils.getCoingeckoNativeCoinId as jest.Mock).mockRejectedValue(
      new Error('offline'),
    );
    LocalStorageUtils.getValueFromLocalStorage.mockResolvedValue(undefined);
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.addCustomChain(customChain as any);

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [expect.not.objectContaining({ nativeCoinId: expect.anything() })],
    );
  });

  it('updateCustomChain refreshes nativeCoinId and preserves the previous one on failure', async () => {
    const { ChainUtils, EvmLightNodeApi, EvmLightNodeUtils, LocalStorageUtils } =
      await loadTestContext();
    const existingCustomChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      nativeCoinId: 'old-id',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };

    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(existingCustomChain)];
        }
        if (key === LocalStorageKeyEnum.DEFAULT_CHAINS) {
          return clone(apiChains);
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    (EvmLightNodeUtils.getCoingeckoNativeCoinId as jest.Mock).mockResolvedValueOnce(
      'ethereum',
    );
    await ChainUtils.updateCustomChain('0x539', {
      ...existingCustomChain,
      name: 'Updated Local',
    } as any);

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [expect.objectContaining({ name: 'Updated Local', nativeCoinId: 'ethereum' })],
    );

    jest.clearAllMocks();
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(existingCustomChain)];
        }
        if (key === LocalStorageKeyEnum.DEFAULT_CHAINS) {
          return clone(apiChains);
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);
    (EvmLightNodeUtils.getCoingeckoNativeCoinId as jest.Mock).mockRejectedValueOnce(
      new Error('offline'),
    );

    await ChainUtils.updateCustomChain('0x539', {
      ...existingCustomChain,
      name: 'Preserved Local',
    } as any);

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [expect.objectContaining({ name: 'Preserved Local', nativeCoinId: 'old-id' })],
    );
  });

  it('uses default metadata and preserves user RPC preferences when a custom chain becomes supported', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const promotedCustomChain = {
      type: ChainType.EVM,
      chainId: '0X1',
      name: 'Local Ethereum',
      logo: 'https://example.com/local-eth.svg',
      mainToken: 'LOCAL',
      defaultTransactionType: EvmTransactionType.LEGACY,
      rpcs: [
        { url: 'https://custom.ethereum.org', isDefault: true },
        { url: 'https://rpc.ethereum.org', isDefault: false },
      ],
      testnet: true,
      isCustom: true,
      disableTokensAndHistoryAutoLoading: true,
    };
    const otherCustomChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      logo: '',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
      isCustom: true,
    };
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(promotedCustomChain), clone(otherCustomChain)];
        }
        if (key === LocalStorageKeyEnum.EVM_CUSTOM_RPC_LIST) {
          return {
            '0X1': [
              { url: 'https://existing-custom.ethereum.org', isDefault: false },
            ],
          };
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const defaults = await ChainUtils.getDefaultChains();

    expect(defaults.find((chain) => chain.chainId === '0x1')).toEqual(
      apiChains[1],
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_CUSTOM_RPC_LIST,
      {
        '0x1': [
          { url: 'https://existing-custom.ethereum.org', isDefault: false },
          { url: 'https://custom.ethereum.org', isDefault: false },
        ],
      },
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_ACTIVE_RPCS,
      {
        '0x1': {
          url: 'https://custom.ethereum.org',
          isDefault: false,
        },
      },
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [otherCustomChain],
    );
  });

  it('merges stored default chain overrides into defaults and excludes them from custom chains', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const defaultOverride = {
      ...apiChains[1],
      name: 'Edited Ethereum',
      logo: 'https://example.com/edited-eth.svg',
      rpcs: [{ url: 'https://edited.ethereum.org', isDefault: true }],
      isCustom: false,
      isDefaultOverride: true,
    };
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(defaultOverride), clone(customChain)];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    const defaults = await ChainUtils.getDefaultChains();
    const custom = await ChainUtils.getCustomChains();

    expect(defaults.find((chain) => chain.chainId === '0x1')).toEqual(
      expect.objectContaining({
        name: 'Edited Ethereum',
        isCustom: false,
        isDefaultOverride: true,
      }),
    );
    expect(custom).toEqual([
      expect.objectContaining({
        chainId: '0x539',
        isCustom: true,
      }),
    ]);
  });

  it('updateDefaultChainOverride stores a supported chain override beside real custom chains', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };
    const editedDefaultChain = {
      ...apiChains[1],
      name: 'Edited Ethereum',
      rpcs: [{ url: 'https://edited.ethereum.org', isDefault: true }],
      isCustom: false,
    };
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(customChain)];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.updateDefaultChainOverride(
      '0x1',
      editedDefaultChain as any,
    );

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [
        customChain,
        expect.objectContaining({
          chainId: '0x1',
          name: 'Edited Ethereum',
          isCustom: false,
          isDefaultOverride: true,
        }),
      ],
    );
  });

  it('resetDefaultChainOverride removes only the supported chain override', async () => {
    const { ChainUtils, EvmLightNodeApi, LocalStorageUtils } =
      await loadTestContext();
    const defaultOverride = {
      ...apiChains[1],
      name: 'Edited Ethereum',
      isCustom: false,
      isDefaultOverride: true,
    };
    const customChain = {
      type: ChainType.EVM,
      chainId: '0x539',
      name: 'Local',
      mainToken: 'ETH',
      defaultTransactionType: EvmTransactionType.EIP_1559,
      rpcs: [{ url: 'http://127.0.0.1:8545', isDefault: true }],
      testnet: false,
    };
    (EvmLightNodeApi.get as jest.Mock).mockResolvedValue(clone(apiChains));
    LocalStorageUtils.getValueFromLocalStorage.mockImplementation(
      async (key: LocalStorageKeyEnum) => {
        if (key === LocalStorageKeyEnum.CUSTOM_CHAINS) {
          return [clone(defaultOverride), clone(customChain)];
        }
        return undefined;
      },
    );
    LocalStorageUtils.saveValueInLocalStorage.mockResolvedValue(undefined);

    await ChainUtils.resetDefaultChainOverride('0x1');

    expect(LocalStorageUtils.saveValueInLocalStorage).toHaveBeenCalledWith(
      LocalStorageKeyEnum.CUSTOM_CHAINS,
      [customChain],
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).not.toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_CUSTOM_RPC_LIST,
      expect.anything(),
    );
    expect(LocalStorageUtils.saveValueInLocalStorage).not.toHaveBeenCalledWith(
      LocalStorageKeyEnum.EVM_ACTIVE_RPCS,
      expect.anything(),
    );
  });
});
