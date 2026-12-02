import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { initEvmRequestHandler } from '@background/evm/requests/init';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';

const requestAddCustomEvmChainMock = jest.fn();
const handleNonSupportedChainMock = jest.fn();
const handleEvmErrorMock = jest.fn();
const evmRequestWithConfirmationMock = jest.fn();
const evmRequestWithoutConfirmationMock = jest.fn();
const isChainWhitelistedForOriginMock = jest.fn();

const createDeferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

jest.mock('@background/evm/evm-methods/evm-deprecated-methods.list', () => ({
  EvmDeprecatedMethods: [],
}));

jest.mock('@background/evm/requests/logic/request-add-custom-evm-chain.logic', () => ({
  requestAddCustomEvmChain: (...args: any[]) =>
    requestAddCustomEvmChainMock(...args),
}));

jest.mock('@background/evm/requests/logic/handle-non-supported-chain.logic', () => ({
  handleNonSupportedChain: (...args: any[]) =>
    handleNonSupportedChainMock(...args),
}));

jest.mock('@background/evm/requests/logic/request-add-evm-chain.logic', () => ({
  requestAddEvmChain: jest.fn(),
}));

jest.mock('@background/evm/requests/logic/evm-request-with-confirmation.logic', () => ({
  evmRequestWithConfirmation: (...args: any[]) =>
    evmRequestWithConfirmationMock(...args),
}));

jest.mock('@background/evm/requests/logic/evm-request-without-confirmation.logic', () => ({
  evmRequestWithoutConfirmation: (...args: any[]) =>
    evmRequestWithoutConfirmationMock(...args),
}));

jest.mock('@background/evm/requests/logic/handle-deprecated-methods.logic', () => ({
  handleDeprecatedMethods: jest.fn(),
}));

jest.mock('@background/evm/requests/logic/handle-evm-error.logic', () => ({
  handleEvmError: (...args: any[]) => handleEvmErrorMock(...args),
}));

jest.mock('@background/evm/requests/logic/handle-non-existing-methods.logic', () => ({
  handleNonExistingMethod: jest.fn(),
}));

jest.mock('src/background/evm/evm-provider-state.utils', () => ({
  isChainWhitelistedForOrigin: (...args: any[]) =>
    isChainWhitelistedForOriginMock(...args),
}));

jest.mock('@background/hive/modules/mk.module', () => ({
  __esModule: true,
  default: {
    getMk: jest.fn(),
  },
}));

jest.mock('@background/hive/requests/logic', () => ({
  initializeWallet: jest.fn(),
  unlockWallet: jest.fn(),
}));

jest.mock('@popup/evm/utils/evm-chain.utils', () => ({
  EvmChainUtils: {
    getLastEvmChainIdForOrigin: jest.fn(),
  },
}));

jest.mock('@popup/evm/utils/wallet.utils', () => ({
  EvmWalletUtils: {
    rebuildAccountsFromLocalStorage: jest.fn(),
    getConnectedWallets: jest.fn(),
    hasPermission: jest.fn(),
  },
}));

jest.mock('@popup/multichain/utils/chain.utils', () => ({
  ChainUtils: {
    getDefaultChains: jest.fn(),
    getAllSetupChainsForType: jest.fn(),
  },
}));

jest.mock('src/utils/dapp-request.utils', () => ({
  DappRequestUtils: {
    isDappLocked: jest.fn(),
  },
}));

jest.mock('src/utils/communication.utils', () => ({
  CommunicationUtils: {
    tabsSendMessage: jest.fn(),
    runtimeSendMessage: jest.fn(),
  },
}));

jest.mock('src/utils/localStorage.utils', () => ({
  __esModule: true,
  default: {
    getValueFromLocalStorage: jest.fn(),
  },
}));

describe('initEvmRequestHandler', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const { EvmChainUtils } = await import('@popup/evm/utils/evm-chain.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([]);
    (EvmChainUtils.getLastEvmChainIdForOrigin as jest.Mock).mockResolvedValue(
      undefined,
    );
    handleEvmErrorMock.mockResolvedValue(undefined);
    evmRequestWithConfirmationMock.mockResolvedValue(undefined);
    evmRequestWithoutConfirmationMock.mockResolvedValue(undefined);
    isChainWhitelistedForOriginMock.mockResolvedValue(false);
  });

  it('rejects requests when the provided chainId differs from the current provider chainId', async () => {
    const { EvmChainUtils } = await import('@popup/evm/utils/evm-chain.utils');
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    (EvmChainUtils.getLastEvmChainIdForOrigin as jest.Mock).mockResolvedValue(
      '0x1',
    );

    const request = {
      request_id: 41,
      method: EvmRequestMethod.GET_CHAIN,
      params: [],
      chainId: '0x539',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
      removeRequestByLocator: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: -32602,
        message: 'chainId should be same as current chainId',
      },
      'chainId should be same as current chainId',
      [],
      'https://example.app',
      true,
      undefined,
    );
    expect(ChainUtils.getDefaultChains).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(evmRequestWithoutConfirmationMock).not.toHaveBeenCalled();
  });

  it('rejects transfer requests when params chainId differs from the current provider chainId', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');

    const request = {
      request_id: 42,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [
        {
          from: '0x0000000000000000000000000000000000000001',
          to: '0x0000000000000000000000000000000000000002',
          value: '0x1',
          chainId: '0x1',
        },
      ],
      chainId: '0xaa36a7',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
      removeRequestByLocator: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: -32602,
        message: 'chainId should be same as current chainId',
      },
      'chainId should be same as current chainId',
      [],
      'https://example.app',
      true,
      undefined,
    );
    expect(ChainUtils.getDefaultChains).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(evmRequestWithoutConfirmationMock).not.toHaveBeenCalled();
  });

  it('rejects unsupported wallet_switchEthereumChain requests without opening the custom chain dialog', async () => {
    const request = {
      request_id: 42,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [{ chainId: '0x539' }],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(requestAddCustomEvmChainMock).not.toHaveBeenCalled();
    expect(handleNonSupportedChainMock).not.toHaveBeenCalled();
    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: 4902,
        message:
          'Unrecognized chain ID "0x539". Try adding the chain using wallet_addEthereumChain first.',
      },
      'Unrecognized chain ID "0x539". Try adding the chain using wallet_addEthereumChain first.',
      [],
      'https://example.app',
      true,
      undefined,
    );
  });

  it('does not use dapp-provided RPC fields on unsupported wallet_switchEthereumChain requests', async () => {
    const request = {
      request_id: 42,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [
        {
          chainId: '0x14a34',
          rpcUrls: ['https://sepolia.base.org'],
          chainName: 'Base Sepolia',
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(requestAddCustomEvmChainMock).not.toHaveBeenCalled();
    expect(handleNonSupportedChainMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(evmRequestWithoutConfirmationMock).not.toHaveBeenCalled();
    expect(requestHandler.saveInLocalStorage).not.toHaveBeenCalled();
    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      expect.anything(),
      7,
      request,
      expect.objectContaining({
        code: 4902,
        message:
          'Unrecognized chain ID "0x14a34". Try adding the chain using wallet_addEthereumChain first.',
      }),
      expect.any(String),
      [],
      'https://example.app',
      true,
      undefined,
    );
  });

  it('rejects wallet_switchEthereumChain for a default chain that is not setup', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x2105',
        type: 'EVM',
        name: 'Base',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([]);

    const request = {
      request_id: 43,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [{ chainId: '0x2105' }],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(requestAddCustomEvmChainMock).not.toHaveBeenCalled();
    expect(handleNonSupportedChainMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(evmRequestWithoutConfirmationMock).not.toHaveBeenCalled();
    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: 4902,
        message:
          'Unrecognized chain ID "0x2105". Try adding the chain using wallet_addEthereumChain first.',
      },
      'Unrecognized chain ID "0x2105". Try adding the chain using wallet_addEthereumChain first.',
      [],
      'https://example.app',
      true,
      undefined,
    );
  });

  it('opens confirmation for wallet_addEthereumChain when the requested chain is not configured', async () => {
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0xabc123' },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );

    const request = {
      request_id: 43,
      method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
      params: [
        {
          chainId: '0x14a34',
          chainName: 'Base Sepolia',
          nativeCurrency: {
            name: 'Ether',
            symbol: 'ETH',
            decimals: 18,
          },
          rpcUrls: ['https://sepolia.base.org'],
          blockExplorerUrls: ['https://sepolia.basescan.org'],
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleNonSupportedChainMock).not.toHaveBeenCalled();
    expect(requestAddCustomEvmChainMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });

  it('opens confirmation for a configured custom chain not whitelisted for the origin', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x539',
        type: 'EVM',
        name: 'Local Custom Chain',
      },
    ]);

    const request = {
      request_id: 43,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [{ chainId: '0x539' }],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(requestAddCustomEvmChainMock).not.toHaveBeenCalled();
    expect(handleNonSupportedChainMock).not.toHaveBeenCalled();
    expect(isChainWhitelistedForOriginMock).toHaveBeenCalledWith(
      'https://example.app',
      '0x539',
    );
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });

  it('accepts wallet_switchEthereumChain silently for a whitelisted configured custom chain', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x539',
        type: 'EVM',
        name: 'Local Custom Chain',
      },
    ]);
    isChainWhitelistedForOriginMock.mockResolvedValue(true);

    const request = {
      request_id: 43,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [{ chainId: '0x539' }],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(evmRequestWithoutConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
  });

  it('awaits the silent eth_requestAccounts response when permission already exists', async () => {
    const cleanup = createDeferred();
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0xabc123' },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );
    (EvmWalletUtils.hasPermission as jest.Mock).mockResolvedValue(true);
    evmRequestWithoutConfirmationMock.mockReturnValue(cleanup.promise);

    const request = {
      request_id: 44,
      method: EvmRequestMethod.REQUEST_ACCOUNTS,
      params: [],
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    let settled = false;
    const result = initEvmRequestHandler(
      request,
      7,
      dappInfo,
      requestHandler,
    ).then(() => {
      settled = true;
    });

    await flushAsync();

    expect(evmRequestWithoutConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
    expect(settled).toBe(false);

    cleanup.resolve();
    await result;

    expect(settled).toBe(true);
    expect(requestHandler.saveInLocalStorage).not.toHaveBeenCalled();
  });

  it.each([
    [
      EvmRequestMethod.SEND_TRANSACTION,
      [{ from: '0x0000000000000000000000000000000000000001' }],
    ],
    [
      EvmRequestMethod.GET_ENCRYPTION_KEY,
      ['0x0000000000000000000000000000000000000001'],
    ],
    [
      EvmRequestMethod.ETH_DECRYPT,
      ['encrypted-message', '0x0000000000000000000000000000000000000001'],
    ],
    [
      EvmRequestMethod.PERSONAL_SIGN,
      ['message', '0x0000000000000000000000000000000000000001'],
    ],
    [
      EvmRequestMethod.ETH_SIGN_DATA_3,
      ['0x0000000000000000000000000000000000000001', '{}'],
    ],
    [
      EvmRequestMethod.ETH_SIGN_DATA_4,
      ['0x0000000000000000000000000000000000000001', '{}'],
    ],
  ])('rejects unauthorized %s requests before confirmation', async (method, params) => {
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (EvmWalletUtils.getConnectedWallets as jest.Mock).mockResolvedValue([]);

    const request = {
      request_id: 45,
      method,
      params,
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      removeRequestByLocator: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: 4100,
        message:
          'The requested method and/or account has not been authorized by the user',
      },
      'The requested method and/or account has not been authorized by the user',
      [],
      'https://example.app',
      true,
      undefined,
    );
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
  });

  it('rejects signing with an account that is not connected to the origin', async () => {
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (EvmWalletUtils.getConnectedWallets as jest.Mock).mockResolvedValue([
      '0x0000000000000000000000000000000000000002',
    ]);

    const request = {
      request_id: 46,
      method: EvmRequestMethod.PERSONAL_SIGN,
      params: [
        'message',
        '0x0000000000000000000000000000000000000001',
      ],
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      removeRequestByLocator: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      expect.objectContaining({ code: 4100 }),
      expect.any(String),
      [],
      'https://example.app',
      true,
      undefined,
    );
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
  });

  it('opens signing confirmation when the requested account is connected to the origin', async () => {
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0x0000000000000000000000000000000000000001' },
    ]);
    (EvmWalletUtils.getConnectedWallets as jest.Mock).mockResolvedValue([
      '0x0000000000000000000000000000000000000001',
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );

    const request = {
      request_id: 47,
      method: EvmRequestMethod.PERSONAL_SIGN,
      params: [
        'message',
        '0x0000000000000000000000000000000000000001',
      ],
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });

  it('opens wallet_watchAsset confirmation on a set-up default chain', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0xabc123' },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );

    const request = {
      request_id: 45,
      method: EvmRequestMethod.WALLET_WATCH_ASSETS,
      params: [
        {
          type: 'ERC20',
          options: {
            address: '0x00000000000000000000000000000000000000aa',
            symbol: 'TKN',
            decimals: 18,
            image: 'https://example.com/token.png',
          },
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });

  it('returns true without a dialog when the ERC20 is already saved', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    const { CommunicationUtils } = await import('src/utils/communication.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockImplementation(
      async (key: string) => {
        if (key === LocalStorageKeyEnum.EVM_CUSTOM_TOKENS) {
          return {
            '0x1': [
              {
                address: '0x00000000000000000000000000000000000000AA',
                type: 'ERC20',
              },
            ],
          };
        }
        return [{ address: '0xabc123' }];
      },
    );

    const request = {
      request_id: 49,
      method: EvmRequestMethod.WALLET_WATCH_ASSETS,
      params: [
        {
          type: 'ERC20',
          options: {
            address: '0x00000000000000000000000000000000000000aa',
            symbol: 'TKN',
            decimals: 18,
          },
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
      requestSource: {
        tab: 7,
        frameId: 0,
        documentIdentity: 'isolated-document-7',
        origin: 'https://example.app',
      },
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
      removeRequestByLocator: jest.fn().mockResolvedValue(undefined),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(requestHandler.removeRequestByLocator).toHaveBeenCalledWith({
      requestId: 49,
      tab: 7,
      origin: 'https://example.app',
      frameId: 0,
      documentId: undefined,
      documentIdentity: 'isolated-document-7',
    });
    expect(CommunicationUtils.tabsSendMessage).toHaveBeenCalledWith(
      7,
      {
        command: BackgroundCommand.SEND_EVM_RESPONSE,
        documentIdentity: 'isolated-document-7',
        value: {
          requestId: 49,
          result: true,
        },
      },
      { frameId: 0 },
    );
  });

  it('prompts to add a default chain before wallet_watchAsset when it is not set up', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const { requestAddEvmChain } = await import(
      '@background/evm/requests/logic/request-add-evm-chain.logic'
    );
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      {
        chainId: '0x1',
        type: 'EVM',
        name: 'Ethereum',
      },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([]);
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0xabc123' },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );

    const request = {
      request_id: 48,
      method: EvmRequestMethod.WALLET_WATCH_ASSETS,
      params: [
        {
          type: 'ERC20',
          options: {
            address: '0x00000000000000000000000000000000000000aa',
            symbol: 'TKN',
            decimals: 18,
          },
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(requestAddEvmChain).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
    expect(handleEvmErrorMock).not.toHaveBeenCalled();
  });

  it('opens wallet_watchAsset confirmation on custom chains', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x539',
        type: 'EVM',
        name: 'Local Custom Chain',
        isCustom: true,
      },
    ]);
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: '0xabc123' },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );

    const request = {
      request_id: 46,
      method: EvmRequestMethod.WALLET_WATCH_ASSETS,
      params: [
        {
          type: 'ERC20',
          options: {
            address: '0x00000000000000000000000000000000000000aa',
            symbol: 'TKN',
            decimals: 18,
          },
        },
      ],
      chainId: '0x539',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });

  it('rejects malformed wallet_watchAsset params before confirmation', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      {
        chainId: '0x539',
        type: 'EVM',
        name: 'Local Custom Chain',
        isCustom: true,
      },
    ]);

    const request = {
      request_id: 47,
      method: EvmRequestMethod.WALLET_WATCH_ASSETS,
      params: [
        {
          type: 'ERC721',
          options: {
            address: '0x00000000000000000000000000000000000000aa',
          },
        },
      ],
      chainId: '0x539',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      {
        code: -32602,
        message:
          'Invalid wallet_watchAsset parameters. Keychain only supports ERC20 assets',
      },
      'Invalid wallet_watchAsset parameters. Keychain only supports ERC20 assets',
      [],
      'https://example.app',
      true,
      undefined,
    );
    expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
  });

  it.each([
    ['type 0x3', { type: '0x3' }],
    ['type 0x4', { type: '0x4', authorizationList: [] }],
    [
      'an authorization list on a type 0x2 transaction',
      { type: '0x2', authorizationList: [{ address: '0x1' }] },
    ],
  ])(
    'rejects a blob or delegation send (%s) before opening the dialog',
    async (_label, transaction) => {
      const request = {
        request_id: 48,
        method: EvmRequestMethod.SEND_TRANSACTION,
        params: [
          {
            from: '0x0000000000000000000000000000000000000001',
            to: '0x0000000000000000000000000000000000000001',
            value: '0x0',
            ...transaction,
          },
        ],
        chainId: '0x1',
      } as any;
      const dappInfo = {
        origin: 'https://example.app',
        domain: 'example.app',
        protocol: 'https:',
        logo: '',
      };
      const requestHandler = {
        accounts: [],
        saveInLocalStorage: jest.fn(),
      } as any;

      await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

      expect(handleEvmErrorMock).toHaveBeenCalledWith(
        requestHandler,
        7,
        request,
        {
          code: 4200,
          message:
            'Keychain does not support EIP-4844 or EIP-7702 transactions',
        },
        'Keychain does not support EIP-4844 or EIP-7702 transactions',
        [],
        'https://example.app',
        true,
        undefined,
      );
      expect(evmRequestWithConfirmationMock).not.toHaveBeenCalled();
      expect(evmRequestWithoutConfirmationMock).not.toHaveBeenCalled();
    },
  );

  it('opens confirmation for a normal EIP-1559 send', async () => {
    const { ChainUtils } = await import('@popup/multichain/utils/chain.utils');
    const { EvmChainUtils } = await import('@popup/evm/utils/evm-chain.utils');
    const MkModule = (await import('@background/hive/modules/mk.module'))
      .default;
    const LocalStorageUtils = (await import('src/utils/localStorage.utils'))
      .default;
    const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
    const { DappRequestUtils } = await import('src/utils/dapp-request.utils');
    const from = '0x0000000000000000000000000000000000000001';
    (ChainUtils.getDefaultChains as jest.Mock).mockResolvedValue([
      { chainId: '0x1', type: 'EVM', name: 'Ethereum' },
    ]);
    (ChainUtils.getAllSetupChainsForType as jest.Mock).mockResolvedValue([
      { chainId: '0x1', type: 'EVM', name: 'Ethereum' },
    ]);
    (EvmChainUtils.getLastEvmChainIdForOrigin as jest.Mock).mockResolvedValue(
      '0x1',
    );
    (MkModule.getMk as jest.Mock).mockResolvedValue('mk');
    (LocalStorageUtils.getValueFromLocalStorage as jest.Mock).mockResolvedValue([
      { address: from },
    ]);
    (EvmWalletUtils.rebuildAccountsFromLocalStorage as jest.Mock).mockResolvedValue(
      [],
    );
    (EvmWalletUtils.getConnectedWallets as jest.Mock).mockResolvedValue([from]);
    (DappRequestUtils.isDappLocked as jest.Mock).mockResolvedValue(false);

    const request = {
      request_id: 49,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [
        {
          from,
          to: from,
          value: '0x1',
          type: '0x2',
        },
      ],
      chainId: '0x1',
    } as any;
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
    };
    const requestHandler = {
      accounts: [],
      saveInLocalStorage: jest.fn(),
    } as any;

    await initEvmRequestHandler(request, 7, dappInfo, requestHandler);

    expect(handleEvmErrorMock).not.toHaveBeenCalled();
    expect(evmRequestWithConfirmationMock).toHaveBeenCalledWith(
      requestHandler,
      7,
      request,
      dappInfo,
    );
  });
});
