import {
  doesMethodExist,
  EvmRequestMethod,
} from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { AddChainRequest } from '@popup/evm/interfaces/evm-requests.interfaces';
import { EvmRpcUrlUtils } from '@popup/evm/utils/evm-rpc-url.utils';
import { createRequestParamValidation } from 'hive-keychain-commons/lib/evm/request-param-validation.utils';
import { EvmAddressUtils } from 'src/utils/evm/evm-address.utils';
import { EvmCallBatchValidationUtils } from 'src/utils/evm/evm-call-batch-validation.utils';
import { EvmEncryptedMessageUtils } from 'src/utils/evm/evm-encrypted-message.utils';
import { EvmTypedDataUtils } from 'src/utils/evm/evm-typed-data.utils';
import { RequestPayloadUtils } from 'src/utils/request-payload.utils';
import { ImageUrlUtils } from 'src/utils/image-url.utils';

const EVM_HEX_DATA_REGEX = /^0x([0-9a-fA-F]{2})*$/;

const {
  getProviderRpcError,
  getSafeAddChainRpcUrls,
  validateAddEthereumChain,
  validateSendTransaction,
  validateSwitchEthereumChain,
} = createRequestParamValidation({
  isValidEvmAddress: EvmAddressUtils.isValidEvmAddress,
  isValidHttpsRpcUrl: (url) =>
    typeof url === 'string' && EvmRpcUrlUtils.isValidHttpsRpcUrl(url),
  getSafeImageUrl: ImageUrlUtils.getSafeImageUrl,
});

const assertParamsArray = (params: unknown): unknown[] => {
  if (!Array.isArray(params)) {
    throw getProviderRpcError(
      'invalidMethodParams',
      'Invalid parameter. Params must be an array.',
    );
  }

  return params;
};

const assertEvmAddressParam = (address: unknown) => {
  if (!EvmAddressUtils.isValidEvmAddress(address)) {
    throw getProviderRpcError(
      'invalidMethodParams',
      'Invalid parameter. Account address is not valid.',
    );
  }
};

export const validateEvmRequest = (request: unknown): EvmRequest => {
  if (!request || typeof request !== 'object') {
    throw getProviderRpcError('nonValidRequest', 'Missing request.');
  }

  const evmRequest = request as Partial<EvmRequest>;
  if (!RequestPayloadUtils.isValidRequestId(evmRequest.request_id)) {
    throw getProviderRpcError(
      'nonValidRequest',
      'Invalid request. Missing or invalid request_id.',
    );
  }

  if (typeof evmRequest.method !== 'string') {
    throw getProviderRpcError(
      'nonValidRequest',
      'Invalid request. Missing or invalid method.',
    );
  }

  if (!doesMethodExist(evmRequest.method)) {
    throw getProviderRpcError('nonExistingMethod');
  }

  const params = evmRequest.params ?? [];
  assertParamsArray(params);
  const method = evmRequest.method as EvmRequestMethod;
  validateRequest(method, params);

  const validatedParams =
    method === EvmRequestMethod.WALLET_ADD_ETH_CHAIN
      ? [
          {
            ...(params[0] as AddChainRequest),
            rpcUrls: getSafeAddChainRpcUrls(
              (params[0] as AddChainRequest).rpcUrls,
            ),
          },
          ...params.slice(1),
        ]
      : params;

  return {
    ...evmRequest,
    method,
    params: validatedParams,
  } as EvmRequest;
};

export const validateRequest = (
  method: EvmRequestMethod,
  params: any,
): boolean => {
  switch (method) {
    case EvmRequestMethod.ETH_SIGN_DATA_3:
    case EvmRequestMethod.ETH_SIGN_DATA_4: {
      const requestParams = assertParamsArray(params);
      try {
        EvmTypedDataUtils.parseEip712Message(requestParams[1]);
      } catch {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid EIP-712 typed data. Bool fields must be JSON booleans.',
        );
      }
      break;
    }
    case EvmRequestMethod.WALLET_SEND_CALLS:
      EvmCallBatchValidationUtils.validateSendCalls(assertParamsArray(params));
      break;
    case EvmRequestMethod.WALLET_GET_CAPABILITIES:
      EvmCallBatchValidationUtils.validateGetCapabilities(
        assertParamsArray(params),
      );
      break;
    case EvmRequestMethod.WALLET_GET_CALLS_STATUS:
    case EvmRequestMethod.WALLET_SHOW_CALLS_STATUS:
      if (assertParamsArray(params).length !== 1) {
        throw EvmCallBatchValidationUtils.error(
          -32602,
          'Expected a batch identifier',
        );
      }
      EvmCallBatchValidationUtils.assertId(params[0]);
      break;
    case EvmRequestMethod.SEND_TRANSACTION:
      validateSendTransaction(assertParamsArray(params ?? []));
      break;
    case EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN:
      validateSwitchEthereumChain(assertParamsArray(params));
      break;
    case EvmRequestMethod.WALLET_ADD_ETH_CHAIN:
      validateAddEthereumChain(assertParamsArray(params ?? []));
      break;
    case EvmRequestMethod.PERSONAL_SIGN: {
      const requestParams = assertParamsArray(params);
      const message = requestParams[0];

      if (typeof message !== 'string') {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Missing personal_sign message.',
        );
      }

      if (message.startsWith('0x') && !EVM_HEX_DATA_REGEX.test(message)) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. personal_sign message must be valid hexadecimal when it starts with 0x.',
        );
      }
      break;
    }
    case EvmRequestMethod.GET_ENCRYPTION_KEY: {
      const requestParams = assertParamsArray(params);

      if (requestParams.length < 1) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Missing account address.',
        );
      }

      assertEvmAddressParam(requestParams[0]);
      break;
    }
    case EvmRequestMethod.ETH_DECRYPT: {
      const requestParams = assertParamsArray(params);
      const encryptedMessage = requestParams[0];
      const accountAddress = requestParams[1];

      if (requestParams.length < 2) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Missing decrypt parameters.',
        );
      }

      try {
        EvmEncryptedMessageUtils.parseEncryptedMessage(encryptedMessage);
      } catch (err) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Encrypted message is invalid.',
        );
      }

      assertEvmAddressParam(accountAddress);
      break;
    }
  }
  return true;
};
