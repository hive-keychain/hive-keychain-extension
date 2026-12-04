import AutolockModule from '@background/autolock.module';
import { AutoLockType, Autolock } from '@interfaces/autolock.interface';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import VaultUtils from 'src/utils/vault.utils';

describe('autolock.module tests:\n', () => {
  const constants = {
    autoLock: {
      deviceLock: { type: AutoLockType.DEVICE_LOCK, mn: 10 } as Autolock,
      idleLock: { type: AutoLockType.IDLE_LOCK, mn: 60 } as Autolock,
    },
  };

  afterEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });
  describe('set cases:\n', () => {
    it('Must return undefined', async () => {
      const sLoggerInfo = jest.spyOn(Logger, 'info');
      expect(await AutolockModule.set({} as Autolock)).toBeUndefined();
      expect(sLoggerInfo).not.toHaveBeenCalled();
    });

    it('Must set autoLock as Device', async () => {
      const sLoggerInfo = jest.spyOn(Logger, 'info');
      await AutolockModule.set(constants.autoLock.deviceLock);
      expect(sLoggerInfo).toHaveBeenCalledWith(
        `Setting up ${constants.autoLock.deviceLock.type} listener`,
      );
    });

    it('Must set autlock as Idle and set interval', async () => {
      const sLoggerInfo = jest.spyOn(Logger, 'info');
      const setDetectionInterval = jest
        .spyOn(chrome.idle, 'setDetectionInterval')
        .mockReturnValue(undefined);

      await AutolockModule.set(constants.autoLock.idleLock);
      expect(sLoggerInfo).toHaveBeenCalledWith(
        `Setting up ${constants.autoLock.idleLock.type} listener`,
      );
      expect(setDetectionInterval).toHaveBeenCalledWith(
        constants.autoLock.idleLock.mn * 60,
      );
    });
  });

  describe('start cases:\n', () => {
    it('Must call Logger and return undefined', async () => {
      LocalStorageUtils.getValueFromLocalStorage = jest
        .fn()
        .mockResolvedValue(undefined);
      const sLoggerInfo = jest.spyOn(Logger, 'info');
      expect(await AutolockModule.start()).toBeUndefined();
      expect(sLoggerInfo).toHaveBeenCalledWith('Starting autolock');
    });
  });

  describe('lock cases:\n', () => {
    const getListener = () => {
      const idleState = chrome.idle.onStateChanged as typeof chrome.idle.onStateChanged & {
        getListeners?: () => Set<(state: string) => Promise<void>>;
      };
      const listener = [...(idleState.getListeners?.() ?? [])].at(-1);
      if (!listener) throw new Error('autolock listener was not registered');
      return listener;
    };

    it('sends the lock message only after the master password is removed', async () => {
      let releaseRemove = () => {};
      jest.spyOn(VaultUtils, 'removeFromVault').mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseRemove = () => resolve(true);
          }),
      );
      jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockResolvedValue({
        type: AutoLockType.DEVICE_LOCK,
        mn: 10,
      });
      const send = jest
        .spyOn(CommunicationUtils, 'runtimeSendMessage')
        .mockImplementation(() => undefined);

      const pending = getListener()(AutoLockType.DEVICE_LOCK);
      await Promise.resolve();
      await Promise.resolve();

      expect(VaultUtils.removeFromVault).toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      releaseRemove();
      await pending;
      expect(send).toHaveBeenCalledWith({
        command: BackgroundCommand.LOCK_APP,
      });
    });

    it('does not send the lock message when the vault removal fails', async () => {
      jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(VaultUtils, 'removeFromVault')
        .mockRejectedValue(new Error('vault unavailable'));
      jest.spyOn(LocalStorageUtils, 'getValueFromLocalStorage').mockResolvedValue({
        type: AutoLockType.IDLE_LOCK,
        mn: 10,
      });
      const send = jest
        .spyOn(CommunicationUtils, 'runtimeSendMessage')
        .mockImplementation(() => undefined);

      await getListener()('idle');

      expect(send).not.toHaveBeenCalled();
    });
  });
});
