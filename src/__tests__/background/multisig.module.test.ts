import { MultisigModule } from '@background/multisig.module';
import BgdAccountsUtils from '@background/utils/accounts.utils';
import MkModule from '@background/mk.module';
import { MultisigUtils } from '@popup/hive/utils/multisig.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { RuntimeMessageSenderUtils } from 'src/utils/runtime-message-sender.utils';
import { KeychainKeyTypes } from 'hive-keychain-commons';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import userData from 'src/__tests__/utils-for-testing/data/user-data';

jest.spyOn(global, 'setInterval').mockImplementation(() => 123 as unknown as ReturnType<typeof setInterval>);

const mockVolatileEmit = jest.fn((cmd: string, msg: unknown, ack?: (v: string) => void) => {
  if (typeof ack === 'function') {
    ack('ack');
  }
});

const socketListeners: Record<string, (...args: any[]) => void> = {};

const mockSocket = {
  connected: false,
  connect: jest.fn(function (this: { connected: boolean }) {
    this.connected = true;
  }),
  on: jest.fn((event: string, handler: (...args: any[]) => void) => {
    socketListeners[event] = handler;
  }),
  emit: jest.fn((_ev: string, _a?: unknown, cb?: (r: unknown) => void) => {
    if (typeof cb === 'function') {
      cb({ errors: {} });
    }
  }),
  volatile: { emit: mockVolatileEmit },
  removeAllListeners: jest.fn((event?: string) => {
    if (event) {
      delete socketListeners[event];
    }
  }),
  off: jest.fn(),
};

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => mockSocket),
}));

jest.mock('src/utils/async.utils', () => ({
  AsyncUtils: {
    sleep: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@popup/hive/utils/multisig.utils', () => ({
  MultisigUtils: {
    encodeMetadata: jest.fn().mockResolvedValue('encoded-meta'),
    decodeTransaction: jest.fn().mockResolvedValue(null),
    encodeTransaction: jest.fn().mockResolvedValue('enc-tx'),
    getPotentialSigners: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('@background/utils/window.utils', () => ({
  waitUntilDialogIsReady: jest.fn((_n: number, _c: string, cb: () => void) => {
    cb();
  }),
}));

jest.mock('src/config', () => ({
  __esModule: true,
  default: {
    multisig: { baseURL: 'https://multisig.test' },
    transactions: {
      multisigExpirationTimeInMinutes: 60,
      multisigExpirationTimeInMinutesForHardfork28: 1440,
    },
    vault: { portName: 'vault-connection' },
    keyless: { host: 'https://hive-auth.test/' },
    hiveEngine: {
      mainnet: 'ssc-mainnet-hive',
      accountHistoryApi: 'https://history.hive-engine.com/',
      rpc: 'https://api.hive-engine.com/rpc',
      maxSpread: 100,
    },
  },
}));

const postingMultisigConfig = {
  [userData.one.username]: {
    isEnabled: true,
    active: { isEnabled: false, publicKey: '', message: '' },
    posting: {
      isEnabled: true,
      publicKey: userData.one.encryptKeys.posting,
      message: 'connected-posting',
    },
  },
};

const connectPostingSigner = async () => {
  jest
    .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
    .mockResolvedValue(postingMultisigConfig as any);
  await MultisigModule.start();
  await socketListeners.connect();
};

describe('multisig.module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSocket.connected = false;
    Object.keys(socketListeners).forEach((event) => {
      delete socketListeners[event];
    });
  });

  describe('encodeMetadata', () => {
    it('delegates to MultisigUtils.encodeMetadata', async () => {
      const out = await MultisigModule.encodeMetadata({ a: 1 }, 'priv', 'STMrecv');
      expect(MultisigUtils.encodeMetadata).toHaveBeenCalledWith(
        { a: 1 },
        'priv',
        'STMrecv',
      );
      expect(out).toBe('encoded-meta');
    });
  });

  describe('processSignatureRequest', () => {
    it('returns undefined when signer is missing', async () => {
      await expect(
        MultisigModule.processSignatureRequest({ id: 1 } as any, undefined as any),
      ).resolves.toBeUndefined();
    });

    it('returns undefined when decryption yields nothing', async () => {
      jest.spyOn(MkModule, 'getMk').mockResolvedValue('mk');
      jest.spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage').mockResolvedValue([
        { name: 'alice', keys: { active: 'k', posting: 'p' } },
      ] as any);
      (MultisigUtils.decodeTransaction as jest.Mock).mockResolvedValueOnce(null);

      const signer = { id: 1, publicKey: 'STMpub', encryptedTransaction: 'enc' };
      const sigReq = {
        id: 10,
        keyType: KeychainKeyTypes.active,
      } as any;

      await expect(
        MultisigModule.processSignatureRequest(sigReq, signer),
      ).resolves.toBeUndefined();
    });

    it('decrypts with the posting key when the connected posting key is targeted', async () => {
      await connectPostingSigner();
      jest.spyOn(MkModule, 'getMk').mockResolvedValue('mk');
      jest
        .spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage')
        .mockResolvedValue([
          {
            name: userData.one.username,
            keys: {
              active: userData.one.nonEncryptKeys.active,
              activePubkey: userData.one.encryptKeys.active,
              posting: userData.one.nonEncryptKeys.posting,
              postingPubkey: userData.one.encryptKeys.posting,
            },
          },
        ] as any);
      (MultisigUtils.decodeTransaction as jest.Mock).mockResolvedValueOnce(null);

      const signer = {
        id: 1,
        publicKey: userData.one.encryptKeys.posting,
        encryptedTransaction: 'enc',
      };
      const sigReq = {
        id: 11,
        keyType: KeychainKeyTypes.posting,
      } as any;

      await expect(
        MultisigModule.processSignatureRequest(sigReq, signer),
      ).resolves.toBeUndefined();
      expect(MultisigUtils.decodeTransaction).toHaveBeenCalledWith(
        'enc',
        userData.one.nonEncryptKeys.posting,
      );
    });

    it('keeps the other connected key after disconnecting one key', async () => {
      const bothKeysConfig = {
        [userData.one.username]: {
          isEnabled: true,
          active: {
            isEnabled: true,
            publicKey: userData.one.encryptKeys.active,
            message: 'connected-active',
          },
          posting: {
            isEnabled: true,
            publicKey: userData.one.encryptKeys.posting,
            message: 'connected-posting',
          },
        },
      };
      jest
        .spyOn(LocalStorageUtils, 'getValueFromLocalStorage')
        .mockResolvedValue(bothKeysConfig as any);
      const listeners: Array<
        (
          message: unknown,
          sender: chrome.runtime.MessageSender,
        ) => void
      > = [];
      const addListenerSpy = jest
        .spyOn(chrome.runtime.onMessage, 'addListener')
        .mockImplementation((listener) => {
          listeners.push(listener as (typeof listeners)[number]);
        });
      const senderSpy = jest
        .spyOn(RuntimeMessageSenderUtils, 'isInternalExtensionSender')
        .mockReturnValue(true);

      try {
        await MultisigModule.start();
        await socketListeners.connect();

        const sender = {
          id: 'extension-id',
          url: 'chrome-extension://extension-id/popup.html',
        } as chrome.runtime.MessageSender;
        for (const listener of listeners) {
          listener(
            {
              command: BackgroundCommand.MULTISIG_REFRESH_CONNECTIONS,
              value: {
                account: userData.one.username,
                connect: false,
                publicKey: userData.one.encryptKeys.posting,
              },
            },
            sender,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'signer_disconnect',
          userData.one.encryptKeys.posting,
        );

        jest.spyOn(MkModule, 'getMk').mockResolvedValue('mk');
        jest
          .spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage')
          .mockResolvedValue([
            {
              name: userData.one.username,
              keys: {
                active: userData.one.nonEncryptKeys.active,
                activePubkey: userData.one.encryptKeys.active,
                posting: userData.one.nonEncryptKeys.posting,
                postingPubkey: userData.one.encryptKeys.posting,
              },
            },
          ] as any);
        (MultisigUtils.decodeTransaction as jest.Mock).mockResolvedValue(null);

        await MultisigModule.processSignatureRequest(
          {
            id: 13,
            keyType: KeychainKeyTypes.active,
          } as any,
          {
            id: 1,
            publicKey: userData.one.encryptKeys.active,
            encryptedTransaction: 'enc-active',
          } as any,
        );
        expect(MultisigUtils.decodeTransaction).toHaveBeenCalledWith(
          'enc-active',
          userData.one.nonEncryptKeys.active,
        );

        (MultisigUtils.decodeTransaction as jest.Mock).mockClear();
        await MultisigModule.processSignatureRequest(
          {
            id: 14,
            keyType: KeychainKeyTypes.posting,
          } as any,
          {
            id: 2,
            publicKey: userData.one.encryptKeys.posting,
            encryptedTransaction: 'enc-posting',
          } as any,
        );
        expect(MultisigUtils.decodeTransaction).not.toHaveBeenCalled();
      } finally {
        addListenerSpy.mockRestore();
        senderSpy.mockRestore();
      }
    });

    it('refuses an Active keyType request that targets the connected posting key', async () => {
      await connectPostingSigner();
      jest.spyOn(MkModule, 'getMk').mockResolvedValue('mk');
      jest
        .spyOn(BgdAccountsUtils, 'getAccountsFromLocalStorage')
        .mockResolvedValue([
          {
            name: userData.one.username,
            keys: {
              active: userData.one.nonEncryptKeys.active,
              activePubkey: userData.one.encryptKeys.active,
              posting: userData.one.nonEncryptKeys.posting,
              postingPubkey: userData.one.encryptKeys.posting,
            },
          },
        ] as any);

      const signer = {
        id: 1,
        publicKey: userData.one.encryptKeys.posting,
        encryptedTransaction: 'enc',
      };
      const sigReq = {
        id: 12,
        keyType: KeychainKeyTypes.active,
      } as any;

      await expect(
        MultisigModule.processSignatureRequest(sigReq, signer),
      ).resolves.toBeUndefined();
      expect(MultisigUtils.decodeTransaction).not.toHaveBeenCalled();
    });
  });

  describe('start', () => {
    it('reads multisig config and completes when nothing is enabled', async () => {
      jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockResolvedValue({
        alice: {
          isEnabled: false,
          active: { isEnabled: false, publicKey: '', message: '' },
          posting: { isEnabled: false, publicKey: '', message: '' },
        },
      } as any);

      await MultisigModule.start();

      expect(LocalStorageUtils.getValueFromLocalStorage).toHaveBeenCalledWith(
        LocalStorageKeyEnum.MULTISIG_CONFIG,
      );
    });
  });
});
