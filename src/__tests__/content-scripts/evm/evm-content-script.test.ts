import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EVM_SUBSCRIPTION_PORT_NAME, EvmEventName } from '@interfaces/evm-provider.interface';
import {
  sendErrorToEvm,
  sendEventToEvm,
  sendEvmRequestToBackground,
  sendEvmInitializeProviderRequest,
  sendResponseToEvm,
} from 'src/content-scripts/hive/web-interface/response.logic';
import { DocumentIdentityUtils } from 'src/content-scripts/document-identity.utils';
import 'src/content-scripts/evm/evm-content-script';

jest.mock('src/content-scripts/hive/web-interface/response.logic', () => ({
  sendErrorToEvm: jest.fn(),
  sendEventToEvm: jest.fn(),
  sendEvmChainToBackground: jest.fn(),
  sendEvmInitializeProviderRequest: jest.fn(),
  sendEvmRequestToBackground: jest.fn(),
  sendResponseToEvm: jest.fn(),
}));

describe('evm-content-script tests:\n', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('does not forward forged invalid EVM requests to the background', () => {
    document.dispatchEvent(
      new CustomEvent(EvmEventName.REQUEST, {
        detail: {
          request_id: 7,
          method: EvmRequestMethod.SEND_TRANSACTION,
          params: [{ to: 'not-an-address' }],
        },
      }),
    );

    expect(sendEvmRequestToBackground).not.toHaveBeenCalled();
    expect(sendErrorToEvm).toHaveBeenCalledWith({
      requestId: 7,
      request_id: 7,
      error: expect.objectContaining({
        code: -32602,
      }),
    });
  });

  it('forwards valid EVM requests to the background', () => {
    const detail = {
      request_id: 8,
      method: EvmRequestMethod.GET_CHAIN,
      params: [],
    };

    document.dispatchEvent(
      new CustomEvent(EvmEventName.REQUEST, {
        detail,
      }),
    );

    expect(sendErrorToEvm).not.toHaveBeenCalled();
    expect(sendEvmRequestToBackground).toHaveBeenCalledWith(
      detail,
      expect.objectContaining({ documentIdentity: expect.any(String) }),
    );
  });

  it('forwards a response only when its isolated document identity matches', () => {
    const value = { requestId: 8, result: 'confidential' };
    document.dispatchEvent(new CustomEvent(EvmEventName.REQUEST, {
      detail: { request_id: 8, method: EvmRequestMethod.GET_CHAIN, params: [] },
    }));
    const [, lifecycle] = jest.mocked(sendEvmRequestToBackground).mock.calls[0];

    (chrome.runtime.onMessage as any).callListeners({
      command: 'sendEvmResponse',
      documentIdentity: lifecycle.documentIdentity,
      value,
    });
    (chrome.runtime.onMessage as any).callListeners({
      command: 'sendEvmResponse',
      documentIdentity: DocumentIdentityUtils.getDocumentIdentity(),
      value: { ...value, originalRequest: { secret: true } },
    });

    expect(sendResponseToEvm).toHaveBeenCalledTimes(1);
    expect(sendResponseToEvm).toHaveBeenCalledWith(value);
  });

  it('initializes the provider without opening a lifecycle port and keeps the subscription port independent', () => {
    const port = {
      onDisconnect: { addListener: jest.fn() },
      disconnect: jest.fn(),
    };
    const connect = jest.spyOn(chrome.runtime, 'connect').mockReturnValue(port as unknown as chrome.runtime.Port);
    document.dispatchEvent(new CustomEvent(EvmEventName.INITIALIZE_PROVIDER_REQUEST));
    expect(sendEvmInitializeProviderRequest).toHaveBeenCalledTimes(1);
    expect(connect).not.toHaveBeenCalled();

    const sendEvent = (eventType: EvmEventName) => (chrome.runtime.onMessage as any).callListeners({
      command: 'sendEvmEventToContentScript',
      value: { eventType },
    });
    sendEvent(EvmEventName.ETH_SUBSCRIPTION_HOLD);
    expect(connect).toHaveBeenCalledWith({ name: EVM_SUBSCRIPTION_PORT_NAME });
    sendEvent(EvmEventName.ETH_SUBSCRIPTION_RELEASE);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
    connect.mockRestore();
  });

  it('rejects errors without isolated document identity before page handling', () => {
    (chrome.runtime.onMessage as any).callListeners({
      command: 'sendEvmError',
      value: { requestId: 9 },
    });

    expect(sendErrorToEvm).not.toHaveBeenCalled();
  });

  it('keeps general provider events outside request identity validation', () => {
    const event = { eventType: EvmEventName.CHAIN_CHANGED, args: ['0x1'] };

    (chrome.runtime.onMessage as any).callListeners({
      command: 'sendEvmEventToContentScript',
      value: event,
    });

    expect(sendEventToEvm).toHaveBeenCalledWith(event);
  });
});
