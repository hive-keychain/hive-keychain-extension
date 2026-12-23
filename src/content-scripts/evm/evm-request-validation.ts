import {
  doesMethodExist,
  EvmRequestMethod,
} from '@background/evm/evm-methods/evm-methods.list';
import {
  EvmRequest,
  ProviderRpcError,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import { AddChainRequest } from '@popup/evm/interfaces/evm-requests.interfaces';
import {
  EvmTransactionType,
  getAllTransactionTypes,
  ProviderTransactionData,
} from '@popup/evm/interfaces/evm-transactions.interface';
import { EvmRpcUrlUtils } from '@popup/evm/utils/evm-rpc-url.utils';
import { EvmAddressUtils } from 'src/utils/evm/evm-address.utils';
import { EvmCallBatchValidationUtils } from 'src/utils/evm/evm-call-batch-validation.utils';
import { EvmEncryptedMessageUtils } from 'src/utils/evm/evm-encrypted-message.utils';
import { EvmTypedDataUtils } from 'src/utils/evm/evm-typed-data.utils';
import { RequestPayloadUtils } from 'src/utils/request-payload.utils';
import { ImageUrlUtils } from 'src/utils/image-url.utils';

const EVM_CHAIN_ID_REGEX = /^0x[1-9a-fA-F][0-9a-fA-F]*$/;
const EVM_HEX_DATA_REGEX = /^0x([0-9a-fA-F]{2})*$/;

const getProviderRpcError = (
  error: keyof typeof ProviderRpcErrorList,
  message?: string,
) =>
  ({
    ...ProviderRpcErrorList[error],
    ...(message ? { message } : {}),
  }) as ProviderRpcError;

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

const getSafeAddChainRpcUrls = (rpcUrls: unknown[]): string[] =>
  rpcUrls.filter(
    (rpcUrl): rpcUrl is string =>
      typeof rpcUrl === 'string' && EvmRpcUrlUtils.isValidHttpsRpcUrl(rpcUrl),
  );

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
    case EvmRequestMethod.SEND_TRANSACTION: {
      const requestParams = assertParamsArray(params ?? []);
      const transactionParams = requestParams[0] as
        | ProviderTransactionData
        | undefined;

      if (!transactionParams || typeof transactionParams !== 'object') {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: 'Invalid parameter. Missing transaction parameters.',
        } as ProviderRpcError;
      }

      if (transactionParams.type === EvmTransactionType.LEGACY) {
        if (
          !!transactionParams.maxFeePerGas ||
          !!transactionParams.maxPriorityFeePerGas
        ) {
          throw ProviderRpcErrorList.invalidMethodParams as ProviderRpcError;
        }
      }
      if (transactionParams.type === EvmTransactionType.EIP_1559) {
        if (!!transactionParams.gasPrice)
          throw ProviderRpcErrorList.invalidMethodParams as ProviderRpcError;
      }
      if (transactionParams.value && isNaN(Number(transactionParams.value))) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. Value is not a valid number (value: ${transactionParams.value})`,
        } as ProviderRpcError;
      }
      if (
        transactionParams.to &&
        !EvmAddressUtils.isValidEvmAddress(transactionParams.to)
      ) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. Receiver address is not valid (receiver: ${transactionParams.to})`,
        } as ProviderRpcError;
      }
      if (transactionParams.gasLimit && isNaN(transactionParams.gasLimit)) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. Gas limit is not a valid number (gasLimit: ${transactionParams.gasLimit})`,
        } as ProviderRpcError;
      }
      if (
        transactionParams.maxFeePerGas &&
        isNaN(Number(transactionParams.maxFeePerGas))
      ) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. Max fee per gas is not a valid number (max fee per gas: ${transactionParams.maxFeePerGas})`,
        } as ProviderRpcError;
      }
      if (
        transactionParams.type &&
        !getAllTransactionTypes().includes(transactionParams.type)
      ) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. Transaction Type should be included in [${getAllTransactionTypes().join(
            ', ',
          )}] (type: ${transactionParams.type})`,
        } as ProviderRpcError;
      }
      if (
        transactionParams.value &&
        !transactionParams.value.startsWith('0x')
      ) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. ${transactionParams.value} is not a valid hexadecimal`,
        } as ProviderRpcError;
      }
      break;
    }
    case EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN: {
      const requestParams = assertParamsArray(params);
      const switchParams = requestParams[0] as
        | { chainId?: unknown }
        | undefined;

      if (
        !switchParams ||
        typeof switchParams !== 'object' ||
        Array.isArray(switchParams)
      ) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameters. Missing chainId`,
        } as ProviderRpcError;
      }
      if (typeof switchParams.chainId !== 'string') {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. ChainId must be a string`,
        } as ProviderRpcError;
      }
      if (!EVM_CHAIN_ID_REGEX.test(switchParams.chainId)) {
        throw {
          ...ProviderRpcErrorList.invalidMethodParams,
          message: `Invalid parameter. ${switchParams.chainId} is not a valid chainId. It must be using hexadecimal format`,
        } as ProviderRpcError;
      }
      // if (
      //   !(await ChainUtils.getDefaultChains()).find(
      //     (chain: Chain) => chain.chainId === params[0].chainId,
      //   )
      // ) {
      //   throw {
      //     ...ProviderRpcErrorList.chainNotAdded,
      //     message: `Invalid parameter. ${params[0].chainId} hasn't been added to Keychain`,
      //   } as ProviderRpcError;
      // }
      break;
    }
    case EvmRequestMethod.WALLET_ADD_ETH_CHAIN: {
      const requestParams = assertParamsArray(params ?? []);
      const addChainParams = requestParams[0] as
        | Partial<AddChainRequest>
        | undefined;

      if (
        !addChainParams ||
        typeof addChainParams !== 'object' ||
        Array.isArray(addChainParams)
      ) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Missing chain parameters.',
        );
      }

      if (
        typeof addChainParams.chainId !== 'string' ||
        !EVM_CHAIN_ID_REGEX.test(addChainParams.chainId)
      ) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. ChainId must be a hexadecimal string.',
        );
      }

      if (
        !Array.isArray(addChainParams.rpcUrls) ||
        addChainParams.rpcUrls.length === 0
      ) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Missing RPC URLs.',
        );
      }

      if (getSafeAddChainRpcUrls(addChainParams.rpcUrls).length === 0) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. RPC URLs must use HTTPS.',
        );
      }

      if (
        addChainParams.blockExplorerUrls !== undefined &&
        (!Array.isArray(addChainParams.blockExplorerUrls) ||
          addChainParams.blockExplorerUrls.some(
            (blockExplorerUrl) =>
              typeof blockExplorerUrl !== 'string' ||
              !EvmRpcUrlUtils.isValidHttpsRpcUrl(blockExplorerUrl),
          ))
      ) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Block explorer URLs must use HTTPS.',
        );
      }

      if (
        addChainParams.iconUrls !== undefined &&
        (!Array.isArray(addChainParams.iconUrls) ||
          addChainParams.iconUrls.some(
            (iconUrl) =>
              typeof iconUrl !== 'string' ||
              !ImageUrlUtils.getSafeImageUrl(iconUrl),
          ))
      ) {
        throw getProviderRpcError(
          'invalidMethodParams',
          'Invalid parameter. Icon URLs must use public HTTPS URLs.',
        );
      }
      break;
    }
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
