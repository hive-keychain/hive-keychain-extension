import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { ProviderRpcError } from '@interfaces/evm-provider.interface';
import {
  EvmTransactionType,
  ProviderTransactionData,
} from '@popup/evm/interfaces/evm-transactions.interface';
import {
  validateEvmRequest,
  validateRequest,
} from 'src/content-scripts/evm/evm-request-validation';

const getThrownError = (callback: () => unknown): ProviderRpcError => {
  try {
    callback();
  } catch (error) {
    return error as ProviderRpcError;
  }

  throw new Error('Expected callback to throw');
};

const validTransaction = {
  from: '0x0000000000000000000000000000000000000001',
  to: '0x0000000000000000000000000000000000000002',
  data: '0x',
  type: EvmTransactionType.EIP_1559,
  value: '0x1',
  maxFeePerGas: '0x1',
  maxPriorityFeePerGas: '0x1',
} as ProviderTransactionData;

const validAddChainRequest = {
  chainId: '0x14a34',
  chainName: 'Base Sepolia',
  rpcUrls: ['https://sepolia.base.org'],
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  blockExplorerUrls: ['https://sepolia.basescan.org'],
};

const validEncryptedData = {
  version: 'x25519-xsalsa20-poly1305',
  nonce: 'nonce',
  ephemPublicKey: 'ephem-public-key',
  ciphertext: 'ciphertext',
};

const validEvmAddress = '0x0000000000000000000000000000000000000001';
const usdcContractAddressLowercase =
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const usdcContractAddressMixedCase =
  '0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

const encodeJson = (value: unknown) => {
  return `0x${Buffer.from(JSON.stringify(value), 'utf8').toString('hex')}`;
};

const encodeText = (value: string) => {
  return `0x${Buffer.from(value, 'utf8').toString('hex')}`;
};

describe('evm-request-validation tests:\n', () => {
  it('normalizes missing params to an empty array', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.GET_CHAIN,
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.GET_CHAIN,
      params: [],
    });
  });

  it('keeps method-level validation permissive for methods without custom checks', () => {
    expect(validateRequest(EvmRequestMethod.WALLET_WATCH_ASSETS, {})).toBe(
      true,
    );
  });

  it('rejects a missing request', () => {
    expect(getThrownError(() => validateEvmRequest(undefined))).toMatchObject({
      code: -32600,
      message: 'Missing request.',
    });
  });

  it('rejects a missing request_id', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          method: EvmRequestMethod.GET_CHAIN,
          params: [],
        }),
      ),
    ).toMatchObject({
      code: -32600,
      message: 'Invalid request. Missing or invalid request_id.',
    });
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])(
    'rejects invalid request_id %s',
    (requestId) => {
      expect(
        getThrownError(() =>
          validateEvmRequest({
            request_id: requestId,
            method: EvmRequestMethod.GET_CHAIN,
            params: [],
          }),
        ),
      ).toMatchObject({ code: -32600 });
    },
  );

  it('rejects an unknown method', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: 'eth_fakeMethod',
          params: [],
        }),
      ),
    ).toMatchObject({
      code: -32601,
    });
  });

  it('rejects non-array params', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.GET_CHAIN,
          params: {},
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Params must be an array.',
    });
  });

  it('accepts eth_sendTransaction with mixed-case receiver addresses', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.SEND_TRANSACTION,
        params: [
          { ...validTransaction, to: usdcContractAddressMixedCase },
        ],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [{ ...validTransaction, to: usdcContractAddressMixedCase }],
    });

    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.SEND_TRANSACTION,
        params: [
          { ...validTransaction, to: usdcContractAddressLowercase },
        ],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.SEND_TRANSACTION,
      params: [{ ...validTransaction, to: usdcContractAddressLowercase }],
    });
  });

  it('rejects invalid eth_sendTransaction params', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.SEND_TRANSACTION,
          params: [{ ...validTransaction, to: 'not-an-address' }],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message:
        'Invalid parameter. Receiver address is not valid (receiver: not-an-address)',
    });
  });

  it('rejects missing wallet_switchEthereumChain params', () => {
    expect(
      getThrownError(() =>
        validateRequest(
          EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
          undefined,
        ),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Params must be an array.',
    });
  });

  it('rejects wallet_switchEthereumChain params without chainId', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
          params: [{}],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. ChainId must be a string',
    });
  });

  it('rejects decimal wallet_switchEthereumChain chainId params', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
          params: [{ chainId: '1' }],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message:
        'Invalid parameter. 1 is not a valid chainId. It must be using hexadecimal format',
    });
  });

  it('accepts valid wallet_switchEthereumChain hex chainId params and ignores extra fields', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
        params: [
          {
            chainId: '0x14a34',
            rpcUrls: ['https://sepolia.base.org'],
            chainName: 'Base Sepolia',
          },
        ],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.WALLET_SWITCH_ETHEREUM_CHAIN,
      params: [
        {
          chainId: '0x14a34',
          rpcUrls: ['https://sepolia.base.org'],
          chainName: 'Base Sepolia',
        },
      ],
    });
  });

  it('accepts wallet_addEthereumChain new-chain requests with HTTPS RPC URLs', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
        params: [validAddChainRequest],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
      params: [validAddChainRequest],
    });
  });

  it('filters unsafe wallet_addEthereumChain RPC URLs when a safe URL remains', () => {
    const request = {
      request_id: 1,
      method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
      params: [
        {
          ...validAddChainRequest,
          rpcUrls: [
            'http://rpc.example.com',
            'not-a-url',
            'https://sepolia.base.org',
          ],
        },
      ],
    };

    expect(validateEvmRequest(request)).toEqual({
      ...request,
      params: [
        {
          ...validAddChainRequest,
          rpcUrls: ['https://sepolia.base.org'],
        },
      ],
    });
    expect(request.params[0].rpcUrls).toEqual([
      'http://rpc.example.com',
      'not-a-url',
      'https://sepolia.base.org',
    ]);
    expect(
      validateRequest(EvmRequestMethod.WALLET_ADD_ETH_CHAIN, request.params),
    ).toBe(true);
  });

  it('rejects wallet_addEthereumChain when no safe RPC URL remains', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [
            {
              ...validAddChainRequest,
              rpcUrls: ['http://rpc.example.com'],
            },
          ],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. RPC URLs must use HTTPS.',
    });
  });

  it('rejects wallet_addEthereumChain with HTTP block explorer URLs', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [
            {
              ...validAddChainRequest,
              blockExplorerUrls: ['http://explorer.example.com'],
            },
          ],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Block explorer URLs must use HTTPS.',
    });
  });

  it('rejects wallet_addEthereumChain with missing or empty RPC URLs', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [{ ...validAddChainRequest, rpcUrls: [] }],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Missing RPC URLs.',
    });

    const requestWithoutRpcs = {
      chainId: validAddChainRequest.chainId,
      chainName: validAddChainRequest.chainName,
      nativeCurrency: validAddChainRequest.nativeCurrency,
    };
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [requestWithoutRpcs],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Missing RPC URLs.',
    });
  });

  it('rejects wallet_addEthereumChain with non-hex chainId', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [{ ...validAddChainRequest, chainId: '1' }],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. ChainId must be a hexadecimal string.',
    });
  });

  it('rejects wallet_addEthereumChain with zero chainId', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.WALLET_ADD_ETH_CHAIN,
          params: [{ ...validAddChainRequest, chainId: '0x0' }],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. ChainId must be a hexadecimal string.',
    });
  });

  describe.each([
    EvmRequestMethod.ETH_SIGN_DATA_3,
    EvmRequestMethod.ETH_SIGN_DATA_4,
  ])('%s', (method) => {
    const permit = {
      types: { Permit: [{ name: 'allowed', type: 'bool' }] },
      primaryType: 'Permit',
      domain: {},
    };
    const request = (data: unknown) => ({
      request_id: 1,
      method,
      params: [validEvmAddress, data],
    });

    it.each([true, false])('accepts boolean %s unchanged', (allowed) => {
      const data = { ...permit, message: { allowed } };
      for (const input of [data, JSON.stringify(data)]) {
        expect(validateEvmRequest(request(input))).toEqual(request(input));
      }
    });

    it.each(['false', 'true', '', 0, 1, null, undefined, {}, [false]])(
      'rejects a non-boolean allowed value of %j before confirmation',
      (allowed) => {
        const data = { ...permit, message: { allowed } };
        for (const input of [data, JSON.stringify(data)]) {
          expect(
            getThrownError(() => validateEvmRequest(request(input))),
          ).toMatchObject({ code: -32602 });
        }
      },
    );

    it('rejects malformed typed data with an invalid params error', () => {
      for (const input of ['{', null, {}, { ...permit, types: {} }]) {
        expect(
          getThrownError(() => validateEvmRequest(request(input))),
        ).toMatchObject({ code: -32602 });
      }
    });

    it('validates booleans declared in the domain', () => {
      const data = {
        ...permit,
        types: {
          ...permit.types,
          EIP712Domain: [{ name: 'flag', type: 'bool' }],
        },
        domain: { flag: 'false' },
        message: { allowed: true },
      };
      expect(
        getThrownError(() => validateEvmRequest(request(data))),
      ).toMatchObject({ code: -32602 });
    });
  });

  it('checks each boolean in nested structs and multidimensional arrays', () => {
    const batch = (flag: unknown) => ({
      types: {
        Batch: [{ name: 'items', type: 'Item[]' }],
        Item: [
          { name: 'flags', type: 'bool[2][]' },
          { name: 'label', type: 'string' },
        ],
      },
      primaryType: 'Batch',
      domain: {},
      message: {
        items: [
          { flags: [[true, false]], label: 'false' },
          { flags: [[false, true], [true, flag]], label: 'true' },
        ],
      },
    });
    const validate = (flag: unknown) =>
      validateRequest(EvmRequestMethod.ETH_SIGN_DATA_4, [
        validEvmAddress,
        batch(flag),
      ]);
    expect(validate(false)).toBe(true);
    expect(getThrownError(() => validate('false'))).toMatchObject({
      code: -32602,
    });
  });

  it('accepts eth_decrypt with valid encrypted message params', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.ETH_DECRYPT,
        params: [encodeJson(validEncryptedData), validEvmAddress],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.ETH_DECRYPT,
      params: [encodeJson(validEncryptedData), validEvmAddress],
    });
  });

  it('rejects eth_decrypt with missing params', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.ETH_DECRYPT,
          params: [],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Missing decrypt parameters.',
    });
  });

  it.each([
    ['missing hex prefix', '1234'],
    ['odd-length hex payload', '0x123'],
    ['non-hex payload', '0xzz'],
    ['malformed JSON', encodeText('{invalid-json')],
    [
      'unsupported version',
      encodeJson({ ...validEncryptedData, version: 'unsupported-version' }),
    ],
    [
      'missing ciphertext',
      encodeJson({ ...validEncryptedData, ciphertext: undefined }),
    ],
  ])('rejects eth_decrypt with %s', (_label, encryptedMessage) => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.ETH_DECRYPT,
          params: [encryptedMessage, validEvmAddress],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Encrypted message is invalid.',
    });
  });

  it('rejects eth_decrypt with invalid account address', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.ETH_DECRYPT,
          params: [encodeJson(validEncryptedData), 'not-an-address'],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Account address is not valid.',
    });
  });

  it('accepts eth_getEncryptionPublicKey with a valid account address', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.GET_ENCRYPTION_KEY,
        params: [validEvmAddress],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.GET_ENCRYPTION_KEY,
      params: [validEvmAddress],
    });

    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.GET_ENCRYPTION_KEY,
        params: [usdcContractAddressMixedCase],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.GET_ENCRYPTION_KEY,
      params: [usdcContractAddressMixedCase],
    });
  });

  it('accepts personal_sign with valid even-length hex data', () => {
    expect(
      validateEvmRequest({
        request_id: 1,
        method: EvmRequestMethod.PERSONAL_SIGN,
        params: [encodeText('Hello'), validEvmAddress],
      }),
    ).toEqual({
      request_id: 1,
      method: EvmRequestMethod.PERSONAL_SIGN,
      params: [encodeText('Hello'), validEvmAddress],
    });
  });

  it('accepts personal_sign with empty hex data', () => {
    expect(
      validateRequest(EvmRequestMethod.PERSONAL_SIGN, [
        '0x',
        validEvmAddress,
      ]),
    ).toBe(true);
  });

  it('accepts personal_sign with a plain-text message', () => {
    expect(
      validateRequest(EvmRequestMethod.PERSONAL_SIGN, [
        'Hello',
        validEvmAddress,
      ]),
    ).toBe(true);
  });

  it('rejects personal_sign when a 0x message is not valid hex', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.PERSONAL_SIGN,
          params: ['0x48656c6c6f please approve', validEvmAddress],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message:
        'Invalid parameter. personal_sign message must be valid hexadecimal when it starts with 0x.',
    });
  });

  it('rejects personal_sign when a 0x message has odd-length hex', () => {
    expect(
      getThrownError(() =>
        validateRequest(EvmRequestMethod.PERSONAL_SIGN, [
          '0x0',
          validEvmAddress,
        ]),
      ),
    ).toMatchObject({
      code: -32602,
      message:
        'Invalid parameter. personal_sign message must be valid hexadecimal when it starts with 0x.',
    });
  });

  it('rejects eth_getEncryptionPublicKey with missing account address', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.GET_ENCRYPTION_KEY,
          params: [],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Missing account address.',
    });
  });

  it('rejects eth_getEncryptionPublicKey with invalid account address', () => {
    expect(
      getThrownError(() =>
        validateEvmRequest({
          request_id: 1,
          method: EvmRequestMethod.GET_ENCRYPTION_KEY,
          params: ['not-an-address'],
        }),
      ),
    ).toMatchObject({
      code: -32602,
      message: 'Invalid parameter. Account address is not valid.',
    });
  });
});
