import { VaultCommand } from '@reference-data/vault-message-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import VaultUtils from 'src/utils/vault.utils';

describe('vault.utils (vault port IPC)', () => {
  let connectSpy: jest.SpyInstance;

  afterEach(() => {
    connectSpy?.mockRestore();
  });

  it('getValueFromVault resolves payload from port onMessage', async () => {
    let onMsg: (r: unknown) => void = () => {};
    connectSpy = jest.spyOn(chrome.runtime, 'connect').mockImplementation(() => ({
      onMessage: {
        addListener: (fn: typeof onMsg) => {
          onMsg = fn;
        },
        removeListener: jest.fn(),
      },
      onDisconnect: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      disconnect: jest.fn(),
      postMessage: jest.fn(() => {
        onMsg({ value: 'mk-from-vault', command: VaultCommand.GET_VALUE });
      }),
    })) as unknown as jest.SpyInstance;

    await expect(VaultUtils.getValueFromVault(VaultKey.__MK)).resolves.toEqual({
      value: 'mk-from-vault',
      command: VaultCommand.GET_VALUE,
    });
  });

  it('getValueFromVault resolves undefined when the port disconnects without a message', async () => {
    let onDisc: () => void = () => {};
    connectSpy = jest.spyOn(chrome.runtime, 'connect').mockImplementation(() => ({
      onMessage: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onDisconnect: {
        addListener: (fn: typeof onDisc) => {
          onDisc = fn;
        },
        removeListener: jest.fn(),
      },
      disconnect: jest.fn(),
      postMessage: jest.fn(() => {
        onDisc();
      }),
    })) as unknown as jest.SpyInstance;

    await expect(VaultUtils.getValueFromVault(VaultKey.__MK)).resolves.toBeUndefined();
  });

  it('saveValueInVault resolves true from port response', async () => {
    const lockStateListener = jest.fn();
    const removeListener =
      VaultUtils.addWalletLockStateListener(lockStateListener);
    let onMsg: (r: unknown) => void = () => {};
    connectSpy = jest.spyOn(chrome.runtime, 'connect').mockImplementation(() => ({
      onMessage: {
        addListener: (fn: typeof onMsg) => {
          onMsg = fn;
        },
        removeListener: jest.fn(),
      },
      onDisconnect: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      disconnect: jest.fn(),
      postMessage: jest.fn(() => {
        onMsg(true);
      }),
    })) as unknown as jest.SpyInstance;

    await expect(
      VaultUtils.saveValueInVault(VaultKey.__MK, 'mk-value'),
    ).resolves.toBe(true);
    expect(lockStateListener).toHaveBeenCalledTimes(1);
    removeListener();
  });

  it('removeFromVault resolves true from port response', async () => {
    const lockStateListener = jest.fn();
    const removeListener =
      VaultUtils.addWalletLockStateListener(lockStateListener);
    let onMsg: (r: unknown) => void = () => {};
    connectSpy = jest.spyOn(chrome.runtime, 'connect').mockImplementation(() => ({
      onMessage: {
        addListener: (fn: typeof onMsg) => {
          onMsg = fn;
        },
        removeListener: jest.fn(),
      },
      onDisconnect: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      disconnect: jest.fn(),
      postMessage: jest.fn(() => {
        onMsg(true);
      }),
    })) as unknown as jest.SpyInstance;

    await expect(VaultUtils.removeFromVault(VaultKey.__MK)).resolves.toBe(true);
    expect(lockStateListener).toHaveBeenCalledTimes(1);
    removeListener();
  });
});

describe('removeMasterPassword', () => {
  let connectSpy: jest.SpyInstance;
  const originalOffscreen = chrome.offscreen;

  afterEach(() => {
    connectSpy?.mockRestore();
    (chrome as any).offscreen = originalOffscreen;
  });

  const connectPort = (
    respond: (
      message: (value: unknown) => void,
      disconnect: () => void,
    ) => void,
  ) => {
    let onMessage: (value: unknown) => void = () => undefined;
    let onDisconnect: () => void = () => undefined;
    return {
      onMessage: {
        addListener: (listener: (value: unknown) => void) => {
          onMessage = listener;
        },
        removeListener: jest.fn(),
      },
      onDisconnect: {
        addListener: (listener: () => void) => {
          onDisconnect = listener;
        },
        removeListener: jest.fn(),
      },
      disconnect: jest.fn(),
      postMessage: jest.fn(() => {
        respond(onMessage, onDisconnect);
      }),
    };
  };

  const mockVaultPorts = (
    responses: Array<
      (message: (value: unknown) => void, disconnect: () => void) => void
    >,
  ) => {
    let index = 0;
    connectSpy = jest
      .spyOn(chrome.runtime, 'connect')
      .mockImplementation(
        () => connectPort(responses[index++]) as unknown as chrome.runtime.Port,
      );
    return connectSpy;
  };

  it('resolves when the vault reports that the password was removed', async () => {
    mockVaultPorts([(message) => message(true)]);

    await expect(VaultUtils.removeMasterPassword()).resolves.toBeUndefined();
    expect(connectSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects when removal fails or drops the response and the password remains', async () => {
    const removals = [
      (message: (value: unknown) => void) => message(false),
      (_message: (value: unknown) => void, disconnect: () => void) => disconnect(),
    ];

    for (const removal of removals) {
      connectSpy?.mockRestore();
      mockVaultPorts([removal, (message) => message('still-here')]);
      await expect(VaultUtils.removeMasterPassword()).rejects.toThrow(
        'Unable to lock the wallet',
      );
    }
  });

  it('resolves when removal fails or drops the response and the vault is empty', async () => {
    const removals = [
      (message: (value: unknown) => void) => message(false),
      (_message: (value: unknown) => void, disconnect: () => void) => disconnect(),
    ];

    for (const removal of removals) {
      connectSpy?.mockRestore();
      mockVaultPorts([removal, (message) => message(undefined)]);
      await expect(VaultUtils.removeMasterPassword()).resolves.toBeUndefined();
    }
  });

  const disconnectEveryPort = () => {
    connectSpy = jest.spyOn(chrome.runtime, 'connect').mockImplementation(
      () =>
        connectPort((_message, disconnect) => disconnect()) as unknown as chrome.runtime.Port,
    );
  };

  it('resolves when a bounded retry confirms the password was removed', async () => {
    mockVaultPorts([
      (_message, disconnect) => disconnect(),
      (_message, disconnect) => disconnect(),
      (message) => message(true),
    ]);

    await expect(VaultUtils.removeMasterPassword()).resolves.toBeUndefined();
    expect(connectSpy).toHaveBeenCalledTimes(3);
  });

  it('rejects when the vault cannot be read and the offscreen document still exists', async () => {
    disconnectEveryPort();
    (chrome as any).offscreen = {
      hasDocument: jest.fn().mockResolvedValue(true),
    };

    await expect(VaultUtils.removeMasterPassword()).rejects.toThrow(
      'Unable to lock the wallet',
    );
    expect(chrome.offscreen!.hasDocument).toHaveBeenCalled();
  });

  it('rejects when the offscreen document cannot be checked', async () => {
    disconnectEveryPort();
    (chrome as any).offscreen = {
      hasDocument: jest.fn().mockRejectedValue(new Error('offscreen unavailable')),
    };

    await expect(VaultUtils.removeMasterPassword()).rejects.toThrow(
      'Unable to lock the wallet',
    );
  });

  it('resolves when the offscreen vault document no longer exists', async () => {
    disconnectEveryPort();
    (chrome as any).offscreen = {
      hasDocument: jest.fn().mockResolvedValue(false),
    };

    await expect(VaultUtils.removeMasterPassword()).resolves.toBeUndefined();
    expect(chrome.offscreen!.hasDocument).toHaveBeenCalled();
  });
});

describe('vault.utils (Firefox service worker in-memory store)', () => {
  const originalFirefox = process.env.IS_FIREFOX;

  beforeEach(() => {
    jest.resetModules();
    process.env.IS_FIREFOX = 'true';
    (global as any).contextType = 'service_worker';
  });

  afterEach(() => {
    if (originalFirefox === undefined) {
      delete process.env.IS_FIREFOX;
    } else {
      process.env.IS_FIREFOX = originalFirefox;
    }
    delete (global as any).contextType;
  });

  it('get/set/remove use the module firefoxVault map', async () => {
    const Vault = (await import('src/utils/vault.utils')).default;

    await Vault.saveValueInVault(VaultKey.__MK, 'sw-secret');
    expect(Vault.getValueFromVault(VaultKey.__MK)).toBe('sw-secret');

    await Vault.removeFromVault(VaultKey.__MK);
    expect(Vault.getValueFromVault(VaultKey.__MK)).toBeUndefined();
  });

  it('resolves when the in-memory vault is already empty and after a removal', async () => {
    const Vault = (await import('src/utils/vault.utils')).default;

    await expect(Vault.removeMasterPassword()).resolves.toBeUndefined();
    await Vault.saveValueInVault(VaultKey.__MK, 'sw-secret');
    await expect(Vault.removeMasterPassword()).resolves.toBeUndefined();
    expect(Vault.getValueFromVault(VaultKey.__MK)).toBeUndefined();
  });
});

describe('removeMasterPassword (Firefox page)', () => {
  const originalFirefox = process.env.IS_FIREFOX;
  let sendMessage: typeof chrome.runtime.sendMessage;
  let lastErrorDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.resetModules();
    process.env.IS_FIREFOX = 'true';
    delete (global as any).contextType;
    sendMessage = chrome.runtime.sendMessage;
    lastErrorDescriptor = Object.getOwnPropertyDescriptor(
      chrome.runtime,
      'lastError',
    );
  });

  afterEach(() => {
    chrome.runtime.sendMessage = sendMessage;
    if (lastErrorDescriptor) {
      Object.defineProperty(chrome.runtime, 'lastError', lastErrorDescriptor);
    }
    if (originalFirefox === undefined) {
      delete process.env.IS_FIREFOX;
    } else {
      process.env.IS_FIREFOX = originalFirefox;
    }
    delete (global as any).contextType;
  });

  const importVault = async () =>
    (await import('src/utils/vault.utils')).default;

  it('rejects when removal returns false and the password remains', async () => {
    chrome.runtime.sendMessage = jest.fn((message, callback) => {
      if (message.command === VaultCommand.REMOVE_VALUE) callback(false);
      else callback('still-here');
    }) as typeof chrome.runtime.sendMessage;
    const Vault = await importVault();

    await expect(Vault.removeMasterPassword()).rejects.toThrow(
      'Unable to lock the wallet',
    );
  });

  it('resolves when removal is ambiguous and the vault is already empty', async () => {
    chrome.runtime.sendMessage = jest.fn((message, callback) => {
      if (message.command === VaultCommand.REMOVE_VALUE) callback(undefined);
      else callback(undefined);
    }) as typeof chrome.runtime.sendMessage;
    const Vault = await importVault();

    await expect(Vault.removeMasterPassword()).resolves.toBeUndefined();
  });

  it('rejects when Firefox cannot reach the vault', async () => {
    chrome.runtime.sendMessage = jest.fn((_message, callback) => {
      Object.defineProperty(chrome.runtime, 'lastError', {
        configurable: true,
        get: () => ({ message: 'Could not establish connection.' }),
      });
      callback(undefined);
    }) as typeof chrome.runtime.sendMessage;
    const Vault = await importVault();

    await expect(Vault.removeMasterPassword()).rejects.toThrow(
      'Unable to lock the wallet',
    );
  });
});
