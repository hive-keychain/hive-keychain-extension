import {
  ProviderRpcErrorList,
  RequestArguments,
} from '@interfaces/evm-provider.interface';
import {
  isLegacyWalletId,
  KEYCHAIN_LEGACY_WALLET_ID,
  LEGACY_WALLET_PICKER_TIMEOUT,
  LEGACY_WALLET_POLICY,
  LEGACY_WALLET_REQUEST,
  LEGACY_WALLET_RESPONSE,
  LegacyWalletCandidate,
  LegacyWalletPolicy,
} from '@interfaces/legacy-wallet.interface';
import EventEmitter from 'events';
import {
  createLegacyRpcMethods,
  EvmProvider,
} from 'src/content-scripts/evm/injected/provider/evm-provider';

type Listener = (...args: unknown[]) => void;
export type LegacyProviderMode = 'preferred' | 'yielding';
export interface LegacyEthereumProvider {
  request: (args: RequestArguments) => Promise<unknown>;
  on?: (event: string, listener: Listener) => unknown;
  isConnected?: () => boolean;
  selectedAddress?: string | null;
  chainId?: string;
  networkVersion?: string | null;
  providers?: LegacyEthereumProvider[];
}

export type InjectedWindow = Window & {
  ethereum?: LegacyEthereumProvider;
  hiveKeychain?: { ethereum: EvmProvider };
  hiveKeychainEthereum?: EvmProvider;
};

type WalletChoice = {
  candidate: LegacyWalletCandidate;
  provider: LegacyEthereumProvider;
};
type Picker = (candidates: LegacyWalletCandidate[]) => Promise<number | null>;
type ProviderCompatibilityController = {
  readonly provider: EvmProvider;
  configure: (mode: LegacyProviderMode) => void;
};

export const PROVIDER_COMPATIBILITY_SYMBOL = Symbol.for(
  'com.hive-keychain.provider-compatibility',
);
const FORWARDED_EVENTS = [
  'connect',
  'disconnect',
  'accountsChanged',
  'chainChanged',
  'message',
  'networkChanged',
  'data',
  'close',
];

const isProvider = (value: unknown): value is LegacyEthereumProvider =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as LegacyEthereumProvider).request === 'function';

const isAccountConnection = ({ method, params }: RequestArguments) => {
  if (method === 'eth_requestAccounts') return true;
  if (
    method !== 'wallet_requestPermissions' ||
    !Array.isArray(params) ||
    params.length !== 1
  )
    return false;
  const permissions: unknown = params[0];
  return (
    !!permissions &&
    typeof permissions === 'object' &&
    Object.keys(permissions).length === 1 &&
    Object.prototype.hasOwnProperty.call(permissions, 'eth_accounts')
  );
};

const requestBridge = <T>(
  page: InjectedWindow,
  kind: 'policy' | 'pick',
  timeout: number,
  candidates?: LegacyWalletCandidate[],
) =>
  new Promise<T>((resolve, reject) => {
    const id = `${kind}:${Math.random()}`;
    const finish = () => {
      clearTimeout(timer);
      page.removeEventListener('message', onMessage);
    };
    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== page ||
        event.origin !== page.location.origin ||
        event.data?.type !== LEGACY_WALLET_RESPONSE ||
        event.data.id !== id
      )
        return;
      finish();
      if (event.data.error) reject(ProviderRpcErrorList.disconnected);
      else resolve(event.data.value as T);
    };
    const timer = setTimeout(() => {
      finish();
      reject(ProviderRpcErrorList.disconnected);
    }, timeout);
    page.addEventListener('message', onMessage);
    page.document.dispatchEvent(
      new CustomEvent(LEGACY_WALLET_REQUEST, {
        detail: JSON.stringify({ id, kind, candidates }),
      }),
    );
  });

export const createLegacyWalletProvider = (
  keychain: LegacyEthereumProvider,
  getChoices: () => WalletChoice[],
  getLegacyDefault: () => LegacyEthereumProvider,
  getPolicy: () => Promise<LegacyWalletPolicy>,
  pick: Picker,
) => {
  const events = new EventEmitter();
  let selected: LegacyEthereumProvider | undefined;
  const getSelected = () => selected;
  let pendingSelection: Promise<LegacyEthereumProvider> | undefined;
  let pendingAccountRequest: Promise<unknown> | undefined;

  const chooseImmediateProvider = (
    policy: LegacyWalletPolicy,
    choices: WalletChoice[],
  ) => {
    if (policy.walletId) {
      const matches = choices.filter(
        ({ candidate }) => candidate.walletId === policy.walletId,
      );
      return matches.length === 1 ? matches[0].provider : undefined;
    }
    if (policy.mode === 'prefer-keychain') return keychain;
    if (policy.mode === 'browser-default') return getLegacyDefault();
    if (choices.length === 1) return choices[0].provider;
  };

  const resolveSelection = async (
    policy: LegacyWalletPolicy,
    choices: WalletChoice[],
  ) => {
    let provider = chooseImmediateProvider(policy, choices);
    if (!provider) {
      const id = await pick(choices.map(({ candidate }) => candidate));
      provider = choices.find(({ candidate }) => candidate.id === id)?.provider;
    }
    if (!provider) throw ProviderRpcErrorList.userReject;
    selected = provider;
    for (const event of FORWARDED_EVENTS) {
      provider.on?.(event, (...args) => events.emit(event, ...args));
    }
    return provider;
  };

  const routeRequest = async (args: RequestArguments): Promise<unknown> => {
    const previousSelection = getSelected();
    if (previousSelection) return previousSelection.request(args);
    const policy = await getPolicy();
    const concurrentSelection = getSelected();
    if (concurrentSelection) return concurrentSelection.request(args);
    const choices = getChoices();
    if (isAccountConnection(args)) {
      pendingSelection ??= resolveSelection(policy, choices).finally(() => {
        pendingSelection = undefined;
      });
      return (await pendingSelection).request(args);
    }
    const immediate = chooseImmediateProvider(policy, choices);
    if (args.method === 'eth_accounts') return immediate?.request(args) ?? [];
    if (args.method === 'eth_chainId' || args.method === 'net_version')
      return (immediate ?? getLegacyDefault()).request(args);
    if (immediate && !pendingSelection) {
      // Reconnecting dApps can already have wallet permissions from an earlier visit.
      return (await resolveSelection(policy, choices)).request(args);
    }
    throw ProviderRpcErrorList.unauthorized;
  };

  const request = (args: RequestArguments): Promise<unknown> => {
    if (
      args.method !== 'eth_requestAccounts' ||
      (args.params && (!Array.isArray(args.params) || args.params.length))
    ) {
      return routeRequest(args);
    }
    pendingAccountRequest ??= routeRequest(args).finally(() => {
      pendingAccountRequest = undefined;
    });
    return pendingAccountRequest;
  };

  const facade = Object.assign(events, createLegacyRpcMethods(request), {
    request,
    // The compatibility flag belongs on the legacy global, not the announced wallet.
    isMetaMask: true,
    isConnected: () => (selected ?? getLegacyDefault()).isConnected?.() ?? true,
  });
  return Object.defineProperties(facade, {
    selectedAddress: { get: () => selected?.selectedAddress ?? null },
    chainId: { get: () => (selected ?? getLegacyDefault()).chainId },
    networkVersion: { get: () => (selected ?? getLegacyDefault()).networkVersion ?? null },
    providers: { get: () => getChoices().map(({ provider }) => provider) },
  }) as typeof facade & LegacyEthereumProvider;
};

const createController = (
  page: InjectedWindow,
  keychain: EvmProvider,
): ProviderCompatibilityController => {
  const choices = new Map<LegacyEthereumProvider, LegacyWalletCandidate>();
  choices.set(keychain, {
    id: 0,
    name: 'Hive Keychain',
    walletId: KEYCHAIN_LEGACY_WALLET_ID,
  });
  let incumbent: LegacyEthereumProvider | undefined;
  let policy: LegacyWalletPolicy | undefined;
  let pendingPolicy: Promise<LegacyWalletPolicy> | undefined;
  let started = false;
  let wrapperInstalled = false;
  let discoveryRequested = false;
  const isTopFrame = page.top === page;

  const trackProvider = (value: unknown) => {
    if (value === wrapper || !isProvider(value)) return;
    if (!choices.has(value) && choices.size < 33)
      choices.set(value, { id: choices.size });
  };

  const captureIncumbent = (value: unknown) => {
    if (value === keychain || value === wrapper || !isProvider(value)) return;
    incumbent = value;
    trackProvider(value);
    if (Array.isArray(value.providers))
      value.providers.slice(0, 32).forEach(trackProvider);
  };

  const getChoices = () =>
    Array.from(choices, ([provider, candidate]) => ({ provider, candidate }));
  const getPolicy = () => {
    if (!discoveryRequested) {
      discoveryRequested = true;
      page.dispatchEvent(new Event('eip6963:requestProvider'));
    }
    if (policy) return Promise.resolve(policy);
    pendingPolicy ??= requestBridge<LegacyWalletPolicy>(page, 'policy', 5000)
      .then((value) => (policy ??= value))
      .catch((): LegacyWalletPolicy => ({ mode: 'browser-default' }))
      .finally(() => {
        pendingPolicy = undefined;
      });
    return pendingPolicy;
  };
  const pick: Picker = (candidates) =>
    requestBridge(
      page,
      'pick',
      LEGACY_WALLET_PICKER_TIMEOUT + 5000,
      candidates,
    );
  const wrapper = createLegacyWalletProvider(
    keychain,
    getChoices,
    () => incumbent ?? keychain,
    getPolicy,
    pick,
  );
  const readGlobal = () => {
    try {
      return page.ethereum;
    } catch {
      return undefined;
    }
  };
  const readWrapper = () =>
    policy?.mode === 'browser-default' && !policy.walletId
      ? (incumbent ?? wrapper)
      : wrapper;
  const applyLegacyProvider = (prefer: boolean) => {
    const descriptor = Object.getOwnPropertyDescriptor(page, 'ethereum');
    if (wrapperInstalled) return;
    const current = readGlobal();
    captureIncumbent(current);
    if (descriptor?.configurable === false || (current && !prefer)) return;
    try {
      Object.defineProperty(page, 'ethereum', {
        configurable: true,
        enumerable: descriptor?.enumerable ?? true,
        get: readWrapper,
        set: captureIncumbent,
      });
      wrapperInstalled = true;
    } catch {
      // Discovery remains available when the browser or another wallet owns the legacy global.
    }
  };

  if (isTopFrame) {
    page.addEventListener('eip6963:announceProvider', (event) => {
      const detail = (event as CustomEvent).detail;
      try {
        trackProvider(detail?.provider);
        const candidate = choices.get(detail?.provider);
        if (!candidate || candidate.id === 0) return;
        const { name, rdns } = detail.info ?? {};
        if (typeof name === 'string' && name.trim())
          candidate.name = name.trim().slice(0, 80);
        if (isLegacyWalletId(rdns) && rdns !== KEYCHAIN_LEGACY_WALLET_ID)
          candidate.walletId = rdns;
      } catch {
        // An invalid announcement must not interrupt provider discovery.
      }
    });
    page.addEventListener('message', (event) => {
      if (
        event.source !== page ||
        event.origin !== page.location.origin ||
        event.data?.type !== LEGACY_WALLET_POLICY ||
        policy
      )
        return;
      const value = event.data.value as LegacyWalletPolicy;
      if (
        value?.mode !== 'ask' &&
        value?.mode !== 'prefer-keychain' &&
        value?.mode !== 'browser-default'
      )
        return;
      policy = value;
      applyLegacyProvider(value.mode !== 'browser-default' || !!value.walletId);
    });
    applyLegacyProvider(false);
  } else if (
    !readGlobal() &&
    !Object.getOwnPropertyDescriptor(page, 'ethereum')
  ) {
    // Keep the legacy fallback for frames without routing through the top-frame picker.
    const fallback = createLegacyWalletProvider(
      keychain,
      getChoices,
      () => keychain,
      async () => ({ mode: 'prefer-keychain' }),
      pick,
    );
    Object.defineProperty(page, 'ethereum', {
      configurable: true,
      writable: true,
      enumerable: true,
      value: fallback,
    });
  }

  return {
    provider: keychain,
    configure: (mode) => {
      if (started || !isTopFrame) return;
      started = true;
      applyLegacyProvider(
        policy
          ? policy.mode !== 'browser-default' || !!policy.walletId
          : mode === 'preferred',
      );
    },
  };
};

type ProviderWindow = InjectedWindow & {
  [PROVIDER_COMPATIBILITY_SYMBOL]?: ProviderCompatibilityController;
};
export const getProviderCompatibilityController = (page: InjectedWindow) =>
  (page as ProviderWindow)[PROVIDER_COMPATIBILITY_SYMBOL];

export const ensureProviderCompatibility = (
  page: InjectedWindow,
  provider: EvmProvider,
) => {
  const existing = getProviderCompatibilityController(page);
  if (existing) return existing;
  page.hiveKeychain = { ...page.hiveKeychain, ethereum: provider };
  page.hiveKeychainEthereum = provider;
  const controller = createController(page, provider);
  Object.defineProperty(page, PROVIDER_COMPATIBILITY_SYMBOL, {
    value: controller,
  });
  return controller;
};
