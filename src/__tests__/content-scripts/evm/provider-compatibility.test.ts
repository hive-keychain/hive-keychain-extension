import { describe, expect, it, jest } from '@jest/globals';
import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import {
  LEGACY_WALLET_POLICY,
  LEGACY_WALLET_REQUEST,
  LEGACY_WALLET_RESPONSE,
  LegacyWalletCandidate,
  LegacyWalletPolicy,
} from '@interfaces/legacy-wallet.interface';
import EventEmitter from 'events';
import type { EvmProvider } from 'src/content-scripts/evm/injected/provider/evm-provider';
import {
  createLegacyWalletProvider,
  ensureProviderCompatibility,
  InjectedWindow,
  LegacyEthereumProvider,
} from 'src/content-scripts/evm/injected/provider/provider-compatibility';

const accountRequest = { method: EvmRequestMethod.REQUEST_ACCOUNTS };
const makeProvider = (address: string) =>
  Object.assign(new EventEmitter(), {
    request: jest.fn(async () => [address]),
    selectedAddress: address,
    chainId: '0x1',
  });

const createPage = () => {
  const page = new EventTarget() as InjectedWindow;
  Object.defineProperties(page, {
    top: { value: page },
    location: { value: { origin: 'https://example.test' } },
    document: { value: new EventTarget() },
  });
  return page;
};

const applyPolicy = (page: InjectedWindow, policy: LegacyWalletPolicy) =>
  page.dispatchEvent(
    Object.assign(new Event('message'), {
      source: page,
      origin: page.location.origin,
      data: { type: LEGACY_WALLET_POLICY, value: policy },
    }),
  );

const setupPicker = (
  policy: LegacyWalletPolicy = { mode: 'ask' },
  includeExternal = true,
) => {
  const keychain = makeProvider('keychain');
  const external = makeProvider('external');
  const choices = [
    {
      provider: keychain,
      candidate: { id: 0, name: 'Hive Keychain', walletId: 'keychain' },
    },
  ];
  if (includeExternal)
    choices.push({
      provider: external,
      candidate: { id: 1, name: 'External', walletId: 'io.example' },
    });
  const pick = jest.fn<() => Promise<number | null>>().mockResolvedValue(1);
  const wrapper = createLegacyWalletProvider(
    keychain,
    () => choices,
    () => external,
    async () => policy,
    pick,
  );
  return { wrapper, keychain, external, pick, choices };
};

describe('legacy EVM compatibility', () => {
  it.each([true, false])(
    'shows only usable choices when a named external wallet is present: %p',
    async (hasNamedWallet) => {
      const keychain = makeProvider('keychain');
      const browserDefault = makeProvider('browser-default');
      const unnamed = makeProvider('unnamed');
      const external = makeProvider('external');
      const choices: {
        provider: typeof keychain;
        candidate: LegacyWalletCandidate;
      }[] = [
        { provider: keychain, candidate: { id: 0, name: 'Hive Keychain' } },
        { provider: browserDefault, candidate: { id: 1 } },
        { provider: unnamed, candidate: { id: 2 } },
      ];
      if (hasNamedWallet)
        choices.push({
          provider: external,
          candidate: { id: 3, name: 'External' },
        });
      const pick = jest
        .fn<() => Promise<number | null>>()
        .mockResolvedValue(hasNamedWallet ? 3 : 1);
      const wrapper = createLegacyWalletProvider(
        keychain,
        () => choices,
        () => browserDefault,
        async () => ({ mode: 'ask' }),
        pick,
      );

      await expect(wrapper.request(accountRequest)).resolves.toEqual([
        hasNamedWallet ? 'external' : 'browser-default',
      ]);
      expect(pick).toHaveBeenCalledWith([
        { id: 0, name: 'Hive Keychain' },
        hasNamedWallet
          ? { id: 3, name: 'External' }
          : { id: 1, isBrowserDefault: true },
      ]);
      expect(unnamed.request).not.toHaveBeenCalled();
    },
  );

  it('includes the announced logo on the matching wallet in the picker request', async () => {
    const page = createPage();
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    const external = makeProvider('external');
    const icon = 'data:image/svg+xml,%3Csvg/%3E';
    const capture = jest.fn();
    ensureProviderCompatibility(page, keychain);
    applyPolicy(page, { mode: 'ask' });
    page.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: {
          provider: external,
          info: { name: 'External', rdns: 'io.example', icon },
        },
      }),
    );
    page.document.addEventListener(LEGACY_WALLET_REQUEST, (event) => {
      const { id, candidates } = JSON.parse((event as CustomEvent).detail);
      capture(candidates);
      page.dispatchEvent(
        Object.assign(new Event('message'), {
          source: page,
          origin: page.location.origin,
          data: { type: LEGACY_WALLET_RESPONSE, id, value: 1 },
        }),
      );
    });
    await expect(page.ethereum?.request(accountRequest)).resolves.toEqual([
      'external',
    ]);
    expect(capture).toHaveBeenCalledWith([
      expect.objectContaining({ id: 0 }),
      expect.objectContaining({ id: 1, name: 'External', icon }),
    ]);
  });

  it('refreshes wallet discovery on connect after a dApp initializes through Keychain', async () => {
    const page = createPage();
    const keychain = makeProvider('keychain');
    const rabby = makeProvider('rabby');
    const metamask = makeProvider('metamask');
    const capture = jest.fn();
    ensureProviderCompatibility(page, keychain as unknown as EvmProvider);
    applyPolicy(page, { mode: 'ask' });

    await expect(
      page.ethereum?.request({ method: EvmRequestMethod.GET_BLOCK_NUMBER }),
    ).resolves.toEqual(['keychain']);

    page.addEventListener('eip6963:requestProvider', () => {
      for (const [provider, name, rdns] of [
        [rabby, 'Rabby', 'io.rabby'],
        [metamask, 'MetaMask', 'io.metamask'],
      ]) {
        page.dispatchEvent(
          new CustomEvent('eip6963:announceProvider', {
            detail: { provider, info: { name, rdns } },
          }),
        );
      }
    });
    page.document.addEventListener(LEGACY_WALLET_REQUEST, (event) => {
      const { id, candidates } = JSON.parse((event as CustomEvent).detail);
      capture(candidates);
      page.dispatchEvent(
        Object.assign(new Event('message'), {
          source: page,
          origin: page.location.origin,
          data: { type: LEGACY_WALLET_RESPONSE, id, value: 2 },
        }),
      );
    });

    await expect(page.ethereum?.request(accountRequest)).resolves.toEqual([
      'metamask',
    ]);
    expect(capture).toHaveBeenCalledWith([
      expect.objectContaining({ id: 0, name: 'Hive Keychain' }),
      expect.objectContaining({ id: 1, name: 'Rabby' }),
      expect.objectContaining({ id: 2, name: 'MetaMask' }),
    ]);
    expect(keychain.request).toHaveBeenCalledTimes(1);
    expect(rabby.request).not.toHaveBeenCalled();
  });
  it('leaves a locked incumbent and its request method intact', async () => {
    const page = createPage();
    const external = makeProvider('external');
    const original = external.request;
    Object.defineProperty(page, 'ethereum', {
      configurable: false,
      get: () => external,
    });
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    ensureProviderCompatibility(page, keychain).configure('preferred');
    applyPolicy(page, { mode: 'prefer-keychain' });
    expect(page.ethereum).toBe(external);
    expect(external.request).toBe(original);
    expect(external).not.toHaveProperty('providers');
    expect(page.hiveKeychain?.ethereum).toBe(keychain);
  });

  it.each(['ask', 'browser-default'] as const)(
    'handles Rabby locking the legacy global before Keychain in %s mode',
    async (mode) => {
      const page = createPage();
      const keychain = makeProvider('keychain');
      const rabby = makeProvider('rabby');
      const selectedByRabby = makeProvider('rabby-site-choice');
      const rabbyLegacy = Object.assign(makeProvider('rabby-legacy'), {
        currentProvider: selectedByRabby,
      });
      const legacyGlobal = new Proxy(rabbyLegacy, {
        get: (target, key, receiver) =>
          Reflect.get(target.currentProvider ?? target, key, receiver),
      });
      Object.defineProperty(page, 'ethereum', { get: () => legacyGlobal });
      page.rabbyWalletRouter = {
        rabbyProvider: rabby,
        rabbyEthereumProvider: rabbyLegacy,
      };

      ensureProviderCompatibility(page, keychain as unknown as EvmProvider);
      const request = page.ethereum?.request;
      const originalRabbyRequest = rabby.request;
      applyPolicy(page, { mode });
      page.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', {
          detail: { provider: rabby, info: { name: 'Rabby', rdns: 'io.rabby' } },
        }),
      );
      const pick = jest.fn();
      page.document.addEventListener(LEGACY_WALLET_REQUEST, (event) => {
        const { id, candidates } = JSON.parse((event as CustomEvent).detail);
        pick(candidates);
        page.dispatchEvent(
          Object.assign(new Event('message'), {
            source: page,
            origin: page.location.origin,
            data: { type: LEGACY_WALLET_RESPONSE, id, value: 0 },
          }),
        );
      });
      await expect(request?.(accountRequest)).resolves.toEqual([
        mode === 'ask' ? 'keychain' : 'rabby-site-choice',
      ]);
      expect(page.ethereum).toBe(legacyGlobal);
      if (mode === 'ask') {
        expect(pick).toHaveBeenCalledWith([
          expect.objectContaining({ name: 'Hive Keychain' }),
          expect.objectContaining({ name: 'Rabby' }),
        ]);
        expect(selectedByRabby.request).not.toHaveBeenCalled();
      } else {
        expect(pick).not.toHaveBeenCalled();
      }
      expect(rabby.request).toBe(originalRabbyRequest);
    },
  );

  it.each(['ask', 'prefer-keychain'] as const)(
    'keeps Rabby behind the static Keychain router before %s mode loads',
    async (mode) => {
      const page = createPage();
      const keychain = makeProvider('keychain');
      const rabby = makeProvider('rabby');
      const rabbyLegacyProvider = makeProvider('rabby-legacy');
      const pick = jest.fn();
      const controller = ensureProviderCompatibility(
        page,
        keychain as unknown as EvmProvider,
      );
      const router = page.ethereum;

      // Rabby installs its own getter only while the global is configurable.
      if (Object.getOwnPropertyDescriptor(page, 'ethereum')?.configurable) {
        Object.defineProperty(page, 'ethereum', {
          configurable: false,
          get: () => rabbyLegacyProvider,
        });
      } else {
        page.ethereum = rabbyLegacyProvider;
      }
      controller.configure('preferred');
      expect(page.ethereum).toBe(router);
      applyPolicy(page, { mode });
      page.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', {
          detail: { provider: rabby, info: { name: 'Rabby', rdns: 'io.rabby' } },
        }),
      );
      page.document.addEventListener(LEGACY_WALLET_REQUEST, (event) => {
        const { id, kind, candidates } = JSON.parse(
          (event as CustomEvent).detail,
        ) as { id: string; kind: string; candidates: LegacyWalletCandidate[] };
        if (kind !== 'pick') return;
        pick(candidates);
        page.dispatchEvent(
          Object.assign(new Event('message'), {
            source: page,
            origin: page.location.origin,
            data: {
              type: LEGACY_WALLET_RESPONSE,
              id,
              value: candidates.find(({ walletId }) => walletId === 'io.rabby')
                ?.id,
            },
          }),
        );
      });

      await expect(page.ethereum?.request(accountRequest)).resolves.toEqual([
        mode === 'ask' ? 'rabby' : 'keychain',
      ]);
      if (mode === 'ask') {
        expect(pick).toHaveBeenCalledWith([
          expect.objectContaining({ name: 'Hive Keychain' }),
          expect.objectContaining({ name: 'Rabby' }),
        ]);
      } else {
        expect(pick).not.toHaveBeenCalled();
      }
      expect(rabbyLegacyProvider.request).not.toHaveBeenCalled();
    },
  );

  it('exposes a later wallet that assigns its provider in browser-default mode', () => {
    const page = createPage();
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    const external = makeProvider('external');
    const controller = ensureProviderCompatibility(page, keychain);
    controller.configure('yielding');
    page.ethereum = external;
    expect(page.ethereum).toBe(external);
    applyPolicy(page, { mode: 'browser-default' });
    expect(page.ethereum).toBe(external);
    expect(external).not.toHaveProperty('providers');
  });

  it('applies a saved site choice in browser-default mode', () => {
    const page = createPage();
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    const external = makeProvider('external');
    const controller = ensureProviderCompatibility(page, keychain);
    const router = page.ethereum;
    page.ethereum = external;
    controller.configure('yielding');
    expect(page.ethereum).toBe(external);
    applyPolicy(page, { mode: 'browser-default', walletId: 'keychain' });
    expect(page.ethereum).toBe(router);
    expect(page.ethereum?.providers).toEqual([keychain, external]);
  });

  it('prompts for legacy login and pins calls, address and events to the selected wallet', async () => {
    const { wrapper, keychain, external, pick } = setupPicker();
    const accountsChanged = jest.fn();
    wrapper.on('accountsChanged', accountsChanged);
    expect(wrapper.isConnected()).toBe(true);
    expect(wrapper.chainId).toBe('0x1');
    await expect(
      wrapper.request({ method: EvmRequestMethod.GET_ACCOUNTS }),
    ).resolves.toEqual([]);
    await expect(
      wrapper.request({ method: EvmRequestMethod.PERSONAL_SIGN }),
    ).rejects.toMatchObject({ code: 4100 });
    expect(pick).not.toHaveBeenCalled();

    await expect(wrapper.enable()).resolves.toEqual(['external']);
    await expect(
      wrapper.request({ method: EvmRequestMethod.GET_ACCOUNTS }),
    ).resolves.toEqual(['external']);
    expect(wrapper.selectedAddress).toBe('external');
    expect(wrapper.chainId).toBe('0x1');
    external.emit('accountsChanged', ['external']);
    keychain.emit('accountsChanged', ['keychain']);
    expect(accountsChanged.mock.calls).toEqual([[['external']]]);
    expect(pick).toHaveBeenCalledTimes(1);
    expect(keychain.request).not.toHaveBeenCalled();
  });

  it('uses the saved site wallet before global Prefer Keychain', async () => {
    const { wrapper, pick } = setupPicker({
      mode: 'prefer-keychain',
      walletId: 'io.example',
    });
    await expect(wrapper.request(accountRequest)).resolves.toEqual([
      'external',
    ]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('uses Keychain directly for a legacy-only dApp when no other wallet is present', async () => {
    const { wrapper, pick } = setupPicker({ mode: 'ask' }, false);
    await expect(wrapper.request(accountRequest)).resolves.toEqual([
      'keychain',
    ]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('skips the picker when only Keychain is available and a remembered external wallet is unavailable', async () => {
    const { wrapper, pick } = setupPicker(
      { mode: 'ask', walletId: 'io.missing' },
      false,
    );
    await expect(wrapper.request(accountRequest)).resolves.toEqual([
      'keychain',
    ]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('asks again when a saved wallet is missing and permits a retry after cancellation', async () => {
    const { wrapper, pick, keychain, external } = setupPicker({
      mode: 'prefer-keychain',
      walletId: 'io.missing',
    });
    pick.mockResolvedValueOnce(null);
    await expect(wrapper.request(accountRequest)).rejects.toMatchObject({
      code: 4001,
    });
    expect(keychain.request).not.toHaveBeenCalled();
    expect(external.request).not.toHaveBeenCalled();
    await expect(wrapper.request(accountRequest)).resolves.toEqual([
      'external',
    ]);
  });

  it('shares one picker across concurrent connection requests', async () => {
    const { wrapper, pick, external } = setupPicker();
    await expect(
      Promise.all([
        wrapper.request(accountRequest),
        wrapper.request(accountRequest),
      ]),
    ).resolves.toEqual([['external'], ['external']]);
    expect(pick).toHaveBeenCalledTimes(1);
    expect(external.request).toHaveBeenCalledTimes(1);
  });
});
