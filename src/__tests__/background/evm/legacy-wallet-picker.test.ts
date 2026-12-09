import { registerLegacyWalletPicker } from '@background/evm/legacy-wallet-picker';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import {
  LEGACY_WALLET_DIALOG_PORT,
  LEGACY_WALLET_PORT,
} from '@interfaces/legacy-wallet.interface';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';
import { LegacyWalletSettingsUtils } from '@popup/evm/utils/legacy-wallet-settings.utils';

jest.mock('@background/multichain/pending-request-lifecycle', () => ({
  PendingRequestLifecycle: { isCurrent: jest.fn() },
}));

const makePort = (name: string, sender: chrome.runtime.MessageSender) => {
  const message = jest.fn();
  const disconnect = jest.fn();
  const port = {
    name,
    sender,
    postMessage: jest.fn(),
    disconnect: jest.fn(),
    onMessage: { addListener: message },
    onDisconnect: { addListener: disconnect },
  };
  return {
    port,
    send: (value: unknown) => message.mock.calls[0][0](value),
    depart: () => disconnect.mock.calls[0][0](),
  };
};

const setup = (icon?: string) => {
  const accept = jest.fn();
  const create = jest.fn((_, complete) => complete({ id: 4 }));
  const remove = jest.fn();
  chrome.runtime.onConnect = {
    addListener: accept,
  } as unknown as typeof chrome.runtime.onConnect;
  chrome.runtime.getURL = jest.fn(
    (path) => `chrome-extension://keychain/${path}`,
  );
  chrome.windows = {
    create,
    remove,
    onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
  } as unknown as typeof chrome.windows;
  const current = jest
    .mocked(PendingRequestLifecycle.isCurrent)
    .mockReturnValue(true);
  const setGlobal = jest
    .spyOn(EvmSettingsUtils, 'setLegacyWalletMode')
    .mockResolvedValue(undefined);
  const setSite = jest
    .spyOn(LegacyWalletSettingsUtils, 'setSiteChoice')
    .mockResolvedValue(undefined);
  registerLegacyWalletPicker();

  const content = makePort(LEGACY_WALLET_PORT, {
    id: chrome.runtime.id,
    tab: { id: 12, active: true } as chrome.tabs.Tab,
    frameId: 0,
    documentId: 'browser-document',
    origin: 'https://dapp.example',
  });
  accept.mock.calls[0][0](content.port);
  void content.send({
    kind: 'pick',
    origin: 'https://untrusted.example',
    documentIdentity: 'identity',
    lifecycleId: 'lifecycle',
    candidates: [
      { id: 0 },
      { id: 1, name: 'Rabby', walletId: 'io.rabby', icon },
    ],
  });
  const url = create.mock.calls[0][0].url as string;
  const dialog = makePort(
    `${LEGACY_WALLET_DIALOG_PORT}${new URL(url).searchParams.get('legacyWalletPicker')}`,
    {
      id: chrome.runtime.id,
      url,
    },
  );
  accept.mock.calls[0][0](dialog.port);
  return { content, dialog, current, setGlobal, setSite, remove };
};

afterEach(() => jest.restoreAllMocks());

it.each([
  ['data:image/svg+xml,%3Csvg/%3E', 'data:image/svg+xml,%3Csvg/%3E'],
  ['https://example.test/logo.svg', undefined],
  ['data:text/html,%3Csvg/%3E', undefined],
  [`data:image/png;base64,${'A'.repeat(64 * 1024)}`, undefined],
])(
  'only forwards bounded inline image data to the chooser',
  (input, expected) => {
    const { content, dialog } = setup(input);
    expect(dialog.port.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        candidates: [
          expect.objectContaining({ id: 0 }),
          expect.objectContaining({ id: 1, icon: expected }),
        ],
      }),
    );
    content.depart();
  },
);

it('uses the browser origin and saves the optional global and site preferences independently', async () => {
  const { content, dialog, setGlobal, setSite } = setup();
  expect(dialog.port.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ origin: 'https://dapp.example' }),
  );
  await dialog.send({ id: 0, prefer: true, remember: false });
  expect(setGlobal).toHaveBeenCalledWith('prefer-keychain');
  expect(setSite).not.toHaveBeenCalled();
  expect(content.port.postMessage).toHaveBeenCalledWith({ value: 0 });
});

it('ignores the global preference flag for an external wallet', async () => {
  const { content, dialog, setGlobal, setSite } = setup();
  await dialog.send({ id: 1, prefer: true, remember: true });
  expect(setGlobal).not.toHaveBeenCalled();
  expect(setSite).toHaveBeenCalledWith('https://dapp.example', 'io.rabby');
  expect(content.port.postMessage).toHaveBeenCalledWith({ value: 1 });
});

it('declines a stale document choice and never saves it', async () => {
  const { content, dialog, current, setGlobal, setSite, remove } = setup();
  current.mockReturnValue(false);
  await dialog.send({ id: 0, prefer: true, remember: true });
  expect(setGlobal).not.toHaveBeenCalled();
  expect(setSite).not.toHaveBeenCalled();
  expect(content.port.postMessage).toHaveBeenCalledWith({ error: true });
  expect(remove).toHaveBeenCalledWith(4, expect.any(Function));
});

it('closes the picker when the requesting document departs', () => {
  const { content, dialog, setGlobal, remove } = setup();
  content.depart();
  expect(setGlobal).not.toHaveBeenCalled();
  expect(dialog.port.disconnect).toHaveBeenCalled();
  expect(remove).toHaveBeenCalledWith(4, expect.any(Function));
});
