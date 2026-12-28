import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import * as ObjectHash from 'object-hash';
import { getOriginFromUrl } from 'src/utils/browser-origin.utils';
import { normalizeEvmChainId } from 'src/utils/evm-provider-value.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

const EXPIRATION_TIME_MS =
  (Number(process.env.DUPLICATE_REQUEST_EXPIRATION_TIME_IN_MINUTES) || 60) *
  60 *
  1000;

const getRequestHash = (request: EvmRequest, origin: string) => {
  if (request.method !== EvmRequestMethod.SEND_TRANSACTION) return;
  const siteOrigin = getOriginFromUrl(origin);
  const chainId = normalizeEvmChainId(request.chainId);
  if (!siteOrigin || !chainId) return;
  return ObjectHash.MD5({
    method: request.method,
    params: request.params,
    origin: siteOrigin,
    chainId,
  });
};

const readSubmittedRequestHashes = async (): Promise<Record<string, unknown>> => {
  const hashes: unknown = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.EVM_LAST_HASH,
  );
  return hashes && typeof hashes === 'object' && !Array.isArray(hashes)
    ? (hashes as Record<string, unknown>)
    : {};
};

// Older entries stored opened reviews as objects, so only submission timestamps count.
const isRecentSubmission = (timestamp: unknown, now: number): boolean =>
  typeof timestamp === 'number' &&
  timestamp <= now &&
  timestamp > now - EXPIRATION_TIME_MS;

const hasSubmittedRequest = async (request: EvmRequest, origin: string) => {
  const hash = getRequestHash(request, origin);
  if (!hash) return false;
  const hashes = await readSubmittedRequestHashes();
  return isRecentSubmission(hashes[hash], Date.now());
};

// The background worker writes this cache. Serialize submissions from different tabs.
let pendingWrite: Promise<void> = Promise.resolve();
const recordSubmittedRequest = async (request: EvmRequest, origin: string) => {
  const hash = getRequestHash(request, origin);
  if (!hash) return;
  const write = pendingWrite.then(async () => {
    const hashes = await readSubmittedRequestHashes();
    const now = Date.now();
    const recentHashes = Object.fromEntries(
      Object.entries(hashes).filter(([, timestamp]) =>
        isRecentSubmission(timestamp, now),
      ),
    );
    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.EVM_LAST_HASH,
      { ...recentHashes, [hash]: now },
    );
  });
  pendingWrite = write.catch(() => undefined);
  await write;
};

export const EvmWarningUtils = { hasSubmittedRequest, recordSubmittedRequest };
