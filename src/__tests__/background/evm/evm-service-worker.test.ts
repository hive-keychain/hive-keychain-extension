import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { VaultCommand } from '@reference-data/vault-message-key.enum';

const addCustomChainMock = jest.fn();
const addChainToSetupChainsMock = jest.fn();
const setActiveRpcMock = jest.fn();
const initEvmRequestHandlerMock = jest.fn();
const getFromLocalStorageMock = jest.fn();
const removeApplyingDialogApprovalMock = jest.fn();
const syncSharedDialogWindowMock = jest.fn();
const performEvmOperationMock = jest.fn();
const setAccountsForOriginMock = jest.fn();
const setChainIdForOriginMock = jest.fn();
const addWhitelistedChainForOriginMock = jest.fn();
const getAccountsForOriginMock = jest.fn();
const getChainIdForOriginMock = jest.fn();
const persistEvmDappLogoForDomainMock = jest.fn();
const tabsSendMessageMock = jest.fn();
const isCurrentDocumentMock = jest.fn();
const executeInternalSubmissionMock = jest.fn();
const readyMock = jest.fn();

const createDeferred = <T = void>() => {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));
const getInternalSender = () =>
  ({
    id: chrome.runtime.id,
    url: chrome.runtime.getURL('dialog.html'),
  }) as chrome.runtime.MessageSender;

jest.mock('@background/evm/requests/init', () => ({
  initEvmRequestHandler: (...args: any[]) => initEvmRequestHandlerMock(...args),
}));

jest.mock('@background/evm/requests/operations/perform-operation', () => ({
  performEvmOperation: (...args: any[]) => performEvmOperationMock(...args),
}));

jest.mock('@background/evm/requests/evm-request-handler', () => ({
  EvmRequestHandler: {
    getFromLocalStorage: (...args: any[]) => getFromLocalStorageMock(...args),
    removeApplyingDialogApproval: (...args: unknown[]) =>
      removeApplyingDialogApprovalMock(...args),
  },
}));

jest.mock('@background/multichain/dialog-coordinator', () => ({
  syncSharedDialogWindow: () => syncSharedDialogWindowMock(),
}));

jest.mock('@background/multichain/pending-request-lifecycle', () => ({
  PendingRequestLifecycle: {
    isCurrent: (...args: unknown[]) => isCurrentDocumentMock(...args),
    ready: () => readyMock(),
  },
}));

jest.mock('@popup/evm/utils/evm-addresses.utils', () => ({
  EvmAddressesUtils: { saveDomainAddress: jest.fn() },
}));

jest.mock('src/utils/evm/evm-submission-client.utils', () => ({
  EvmSubmissionClientUtils: {
    execute: (...args: unknown[]) => executeInternalSubmissionMock(...args),
  },
}));

jest.mock('@background/evm/evm-provider-state.utils', () => ({
  addWhitelistedChainForOrigin: (...args: any[]) =>
    addWhitelistedChainForOriginMock(...args),
  getChainIdForOrigin: (...args: any[]) => getChainIdForOriginMock(...args),
  getAccountsForOrigin: (...args: any[]) => getAccountsForOriginMock(...args),
  setAccountsForOrigin: (...args: any[]) => setAccountsForOriginMock(...args),
  setChainIdForOrigin: (...args: any[]) => setChainIdForOriginMock(...args),
  persistEvmDappLogoForDomain: (...args: any[]) =>
    persistEvmDappLogoForDomainMock(...args),
}));

jest.mock('src/utils/communication.utils', () => ({
  CommunicationUtils: {
    tabsSendMessage: (...args: any[]) => tabsSendMessageMock(...args),
  },
}));

jest.mock('@popup/multichain/utils/chain.utils', () => ({
  ChainUtils: {
    addCustomChain: (...args: any[]) => addCustomChainMock(...args),
    addChainToSetupChains: (...args: any[]) =>
      addChainToSetupChainsMock(...args),
  },
}));

jest.mock('@popup/evm/utils/evm-rpc.utils', () => ({
  EvmRpcUtils: {
    setActiveRpc: (...args: any[]) => setActiveRpcMock(...args),
  },
}));

jest.mock('@popup/evm/utils/evm-chain.utils', () => ({
  EvmChainUtils: {
    getLastEvmChainIdForOrigin: jest.fn(),
  },
}));

describe('evm service worker', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Object.defineProperty(chrome.runtime, 'id', {
      configurable: true,
      value: 'keychain-test-extension',
    });
    (chrome.runtime.getURL as jest.Mock).mockImplementation(
      (path: string) => `chrome-extension://keychain-test-extension/${path}`,
    );
    initEvmRequestHandlerMock.mockResolvedValue(undefined);
    isCurrentDocumentMock.mockReturnValue(true);
    readyMock.mockResolvedValue(undefined);
    performEvmOperationMock.mockResolvedValue(undefined);
    setAccountsForOriginMock.mockResolvedValue([]);
    setChainIdForOriginMock.mockResolvedValue('0x2105');
    getAccountsForOriginMock.mockResolvedValue([]);
    addWhitelistedChainForOriginMock.mockResolvedValue(['0x1']);
    getChainIdForOriginMock.mockResolvedValue('0x1');
    persistEvmDappLogoForDomainMock.mockResolvedValue(undefined);
  });

  const importListener = async () => {
    const addListenerSpy = jest.spyOn(chrome.runtime.onMessage, 'addListener');
    await import('src/background/evm/evm-service-worker');
    expect(addListenerSpy).toHaveBeenCalled();
    return addListenerSpy.mock.calls[addListenerSpy.mock.calls.length - 1][0];
  };

  it.each(Object.values(VaultCommand))(
    'does not answer Firefox vault %s messages',
    async (command) => {
      const listener = await importListener();
      const sendResponse = jest.fn();

      expect(
        listener({ command, key: '__MK' }, getInternalSender(), sendResponse),
      ).toBe(false);
      await flushAsync();
      expect(sendResponse).not.toHaveBeenCalled();
    },
  );

  it('redirects failed top-frame ENS navigation to the ENS manager', async () => {
    const { handleEnsNavigationError } =
      await import('src/background/evm/evm-service-worker');

    handleEnsNavigationError({
      frameId: 0,
      tabId: 12,
      url: 'https://alice.eth/',
    } as chrome.webNavigation.WebNavigationFramedErrorCallbackDetails);

    expect(chrome.tabs.update).toHaveBeenCalledWith(12, {
      url: 'https://app.ens.domains/alice.eth',
    });
  });

  it.each([
    ['iframe navigation', 3, 'https://alice.eth/'],
    ['ENS-looking path', 0, 'https://example.com/alice.eth/'],
    ['unrelated hostname', 0, 'https://example.com/'],
  ])('ignores failed %s', async (_case, frameId, url) => {
    const { handleEnsNavigationError } =
      await import('src/background/evm/evm-service-worker');

    handleEnsNavigationError({
      frameId,
      tabId: 12,
      url,
    } as chrome.webNavigation.WebNavigationFramedErrorCallbackDetails);

    expect(chrome.tabs.update).not.toHaveBeenCalled();
  });

  it('persists a custom chain and retries the original switch request', async () => {
    const requestHandler = {
      setRequestDialogByLocator: jest.fn(),
      getRequestDataByLocator: jest.fn(),
      transitionApproval: jest.fn().mockResolvedValue(true),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);

    const listener = await importListener();
    const { EvmLightNodeRegistrationModule } =
      await import('@background/evm/evm-light-node-registration.module');
    const registerSpy = jest
      .spyOn(EvmLightNodeRegistrationModule, 'reconcile')
      .mockResolvedValue(true);

    const request = {
      request_id: 99,
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: '0x539' }],
    };
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
      requestSource: {
        tab: 12,
        frameId: 0,
        origin: 'https://example.app',
        documentIdentity: 'document',
        lifecycleId: 'connection',
      },
    };
    requestHandler.getRequestDataByLocator.mockReturnValue({ request, dappInfo });
    const requestedChain = {
      type: 'EVM',
      isCustom: true,
      active: true,
      name: 'Local Chain',
      chainId: '0x539',
      mainToken: 'ETH',
      logo: '',
      rpcs: [{ url: 'https://rpc.local', isDefault: true }],
      defaultTransactionType: 'EIP_1559',
    };

    await listener(
      {
        command: BackgroundCommand.ACCEPT_ADD_CUSTOM_EVM_CHAIN,
        value: {
          request,
          tab: 12,
          dappInfo,
          requestedChain,
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(addCustomChainMock).toHaveBeenCalledWith(requestedChain);
    expect(registerSpy).not.toHaveBeenCalled();
    expect(setActiveRpcMock).toHaveBeenCalledWith(
      requestedChain.rpcs[0],
      requestedChain,
    );
    expect(requestHandler.setRequestDialogByLocator).toHaveBeenCalledWith(
      {
        requestId: 99,
        ...dappInfo.requestSource,
      },
    );
    expect(initEvmRequestHandlerMock).toHaveBeenCalledWith(
      request,
      12,
      dappInfo,
      requestHandler,
    );
  });

  it('registers local addresses when a known chain is approved', async () => {
    addChainToSetupChainsMock.mockResolvedValue(undefined);
    const listener = await importListener();
    const { EvmLightNodeRegistrationModule } =
      await import('@background/evm/evm-light-node-registration.module');
    const registerSpy = jest
      .spyOn(EvmLightNodeRegistrationModule, 'reconcile')
      .mockResolvedValue(true);
    const requestedChain = {
      type: 'EVM',
      isCustom: false,
      name: 'Polygon',
      chainId: '0x89',
    };
    const request = { request_id: 4 };
    const dappInfo = {
      origin: 'https://example.app',
      domain: 'example.app',
      protocol: 'https:',
      logo: '',
      requestSource: { tab: 12, frameId: 0, origin: 'https://example.app', lifecycleId: 'connection' },
    };
    getFromLocalStorageMock.mockResolvedValue({
      getRequestDataByLocator: jest.fn().mockReturnValue({ request, dappInfo }),
      transitionApproval: jest.fn().mockResolvedValue(true),
    });

    await listener(
      {
        command: BackgroundCommand.ACCEPT_ADD_EVM_CHAIN,
        value: {
          request,
          tab: 12,
          dappInfo,
          requestedChain,
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(addChainToSetupChainsMock).toHaveBeenCalledWith(requestedChain);
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(initEvmRequestHandlerMock).toHaveBeenCalled();
  });

  it('sets provider chain for manual popup sync requests', async () => {
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.SET_EVM_PROVIDER_CHAIN,
        value: {
          origin: 'https://example.app',
          tabId: 12,
          chainId: '0x2105',
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(setChainIdForOriginMock).toHaveBeenCalledWith(
      'https://example.app',
      '0x2105',
      { tabId: 12 },
    );
  });

  it('rejects privileged commands from content scripts', async () => {
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.SET_EVM_PROVIDER_CHAIN,
        value: {
          origin: 'https://example.app',
          tabId: 12,
          chainId: '0x2105',
        },
      } as any,
      {
        id: chrome.runtime.id,
        url: 'https://malicious.example/',
      } as chrome.runtime.MessageSender,
      jest.fn(),
    );

    expect(setChainIdForOriginMock).not.toHaveBeenCalled();
  });

  it('rejects decrypt previews from content scripts', async () => {
    const listener = await importListener();
    const sendResponse = jest.fn();

    const result = listener(
      {
        command: BackgroundCommand.PREVIEW_EVM_DECRYPT,
        value: {
          request_id: 7,
          tab: 12,
          origin: 'https://example.app',
        },
      } as any,
      {
        id: chrome.runtime.id,
        url: 'https://malicious.example/',
      } as chrome.runtime.MessageSender,
      sendResponse,
    );

    expect(result).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: 'Unauthorized sender',
    });
    expect(getFromLocalStorageMock).not.toHaveBeenCalled();
  });

  it('initializes provider state for the sender document origin', async () => {
    const { EvmChainUtils } = await import('@popup/evm/utils/evm-chain.utils');
    (EvmChainUtils.getLastEvmChainIdForOrigin as jest.Mock).mockResolvedValue(
      '0x539',
    );
    getAccountsForOriginMock.mockResolvedValue(['0xabc123']);
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.SEND_EVM_INITIALIZE_PROVIDER_REQUEST,
      } as any,
      {
        origin: 'https://iframe.example',
        tab: {
          id: 12,
          url: 'https://host.example',
        },
      } as any,
      jest.fn(),
    );

    expect(EvmChainUtils.getLastEvmChainIdForOrigin).toHaveBeenCalledWith(
      'https://iframe.example',
    );
    expect(getAccountsForOriginMock).toHaveBeenCalledWith(
      'https://iframe.example',
    );
    expect(tabsSendMessageMock).toHaveBeenCalledWith(12, {
      command: BackgroundCommand.SEND_EVM_EVENT_TO_CONTENT_SCRIPT,
      value: {
        eventType: 'initializeProviderResponse',
        scope: {
          kind: 'origin',
          origin: 'https://iframe.example',
          tabId: 12,
        },
        args: {
          chainId: '0x539',
          accounts: ['0xabc123'],
        },
      },
    });
  });

  it('awaits cleanup after forwarding a connect request response', async () => {
    const cleanup = createDeferred();
    const request = {
      request_id: 101,
      method: EvmRequestMethod.REQUEST_ACCOUNTS,
      params: [],
    };
    const requestHandler = {
      getRequestDataByLocator: jest.fn().mockReturnValue({
        tab: 12,
        request,
        dappInfo: {
          origin: 'https://example.app',
          domain: 'example.app',
          protocol: 'https:',
          logo: 'https://example.app/icon.png',
          requestSource: {
            tab: 12,
            frameId: 0,
            documentIdentity: 'isolated-document-12',
            origin: 'https://example.app',
          },
        },
      }),
      removeRequestByLocator: jest.fn().mockReturnValue(cleanup.promise),
      transitionApproval: jest.fn().mockResolvedValue(true),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    setAccountsForOriginMock.mockResolvedValue(['0xabc123']);
    const listener = await importListener();

    let settled = false;
    const result = listener(
      {
        command: BackgroundCommand.SEND_EVM_RESPONSE_TO_SW,
        value: {
          requestId: 101,
          tab: 12,
          origin: 'https://example.app',
          requestSource: {
            tab: 12,
            frameId: 0,
            documentIdentity: 'isolated-document-12',
            origin: 'https://example.app',
          },
          result: ['0xabc123'],
          providerState: { accounts: ['0xabc123'] },
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    ).then(() => {
      settled = true;
    });

    await flushAsync();

    expect(requestHandler.getRequestDataByLocator).toHaveBeenCalledWith({
      requestId: 101,
      tab: 12,
      origin: 'https://example.app',
      frameId: 0,
      documentId: undefined,
      documentIdentity: 'isolated-document-12',
    });
    expect(requestHandler.removeRequestByLocator).toHaveBeenCalledWith({
      requestId: 101,
      tab: 12,
      origin: 'https://example.app',
      frameId: 0,
      documentId: undefined,
      documentIdentity: 'isolated-document-12',
    });
    expect(settled).toBe(false);

    cleanup.resolve();
    await result;

    expect(settled).toBe(true);
    expect(setAccountsForOriginMock).toHaveBeenCalledWith(
      'https://example.app',
      ['0xabc123'],
    );
    expect(addWhitelistedChainForOriginMock).toHaveBeenCalledWith(
      'https://example.app',
      '0x1',
    );
    expect(persistEvmDappLogoForDomainMock).toHaveBeenCalledWith(
      expect.objectContaining({ domain: 'example.app' }),
      1,
    );
    expect(tabsSendMessageMock).toHaveBeenCalledWith(
      12,
      {
        command: BackgroundCommand.SEND_EVM_RESPONSE,
        documentIdentity: 'isolated-document-12',
        value: {
          requestId: 101,
          result: ['0xabc123'],
        },
      },
      { frameId: 0 },
    );
  });

  it('ignores EVM responses without a complete request locator', async () => {
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.SEND_EVM_RESPONSE_TO_SW,
        value: {
          requestId: 101,
          tab: 12,
          result: ['0xabc123'],
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(getFromLocalStorageMock).not.toHaveBeenCalled();
    expect(tabsSendMessageMock).not.toHaveBeenCalled();
  });

  it('does not resolve an EVM response when the locator does not match', async () => {
    const requestHandler = {
      getRequestDataByLocator: jest.fn().mockReturnValue(undefined),
      removeRequestByLocator: jest.fn(),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.SEND_EVM_RESPONSE_TO_SW,
        value: {
          requestId: 101,
          tab: 12,
          origin: 'https://wrong.example',
          result: ['0xabc123'],
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(requestHandler.getRequestDataByLocator).toHaveBeenCalledWith({
      requestId: 101,
      tab: 12,
      origin: 'https://wrong.example',
    });
    expect(requestHandler.removeRequestByLocator).not.toHaveBeenCalled();
    expect(tabsSendMessageMock).not.toHaveBeenCalled();
  });

  it('awaits cleanup after rejecting a connect request', async () => {
    const cleanup = createDeferred<number>();
    const startup = createDeferred();
    readyMock.mockReturnValue(startup.promise);
    const requestHandler = {
      cancelApproval: jest.fn().mockReturnValue(cleanup.promise),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    const listener = await importListener();

    let settled = false;
    const result = listener(
      {
        command: BackgroundCommand.REJECT_EVM_TRANSACTION,
        value: {
          request: {
            request_id: 102,
            method: EvmRequestMethod.REQUEST_ACCOUNTS,
            params: [],
          },
          tab: 12,
          domain: 'example.app',
          origin: 'https://example.app',
          requestSource: {
            tab: 12,
            frameId: 0,
            documentIdentity: 'isolated-document-12',
            origin: 'https://example.app',
          },
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    ).then(() => {
      settled = true;
    });

    await flushAsync();
    expect(requestHandler.cancelApproval).not.toHaveBeenCalled();
    startup.resolve();
    await flushAsync();

    expect(requestHandler.cancelApproval).toHaveBeenCalledWith({
      requestId: 102,
      tab: 12,
      origin: 'https://example.app',
      frameId: 0,
      documentId: undefined,
      documentIdentity: 'isolated-document-12',
    });
    expect(settled).toBe(false);

    cleanup.resolve(1);
    await result;

    expect(settled).toBe(true);
    expect(tabsSendMessageMock).toHaveBeenCalledWith(
      12,
      {
        command: BackgroundCommand.SEND_EVM_ERROR,
        documentIdentity: 'isolated-document-12',
        value: {
          requestId: 102,
          error: expect.objectContaining({ code: 4001 }),
        },
      },
      { frameId: 0 },
    );
  });

  it('rejects approval from a disconnected port even while the request is still in storage', async () => {
    const request = { request_id: 105, method: EvmRequestMethod.PERSONAL_SIGN, params: [] };
    const source = {
      tab: 12,
      frameId: 0,
      origin: 'https://example.app',
      documentIdentity: 'isolated',
      lifecycleId: 'closed-connection',
    };
    getFromLocalStorageMock.mockResolvedValue({
      getRequestDataByLocator: jest.fn().mockReturnValue({
        request,
        dappInfo: { origin: source.origin, requestSource: source },
      }),
    });
    isCurrentDocumentMock.mockReturnValue(false);
    const listener = await importListener();
    await listener({
      command: BackgroundCommand.ACCEPT_EVM_TRANSACTION,
      value: { request, tab: 12, origin: source.origin, requestSource: source },
    }, getInternalSender(), jest.fn());

    expect(isCurrentDocumentMock).toHaveBeenCalledWith(source);
    expect(performEvmOperationMock).not.toHaveBeenCalled();
  });

  it('settles a failed claimed approval and refreshes the queue even after the lifecycle port disconnects', async () => {
    const listener = await importListener();
    const sendResponse = jest.fn();
    const source = {
      tab: 12,
      frameId: 2,
      documentId: 'native-document',
      documentIdentity: 'isolated-document',
      origin: 'https://example.app',
      lifecycleId: 'closed-connection',
    };
    const locator = { ...source, requestId: 105 };
    const message = { command: BackgroundCommand.FAIL_EVM_DIALOG_APPROVAL, value: { locator } };
    isCurrentDocumentMock.mockReturnValue(false);
    removeApplyingDialogApprovalMock.mockResolvedValueOnce({
      request_id: 105,
      dappInfo: { requestSource: source },
    });
    tabsSendMessageMock.mockResolvedValueOnce(false);

    expect(listener(message, getInternalSender(), sendResponse)).toBe(true);
    await flushAsync();

    expect(removeApplyingDialogApprovalMock).toHaveBeenCalledWith(locator);
    expect(tabsSendMessageMock).toHaveBeenCalledTimes(1);
    expect(tabsSendMessageMock).toHaveBeenCalledWith(12, {
      command: BackgroundCommand.SEND_EVM_ERROR,
      documentIdentity: 'isolated-document',
      value: { requestId: 105, error: expect.objectContaining({ code: -32603 }) },
    }, { frameId: 2, documentId: 'native-document' });
    expect(syncSharedDialogWindowMock).toHaveBeenCalledTimes(1);
    expect(sendResponse).toHaveBeenCalledWith({ success: true, result: true });
  });

  it('rejects failed-approval commands from a content script', async () => {
    const listener = await importListener();
    const sendResponse = jest.fn();

    expect(listener({ command: BackgroundCommand.FAIL_EVM_DIALOG_APPROVAL }, {
      id: chrome.runtime.id,
      tab: { id: 12 } as chrome.tabs.Tab,
      url: 'https://example.app',
    }, sendResponse)).toBe(false);

    expect(removeApplyingDialogApprovalMock).not.toHaveBeenCalled();
    expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  it('executes an internal transaction submission without a document connection', async () => {
    const listener = await importListener();
    const sendResponse = jest.fn();
    isCurrentDocumentMock.mockReturnValue(false);
    executeInternalSubmissionMock.mockResolvedValue('result');
    const value = { command: 'internal' };

    expect(listener({
      command: BackgroundCommand.EVM_TRANSACTION_SUBMISSION,
      value,
    }, getInternalSender(), sendResponse)).toBe(true);
    await flushAsync();

    expect(executeInternalSubmissionMock).toHaveBeenCalledWith(value);
    expect(isCurrentDocumentMock).not.toHaveBeenCalled();
    expect(sendResponse).toHaveBeenCalledWith({ success: true, result: 'result' });
  });

  it('awaits the EVM operation after confirming a transaction request', async () => {
    const operation = createDeferred();
    const startup = createDeferred();
    readyMock.mockReturnValue(startup.promise);
    const request = {
      request_id: 103,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [],
    };
    const requestHandler = {
      transitionApproval: jest.fn().mockResolvedValue(true),
      getRequestDataByLocator: jest.fn().mockReturnValue({
        request,
        dappInfo: {
          origin: 'https://example.app',
          domain: 'stored.example.app',
        },
      }),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    performEvmOperationMock.mockReturnValue(operation.promise);
    const listener = await importListener();

    let settled = false;
    const result = listener(
      {
        command: BackgroundCommand.ACCEPT_EVM_TRANSACTION,
        value: {
          request,
          tab: 12,
          domain: 'example.app',
          origin: 'https://example.app',
          extraData: { gasLimit: '0x5208' },
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    ).then(() => {
      settled = true;
    });

    await flushAsync();
    expect(performEvmOperationMock).not.toHaveBeenCalled();
    startup.resolve();
    await flushAsync();

    expect(requestHandler.getRequestDataByLocator).toHaveBeenCalledWith({
      requestId: 103,
      tab: 12,
      origin: 'https://example.app',
    });
    expect(performEvmOperationMock).toHaveBeenCalledWith(
      requestHandler,
      request,
      12,
      'stored.example.app',
      'https://example.app',
      { gasLimit: '0x5208' },
      undefined,
    );
    expect(settled).toBe(false);

    operation.resolve();
    await result;

    expect(settled).toBe(true);
  });

  it('uses the persisted request when the accepted dialog request was changed', async () => {
    const persistedRequest = {
      request_id: 104,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [{ from: '0xabc', to: '0xdef', value: '0x1' }],
    };
    const tamperedDialogRequest = {
      request_id: 104,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [{ from: '0xabc', to: '0xattacker', value: '0xffff' }],
    };
    const requestHandler = {
      transitionApproval: jest.fn().mockResolvedValue(true),
      getRequestDataByLocator: jest.fn().mockReturnValue({
        request: persistedRequest,
        dappInfo: {
          origin: 'https://example.app',
          domain: 'example.app',
        },
      }),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.ACCEPT_EVM_TRANSACTION,
        value: {
          request: tamperedDialogRequest,
          tab: 12,
          domain: 'example.app',
          origin: 'https://example.app',
          extraData: { gasLimit: '0x5208' },
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(performEvmOperationMock).toHaveBeenCalledWith(
      requestHandler,
      persistedRequest,
      12,
      'example.app',
      'https://example.app',
      { gasLimit: '0x5208' },
      undefined,
    );
    expect(performEvmOperationMock).not.toHaveBeenCalledWith(
      expect.anything(),
      tamperedDialogRequest,
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it.each([
    BackgroundCommand.PREVIEW_EVM_CALLS,
    BackgroundCommand.GET_EVM_CALLS_STATUS,
    BackgroundCommand.EVM_TRANSACTION_SUBMISSION,
  ])(
    'rejects batch internal command %s from a content script',
    async (command) => {
      const listener = await importListener();
      const response = jest.fn();
      expect(
        listener(
          { command, value: {} },
          {
            id: chrome.runtime.id,
            url: 'https://example.app',
            tab: { id: 1 },
          } as any,
          response,
        ),
      ).toBe(false);
      expect(response).toHaveBeenCalledWith({
        success: false,
        error: { code: 4100, message: 'Extension page required' },
      });
      expect(getFromLocalStorageMock).not.toHaveBeenCalled();
    },
  );

  it('does not execute duplicate batch confirmations while the first is running', async () => {
    const request = {
      request_id: 999,
      method: EvmRequestMethod.WALLET_SEND_CALLS,
      params: [],
    };
    const requestData = {
      request,
      dappInfo: { origin: 'https://example.app', domain: 'example.app' },
    };
    getFromLocalStorageMock.mockResolvedValue({
      getRequestDataByLocator: jest.fn(() => requestData),
      transitionApproval: jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false),
    });
    const operation = createDeferred();
    performEvmOperationMock.mockReturnValue(operation.promise);
    const listener = await importListener();
    const message = {
      command: BackgroundCommand.ACCEPT_EVM_TRANSACTION,
      value: {
        request,
        origin: 'https://example.app',
        domain: 'example.app',
        tab: 1,
      },
    };
    const sender = {
      id: chrome.runtime.id,
      url: chrome.runtime.getURL('dialog.html'),
    };
    const first = listener(message, sender, jest.fn());
    const second = listener(message, sender, jest.fn());
    await flushAsync();
    expect(performEvmOperationMock).toHaveBeenCalledTimes(1);
    operation.resolve();
    await Promise.all([first, second]);
  });

  it('does not perform an EVM operation when the accepted request locator does not match', async () => {
    const requestHandler = {
      getRequestDataByLocator: jest.fn().mockReturnValue(undefined),
    };
    getFromLocalStorageMock.mockResolvedValue(requestHandler);
    const listener = await importListener();

    await listener(
      {
        command: BackgroundCommand.ACCEPT_EVM_TRANSACTION,
        value: {
          request: {
            request_id: 105,
            method: EvmRequestMethod.SEND_TRANSACTION,
            params: [],
          },
          tab: 12,
          domain: 'example.app',
          origin: 'https://example.app',
          extraData: { gasLimit: '0x5208' },
        },
      } as any,
      getInternalSender(),
      jest.fn(),
    );

    expect(requestHandler.getRequestDataByLocator).toHaveBeenCalledWith({
      requestId: 105,
      tab: 12,
      origin: 'https://example.app',
    });
    expect(performEvmOperationMock).not.toHaveBeenCalled();
  });
});
