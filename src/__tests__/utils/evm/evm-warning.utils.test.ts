import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import * as ObjectHash from 'object-hash';
import { EvmWarningUtils } from 'src/utils/evm/evm-warning.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

const origin = 'https://example.app';
const request: EvmRequest = {
  request_id: 1,
  method: EvmRequestMethod.SEND_TRANSACTION,
  chainId: '0x1',
  params: [
    {
      from: '0x0000000000000000000000000000000000000001',
      to: '0x0000000000000000000000000000000000000002',
      value: '0x1',
    },
  ],
};

describe('EVM duplicate transaction notice', () => {
  let storedHashes: Record<string, unknown> | undefined;
  beforeEach(() => {
    storedHashes = undefined;
    jest
      .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
      .mockImplementation(async () => storedHashes);
    jest
      .spyOn(LocalStorageUtils, 'saveValueInLocalStorage')
      .mockImplementation(async (_key, value) => {
        storedHashes = value;
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it('does not count repeated reviews or legacy entries recorded before approval', async () => {
    const legacyHash = ObjectHash.MD5({
      method: request.method,
      params: request.params,
    });
    storedHashes = {
      [legacyHash]: { request, timestamp: Date.now(), domain: 'example.app' },
    };

    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, origin),
    ).resolves.toBe(false);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, origin),
    ).resolves.toBe(false);
    expect(LocalStorageUtils.saveValueInLocalStorage).not.toHaveBeenCalled();

    await EvmWarningUtils.recordSubmittedRequest(request, origin);
    expect(Object.values(storedHashes)).toEqual([expect.any(Number)]);
    await expect(
      EvmWarningUtils.hasSubmittedRequest({ ...request, request_id: 2 }, origin),
    ).resolves.toBe(true);
  });

  it('scopes identical requests to their origin and chain', async () => {
    await EvmWarningUtils.recordSubmittedRequest(request, origin);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, 'https://example.app:8443'),
    ).resolves.toBe(false);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, 'http://example.app'),
    ).resolves.toBe(false);
    await expect(
      EvmWarningUtils.hasSubmittedRequest({ ...request, chainId: '0x89' }, origin),
    ).resolves.toBe(false);
  });

  it('retains concurrent submissions and expires them after the duplicate window', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const otherOrigin = 'https://other.example';
    await Promise.all([
      EvmWarningUtils.recordSubmittedRequest(request, origin),
      EvmWarningUtils.recordSubmittedRequest(request, otherOrigin),
    ]);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, origin),
    ).resolves.toBe(true);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, otherOrigin),
    ).resolves.toBe(true);

    const windowMinutes =
      Number(process.env.DUPLICATE_REQUEST_EXPIRATION_TIME_IN_MINUTES) || 60;
    clock.mockReturnValue(now + windowMinutes * 60 * 1000);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, origin),
    ).resolves.toBe(false);
  });

  it('can record a later submission after a cache write fails', async () => {
    jest
      .mocked(LocalStorageUtils.saveValueInLocalStorage)
      .mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(
      EvmWarningUtils.recordSubmittedRequest(request, origin),
    ).rejects.toThrow('Storage unavailable');
    await EvmWarningUtils.recordSubmittedRequest(request, origin);
    await expect(
      EvmWarningUtils.hasSubmittedRequest(request, origin),
    ).resolves.toBe(true);
  });
});
