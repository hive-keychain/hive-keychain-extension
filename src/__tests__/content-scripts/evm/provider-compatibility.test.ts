import { describe, expect, it, jest } from '@jest/globals';
import { EvmRequestMethod } from '@background/evm/evm-methods/evm-methods.list';
import {
  LEGACY_WALLET_POLICY,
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
    { provider: keychain, candidate: { id: 0, walletId: 'keychain' } },
  ];
  if (includeExternal)
    choices.push({
      provider: external,
      candidate: { id: 1, walletId: 'io.example' },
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

  it('allows a later wallet to define its provider without reclaiming the global', () => {
    const page = createPage();
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    const external = makeProvider('external');
    const controller = ensureProviderCompatibility(page, keychain);
    expect(
      Object.getOwnPropertyDescriptor(page, 'ethereum')?.configurable,
    ).toBe(true);
    Object.defineProperty(page, 'ethereum', {
      configurable: true,
      value: external,
    });
    controller.configure('preferred');
    applyPolicy(page, { mode: 'ask' });
    expect(page.ethereum).toBe(external);
    expect(external).not.toHaveProperty('providers');
  });

  it('captures ordinary assignments and exposes the unmodified browser wallet in browser-default mode', () => {
    const page = createPage();
    const keychain = makeProvider('keychain') as unknown as EvmProvider;
    const external = makeProvider('external');
    ensureProviderCompatibility(page, keychain);
    page.ethereum = external;
    expect(page.ethereum?.providers).toEqual([keychain, external]);
    applyPolicy(page, { mode: 'browser-default' });
    expect(page.ethereum).toBe(external);
    expect(external).not.toHaveProperty('providers');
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
