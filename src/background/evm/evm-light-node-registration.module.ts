import { EvmLightNodeApi, EvmLightNodeApiError } from '@api/evm-light-node';
import { EvmLightNodeRegistrationResult } from '@popup/evm/interfaces/evm-light-node.interface';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import EncryptedLocalStorageUtils from 'src/utils/encrypted-local-storage.utils';
import { getValueFromLocalStorageRaw } from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

const STORAGE_KEY = LocalStorageKeyEnum.EVM_LIGHT_NODE_REGISTRATION_STATE;
const STATE_VERSION = 3;
const ALARM_NAME = 'evm-light-node-registration';
const DEFAULT_ADDRESS_LIMIT = 20;
const DEFAULT_CHAIN_LIMIT = 10;
const DEFAULT_COMBINATION_LIMIT = 200;
const MAX_REQUESTS_PER_RUN = 5;
const REQUEST_TIMEOUT_MS = 15_000;
const PENDING_RECONCILIATION_MS = 30 * 60 * 1000;
const REGISTERED_RECONCILIATION_MS = 24 * 60 * 60 * 1000;
const PERMANENT_REJECTION_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
const RATE_LIMIT_FALLBACK_MS = 5 * 60 * 1000;
const CHAIN_RETRY_MS = 60 * 60 * 1000;
const ADDRESS_PATTERN = /^0x[a-f0-9]{40}$/;
const PERMANENT_REJECTION_CODES = new Set(['ADDRESS_NOT_ELIGIBLE']);

type RegistrationPair = {
  chainId: number;
  address: string;
};

type RegistrationEntryStatus =
  | 'QUEUED'
  | 'PENDING'
  | 'REGISTERED'
  | 'REJECTED';

type RegistrationEntry = RegistrationPair & {
  status: RegistrationEntryStatus;
  attempts: number;
  revision: number;
  nextAttemptAt: number;
  lastAttemptAt?: number;
  lastConfirmedAt?: number;
  rejectionCode?: string;
  rejectionReason?: string;
};

type RegistrationLimits = {
  addresses: number;
  chains: number;
  combinations: number;
};

type RegistrationState = {
  version: 3;
  entries: Record<string, RegistrationEntry>;
  limits: RegistrationLimits;
  nextRevision: number;
  retryAt: number;
  // Presence means this chain must be probed on its own until it succeeds.
  chainProbes: Record<number, number>;
};

type RegistrationErrorData = {
  code?: string;
  reason?: string;
  error?: string;
  retryAfterSeconds?: number;
  results?: EvmLightNodeRegistrationResult[];
  limits?: Partial<RegistrationLimits>;
};

type RegistrationBatch = {
  chainIds: number[];
  addresses: string[];
  revisions: Map<string, number>;
};

type IdentityContext = {
  mk: string;
  salt: string | undefined;
  epoch: number;
};

let identityEpoch = 0;
let activeProcessor: Promise<void> | undefined;
let activeRequest: AbortController | undefined;
let initialized = false;
let warnedAboutLocks = false;

const getPairKey = (chainId: number, address: string): string =>
  `${chainId}:${address}`;

const normalizePair = (
  pair: RegistrationPair,
): RegistrationPair | undefined => {
  const chainId = Number(pair.chainId);
  if (typeof pair.address !== 'string') return undefined;
  const address = pair.address.trim().toLowerCase();
  if (
    !Number.isSafeInteger(chainId) ||
    chainId <= 0 ||
    !ADDRESS_PATTERN.test(address)
  ) {
    return undefined;
  }
  return { chainId, address };
};

const getIdentitySalt = (): Promise<string | undefined> =>
  getValueFromLocalStorageRaw(LocalStorageKeyEnum.IDENTITY_STORAGE_SALT);

const getDefaultState = (): RegistrationState => ({
  version: STATE_VERSION,
  entries: {},
  limits: {
    addresses: DEFAULT_ADDRESS_LIMIT,
    chains: DEFAULT_CHAIN_LIMIT,
    combinations: DEFAULT_COMBINATION_LIMIT,
  },
  nextRevision: 1,
  retryAt: 0,
  chainProbes: {},
});

const normalizeLimit = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;

const normalizeStoredState = (
  value: unknown,
  salt: string | undefined,
): RegistrationState | undefined => {
  if (value === undefined) return getDefaultState();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const stored = value as Partial<Omit<RegistrationState, 'version'>> & {
    version?: number;
    identityScope?: string;
  };
  const state = getDefaultState();
  if (stored.version !== STATE_VERSION) {
    if (stored.version !== 2) return undefined;
    if (stored.identityScope !== (salt ?? 'unscoped')) return state;
  }
  state.nextRevision = normalizeLimit(stored.nextRevision, 1);
  state.retryAt = normalizeLimit(stored.retryAt, 0);
  for (const [chainId, nextProbeAt] of Object.entries(stored.chainProbes ?? {})) {
    if (Number.isSafeInteger(Number(chainId)) && Number(chainId) > 0) {
      state.chainProbes[Number(chainId)] = normalizeLimit(nextProbeAt, 0);
    }
  }
  state.limits = {
    addresses: normalizeLimit(
      stored.limits?.addresses,
      DEFAULT_ADDRESS_LIMIT,
    ),
    chains: normalizeLimit(stored.limits?.chains, DEFAULT_CHAIN_LIMIT),
    combinations: normalizeLimit(
      stored.limits?.combinations,
      DEFAULT_COMBINATION_LIMIT,
    ),
  };
  for (const candidate of Object.values(stored.entries ?? {})) {
    if (!candidate || typeof candidate !== 'object') {
      continue;
    }
    const storedEntry = candidate as RegistrationEntry & {
      newAddress?: boolean;
    };
    const pair = normalizePair(storedEntry);
    if (!pair) continue;
    const status: RegistrationEntryStatus = [
      'QUEUED',
      'PENDING',
      'REGISTERED',
      'REJECTED',
    ].includes(storedEntry.status)
      ? storedEntry.status
      : 'QUEUED';
    const key = getPairKey(pair.chainId, pair.address);
    state.entries[key] = {
      ...pair,
      status,
      attempts: Math.max(0, Number(storedEntry.attempts) || 0),
      revision: normalizeLimit(storedEntry.revision, state.nextRevision),
      nextAttemptAt: storedEntry.newAddress
        ? 0
        : normalizeLimit(storedEntry.nextAttemptAt, 0),
      lastAttemptAt: storedEntry.lastAttemptAt,
      lastConfirmedAt: storedEntry.lastConfirmedAt,
      rejectionCode: storedEntry.rejectionCode,
      rejectionReason: storedEntry.rejectionReason,
    };
    state.nextRevision = Math.max(
      state.nextRevision,
      state.entries[key].revision + 1,
    );
  }
  return state;
};

const isCurrentIdentity = async (identity: IdentityContext): Promise<boolean> =>
  (await VaultUtils.getValueFromVault(VaultKey.__MK)) === identity.mk &&
  (await getIdentitySalt()) === identity.salt &&
  identityEpoch === identity.epoch;

const isEncryptedEnvelope = (value: unknown): value is { ciphertext: unknown } =>
  value !== null && typeof value === 'object' && 'ciphertext' in value;

const parsePlaintextSnapshot = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !isEncryptedEnvelope(parsed) &&
      'entries' in parsed
    ) {
      return parsed;
    }
  } catch {
    // Unrecognized strings may be ciphertext from another version.
  }
  return value;
};

const withState = async <T>(
  action: (
    state: RegistrationState,
    identity: IdentityContext,
    needsMigration: boolean,
  ) => Promise<T>,
): Promise<T | undefined> => {
  // Share the lock with identity migration and password rotation. Chain and
  // account reads happen before this lock is taken, and it is released
  // before any HTTP request.
  if (!globalThis.navigator?.locks) {
    if (!warnedAboutLocks) {
      warnedAboutLocks = true;
      Logger.warn('EVM light-node registration paused because Web Locks are unavailable');
    }
    return undefined;
  }
  return EncryptedLocalStorageUtils.withIdentityStorageLock(async () => {
    const epoch = identityEpoch;
    const mk: unknown = await VaultUtils.getValueFromVault(VaultKey.__MK);
    if (typeof mk !== 'string' || !mk) return undefined;
    const salt = await getIdentitySalt();
    const raw: unknown = await getValueFromLocalStorageRaw(STORAGE_KEY);
    const payload = isEncryptedEnvelope(raw) ? JSON.stringify(raw) : raw;
    const decrypted = await EncryptedLocalStorageUtils.decryptStoredValue(payload, mk);
    if (raw !== undefined && decrypted === undefined) return undefined;
    const stored = parsePlaintextSnapshot(decrypted);
    const isPlaintext = raw !== undefined &&
      (typeof payload !== 'string' || stored !== decrypted);
    // Old plaintext snapshots are rebuilt from the wallet if their format is
    // unknown. Ciphertext that we cannot read must remain untouched.
    const state =
      normalizeStoredState(stored, salt) ??
      (isPlaintext ? getDefaultState() : undefined);
    const identity = { mk, salt, epoch };
    if (!state || !(await isCurrentIdentity(identity))) return undefined;
    const needsMigration =
      raw !== undefined &&
      (isPlaintext ||
        (stored as { version?: number }).version !== STATE_VERSION);
    return action(state, identity, needsMigration);
  });
};

const saveState = async (
  state: RegistrationState,
  identity: IdentityContext,
): Promise<boolean> => {
  if (!(await isCurrentIdentity(identity))) return false;
  await EncryptedLocalStorageUtils.saveEncryptedJsonWithinLock(
    STORAGE_KEY,
    state,
    identity.mk,
  );
  return true;
};

const getJitter = (maximumMs: number): number =>
  Math.floor(Math.random() * Math.max(1, maximumMs));

const getRetryDelay = (attempts: number): number =>
  Math.min(MAX_RETRY_DELAY_MS, 30_000 * 2 ** Math.min(attempts, 9)) +
  getJitter(30_000);

const getEntryDueAt = (state: RegistrationState, entry: RegistrationEntry) =>
  Math.max(entry.nextAttemptAt, state.chainProbes[entry.chainId] ?? 0);

const scheduleProcessor = async (state?: RegistrationState): Promise<void> => {
  if (!chrome.alarms?.create) return;
  const nextEntryAt = state
    ? Object.values(state.entries).reduce(
        (next, entry) => Math.min(next, getEntryDueAt(state, entry)),
        Number.POSITIVE_INFINITY,
      )
    : Number.POSITIVE_INFINITY;
  if (!Number.isFinite(nextEntryAt)) {
    await chrome.alarms.clear(ALARM_NAME);
    return;
  }
  await chrome.alarms.create(ALARM_NAME, {
    when: Math.max(Date.now() + 1_000, nextEntryAt, state?.retryAt ?? 0),
  });
};

const readRegistrationInventory = async (mk: string) => {
  const [chains, localAddresses] = await Promise.all([
    ChainUtils.getConfiguredPublicEvmChains(),
    EvmWalletUtils.getAllLocalAddresses(mk),
  ]);
  const chainIds = new Set(
    chains
      .filter((chain) => /^(?:0x[0-9a-f]+|\d+)$/i.test(chain.chainId))
      .map((chain) => Number(chain.chainId))
      .filter((chainId) => Number.isSafeInteger(chainId) && chainId > 0),
  );
  const addresses = new Set(
    localAddresses.map((address) => address.trim().toLowerCase()),
  );
  const forcedAddress = process.env.FORCED_EVM_WALLET_ADDRESS;
  if (forcedAddress && addresses.size) addresses.add(forcedAddress.toLowerCase());
  return { chainIds, addresses };
};

const reconcile = async (): Promise<boolean> => {
  const mk: unknown = await VaultUtils.getValueFromVault(VaultKey.__MK);
  if (typeof mk !== 'string' || !mk) return false;
  // These reads decrypt accounts and load chain setup. Holding the identity
  // lock across them made unlock migration wait, so the approval stayed on
  // the unlock screen.
  const inventory = await readRegistrationInventory(mk);
  const success = await withState(async (state, identity, needsMigration) => {
    if (identity.mk !== mk) return false;
    const { chainIds, addresses } = inventory;

    let changed = needsMigration;
    for (const [key, entry] of Object.entries(state.entries)) {
      if (!chainIds.has(entry.chainId) || !addresses.has(entry.address)) {
        delete state.entries[key];
        changed = true;
      }
    }
    for (const chainId of Object.keys(state.chainProbes).map(Number)) {
      if (!chainIds.has(chainId)) {
        delete state.chainProbes[chainId];
        changed = true;
      }
    }
    const now = Date.now();
    // Legacy address lists are unverified. Every missing desired pair gets
    // queued from the current inventory, whether or not it was in that list.
    for (const chainId of chainIds) {
      for (const address of addresses) {
        if (!ADDRESS_PATTERN.test(address)) continue;
        const key = getPairKey(chainId, address);
        if (state.entries[key]) continue;
        state.entries[key] = {
          chainId,
          address,
          status: 'QUEUED',
          attempts: 0,
          revision: state.nextRevision++,
          nextAttemptAt: now,
        };
        changed = true;
      }
    }
    if (changed && !(await saveState(state, identity))) return false;
    await scheduleProcessor(state);
    return true;
  });
  return success === true;
};

const createBatch = (
  state: RegistrationState,
  now: number,
): RegistrationBatch | undefined => {
  if (state.retryAt > now) return undefined;
  const dueEntries = Object.values(state.entries)
    .filter((entry) => getEntryDueAt(state, entry) <= now)
    .sort((left, right) => left.nextAttemptAt - right.nextAttemptAt);
  const first = dueEntries[0];
  if (!first) return undefined;

  const compatible =
    first.chainId in state.chainProbes
      ? dueEntries.filter((entry) => entry.chainId === first.chainId)
      : dueEntries.filter((entry) => !(entry.chainId in state.chainProbes));
  const chainLimit = Math.min(state.limits.chains, state.limits.combinations);
  const chainIds = Array.from(
    new Set(
      compatible
        .filter((entry) => entry.address === first.address)
        .map((entry) => entry.chainId),
    ),
  ).slice(0, chainLimit);
  const addressLimit = Math.min(
    state.limits.addresses,
    Math.floor(state.limits.combinations / chainIds.length),
  );
  const addresses = Array.from(
    new Set(compatible.map((entry) => entry.address)),
  )
    .filter((address) =>
      chainIds.every((chainId) => {
        const entry = state.entries[getPairKey(chainId, address)];
        return entry !== undefined && getEntryDueAt(state, entry) <= now;
      }),
    )
    .slice(0, addressLimit);
  const revisions = new Map(
    addresses.flatMap((address) =>
      chainIds.map((chainId) => {
        const key = getPairKey(chainId, address);
        return [key, state.entries[key].revision] as const;
      }),
    ),
  );
  return { chainIds, addresses, revisions };
};

const getResultStatus = (
  result: EvmLightNodeRegistrationResult,
): EvmLightNodeRegistrationResult['registrationStatus'] | undefined => {
  if (
    ['REGISTERED', 'PENDING', 'REJECTED', 'NOT_ACCEPTED'].includes(
      result.registrationStatus ?? '',
    )
  ) {
    return result.registrationStatus;
  }
  return result.registrationStatus === undefined && result.registered === true
    ? 'REGISTERED'
    : undefined;
};

const getResultKey = (
  result: EvmLightNodeRegistrationResult,
): string | undefined => {
  if (!result || typeof result !== 'object') return undefined;
  const pair = normalizePair({
    chainId: result.chainId,
    address: result.address,
  });
  return pair ? getPairKey(pair.chainId, pair.address) : undefined;
};

const retrySecondsToMs = (seconds: unknown): number =>
  typeof seconds === 'number' &&
  Number.isFinite(seconds) &&
  seconds > 0 &&
  seconds <= Number.MAX_SAFE_INTEGER / 1000
    ? Math.ceil(seconds * 1000)
    : 0;

const applyRetry = (
  entry: RegistrationEntry,
  now: number,
  retryAfterSeconds?: number,
): void => {
  entry.status = entry.status === 'PENDING' ? 'PENDING' : 'QUEUED';
  entry.attempts += 1;
  entry.lastAttemptAt = now;
  entry.nextAttemptAt =
    now +
    (retrySecondsToMs(retryAfterSeconds) || getRetryDelay(entry.attempts));
};

const applyResult = (
  entry: RegistrationEntry,
  result: EvmLightNodeRegistrationResult,
  now: number,
): void => {
  entry.lastAttemptAt = now;
  const status = getResultStatus(result);
  switch (status) {
    case 'REGISTERED':
      entry.status = 'REGISTERED';
      entry.attempts = 0;
      entry.lastConfirmedAt = now;
      entry.nextAttemptAt =
        now + REGISTERED_RECONCILIATION_MS + getJitter(60 * 60 * 1000);
      delete entry.rejectionCode;
      delete entry.rejectionReason;
      break;
    case 'PENDING':
      entry.status = 'PENDING';
      entry.attempts = 0;
      entry.nextAttemptAt =
        now +
        Math.max(
          PENDING_RECONCILIATION_MS,
          retrySecondsToMs(result.retryAfterSeconds),
        ) +
        getJitter(5 * 60 * 1000);
      break;
    case 'REJECTED':
      entry.rejectionCode = result.code;
      entry.rejectionReason = result.reason;
      if (result.code === 'REGISTRATION_RETRY_EXHAUSTED') {
        applyRetry(entry, now, result.retryAfterSeconds);
      } else {
        entry.status = 'REJECTED';
        entry.nextAttemptAt =
          now +
          (PERMANENT_REJECTION_CODES.has(result.code ?? '')
            ? PERMANENT_REJECTION_COOLDOWN_MS
            : getRetryDelay(entry.attempts + 1));
      }
      break;
    case 'NOT_ACCEPTED':
      applyRetry(entry, now, result.retryAfterSeconds);
      break;
    default:
      applyRetry(entry, now, result.retryAfterSeconds);
  }
};

const applyResults = (
  state: RegistrationState,
  batch: RegistrationBatch,
  results: EvmLightNodeRegistrationResult[],
  retryAfterSeconds?: number,
): void => {
  const validResults = new Map<string, EvmLightNodeRegistrationResult>();
  for (const result of results) {
    const key = getResultKey(result);
    if (key && batch.revisions.has(key)) validResults.set(key, result);
  }
  const now = Date.now();
  for (const [key, revision] of batch.revisions) {
    const entry = state.entries[key];
    if (entry?.revision !== revision) continue;
    const result = validResults.get(key);
    if (result) applyResult(entry, result, now);
    else applyRetry(entry, now, retryAfterSeconds);
  }
};

const getRetryAfterHeaderMs = (header?: string | null): number => {
  if (!header) return 0;
  if (/^\d+$/.test(header.trim())) return retrySecondsToMs(Number(header));
  return Math.max(0, Date.parse(header) - Date.now()) || 0;
};

const applyBatchError = (
  state: RegistrationState,
  batch: RegistrationBatch,
  error: unknown,
): void => {
  const apiError = error instanceof EvmLightNodeApiError ? error : undefined;
  const data =
    apiError?.data && typeof apiError.data === 'object'
      ? (apiError.data as RegistrationErrorData)
      : {};
  const results = Array.isArray(data.results) ? data.results : [];
  if (apiError?.status === 429) {
    const retryMs =
      Math.max(
        retrySecondsToMs(data.retryAfterSeconds),
        getRetryAfterHeaderMs(apiError.retryAfter),
      ) || RATE_LIMIT_FALLBACK_MS;
    state.retryAt = Math.max(state.retryAt, Date.now() + retryMs);
    applyResults(state, batch, results, retryMs / 1000);
    return;
  }

  if (apiError?.status === 400) {
    // The backend can reject the whole request for one unknown chain.
    // Probe these chains separately and defer a failing singleton.
    const nextProbeAt =
      batch.chainIds.length === 1
        ? Date.now() + CHAIN_RETRY_MS + getJitter(5 * 60 * 1000)
        : 0;
    for (const chainId of batch.chainIds) {
      state.chainProbes[chainId] = nextProbeAt;
    }
    return;
  }

  if (apiError?.status === 413) {
    const smallerLimits = {
      addresses: Math.min(
        state.limits.addresses,
        normalizeLimit(data.limits?.addresses, state.limits.addresses),
      ),
      chains: Math.min(
        state.limits.chains,
        normalizeLimit(data.limits?.chains, state.limits.chains),
      ),
      combinations: Math.min(
        state.limits.combinations,
        normalizeLimit(data.limits?.combinations, state.limits.combinations),
      ),
    };
    const addressCount = batch.addresses.length;
    const chainCount = batch.chainIds.length;
    const pairCount = addressCount * chainCount;
    if (
      addressCount <= smallerLimits.addresses &&
      chainCount <= smallerLimits.chains &&
      pairCount <= smallerLimits.combinations
    ) {
      if (pairCount === 1) {
        applyResults(state, batch, []);
        return;
      }
      smallerLimits.addresses = Math.max(1, Math.floor(addressCount / 2));
      smallerLimits.chains = Math.max(1, Math.floor(chainCount / 2));
    }
    state.limits = smallerLimits;
    return;
  }

  if (apiError?.status === 422 && !results.length && batch.revisions.size === 1) {
    applyResults(state, batch, [
      {
        chainId: batch.chainIds[0],
        address: batch.addresses[0],
        registered: false,
        created: false,
        alreadyExisted: false,
        catchupTriggered: false,
        catchupStatus: null,
        registrationStatus: 'REJECTED' as const,
        code: data.code,
        reason: data.reason ?? data.error,
        retryAfterSeconds: data.retryAfterSeconds,
      },
    ]);
    return;
  }

  applyResults(state, batch, results, data.retryAfterSeconds);
};

const submitBatch = async (
  batch: RegistrationBatch,
  submittedIdentity: IdentityContext,
): Promise<boolean> => {
  if (!(await isCurrentIdentity(submittedIdentity))) return false;
  const controller = new AbortController();
  activeRequest = controller;
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let applyResponse: (state: RegistrationState) => void;
  try {
    const response = await EvmLightNodeApi.post(
      'register',
      {
        chainIds: batch.chainIds,
        addresses: batch.addresses,
        // Client-side acceptance is asynchronous, so earlier activity needs catchup.
        new: false,
      },
      controller.signal,
    );
    const results = Array.isArray(response)
      ? response
      : Array.isArray(response?.results)
      ? response.results
      : [];
    applyResponse = (state) => {
      if (
        batch.chainIds.length === 1 &&
        results.some((result: EvmLightNodeRegistrationResult) => {
          const key = getResultKey(result);
          return (
            key !== undefined &&
            batch.revisions.has(key) &&
            getResultStatus(result) !== undefined
          );
        })
      ) {
        delete state.chainProbes[batch.chainIds[0]];
      }
      applyResults(state, batch, results);
    };
  } catch (error) {
    applyResponse = (state) => applyBatchError(state, batch, error);
  } finally {
    clearTimeout(timeout);
    activeRequest = undefined;
  }
  const applied = await withState(async (state, identity) => {
    if (
      identity.epoch !== submittedIdentity.epoch ||
      identity.salt !== submittedIdentity.salt ||
      identity.mk !== submittedIdentity.mk
    ) {
      return false;
    }
    applyResponse(state);
    return saveState(state, identity);
  });
  return applied === true;
};

const processQueueInternal = async (): Promise<void> => {
  try {
    for (let requestIndex = 0; requestIndex < MAX_REQUESTS_PER_RUN; requestIndex++) {
      const work = await withState(async (state, identity, needsMigration) => {
        const batch = needsMigration ? undefined : createBatch(state, Date.now());
        return batch && { batch, identity };
      });
      if (!work) return;
      if (!(await submitBatch(work.batch, work.identity))) return;
    }
  } finally {
    await withState(async (state) => scheduleProcessor(state));
  }
};

const processQueue = (): Promise<void> => {
  if (!activeProcessor) {
    activeProcessor = processQueueInternal()
      .catch((error) => {
        Logger.error(
          'EVM light-node registration queue processing failed',
          error,
        );
      })
      .finally(() => {
        activeProcessor = undefined;
      });
  }
  return activeProcessor;
};

const reconcileOnWalletChange = (): void => {
  identityEpoch++;
  activeRequest?.abort();
  void reconcile().catch(() =>
    Logger.warn('Unable to reconcile EVM light-node registration'),
  );
};

const initialize = (): void => {
  if (initialized) return;
  initialized = true;
  VaultUtils.addWalletLockStateListener(reconcileOnWalletChange);
  chrome.alarms?.onAlarm?.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) void processQueue();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LocalStorageKeyEnum.IDENTITY_STORAGE_SALT]) {
      identityEpoch++;
      activeRequest?.abort();
    }
    const setupChains = changes[LocalStorageKeyEnum.SETUP_CHAINS];
    const configuredIds: unknown[] = Array.isArray(setupChains?.newValue)
      ? setupChains.newValue
      : [];
    if (
      changes[LocalStorageKeyEnum.DEFAULT_CHAINS] ||
      (Array.isArray(setupChains?.oldValue) &&
        setupChains.oldValue.some((chainId: unknown) => !configuredIds.includes(chainId)))
    ) {
      void reconcile().catch(() =>
        Logger.warn('Unable to reconcile EVM light-node registration'),
      );
    }
  });
  reconcileOnWalletChange();
};

export const EvmLightNodeRegistrationModule = {
  reconcile,
  processQueue,
  initialize,
  reconcileOnWalletChange,
};
