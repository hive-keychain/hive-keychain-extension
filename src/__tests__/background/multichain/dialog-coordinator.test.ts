import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import {
  getNextDialogRequestOrder,
  syncSharedDialogWindow,
} from '@background/multichain/dialog-coordinator';
import {
  createOrUpdateDialog,
  getDialogWindowId,
  removeWindow,
} from '@background/multichain/dialog-lifecycle';
import { getCurrentDialogItem } from '@background/multichain/dialog-request.utils';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { CommunicationUtils } from 'src/utils/communication.utils';

var mockGetValueFromLocalStorage: jest.Mock;
var mockSaveValueInLocalStorage: jest.Mock;

jest.mock('src/utils/localStorage.utils', () => {
  mockGetValueFromLocalStorage = jest.fn();
  mockSaveValueInLocalStorage = jest.fn();
  return {
    __esModule: true,
    default: {
      getValueFromLocalStorage: (...args: any[]) =>
        mockGetValueFromLocalStorage(...args),
      saveValueInLocalStorage: (...args: any[]) =>
        mockSaveValueInLocalStorage(...args),
    },
  };
});

jest.mock('@background/multichain/dialog-lifecycle', () => ({
  createOrUpdateDialog: jest.fn(),
  getDialogWindowId: jest.fn(),
  removeWindow: jest.fn(),
}));

jest.mock('@background/multichain/dialog-request.utils', () => ({
  getCurrentDialogItem: jest.fn(),
  getRequestHandlers: jest.fn(),
  isEquivalentDialogDispatch: jest.fn(),
  isQueueGrowthOnlyDispatch: jest.fn(),
}));

jest.mock('src/utils/communication.utils', () => ({
  CommunicationUtils: {
    runtimeSendMessage: jest.fn(),
  },
}));

describe('dialog coordinator', () => {
  let storage: Partial<Record<LocalStorageKeyEnum, any>>;

  beforeEach(() => {
    jest.clearAllMocks();
    storage = {};
    mockGetValueFromLocalStorage.mockImplementation(async (key) => storage[key]);
    mockSaveValueInLocalStorage.mockImplementation(async (key, value) => {
      storage[key as LocalStorageKeyEnum] = value;
    });
  });

  it('serializes dialog request order increments', async () => {
    const orders = await Promise.all([
      getNextDialogRequestOrder(),
      getNextDialogRequestOrder(),
      getNextDialogRequestOrder(),
    ]);

    expect(orders).toEqual([1, 2, 3]);
    expect(storage[LocalStorageKeyEnum.DIALOG_REQUEST_ORDER]).toBe(3);
  });

  it('advances to the next chain and discards a delayed dispatch for the removed request', async () => {
    const hiveMessage = { command: DialogCommand.SEND_DIALOG_CONFIRM, tab: 1 };
    const evmMessage = { command: DialogCommand.SEND_DIALOG_CONFIRM_EVM, tab: 2 };
    const getItem = jest.mocked(getCurrentDialogItem);
    getItem.mockResolvedValueOnce({
      message: hiveMessage,
      height: 600,
      visibleRequests: [{}],
    } as Awaited<ReturnType<typeof getCurrentDialogItem>>);
    getItem.mockResolvedValueOnce({
      message: evmMessage,
      height: 600,
      visibleRequests: [{}],
    } as Awaited<ReturnType<typeof getCurrentDialogItem>>);
    jest.mocked(getDialogWindowId).mockResolvedValue(10);

    await Promise.all([syncSharedDialogWindow(), syncSharedDialogWindow()]);
    const [[oldDispatch], [nextDispatch]] = jest.mocked(
      createOrUpdateDialog,
    ).mock.calls;
    nextDispatch();
    oldDispatch();

    expect(CommunicationUtils.runtimeSendMessage).toHaveBeenCalledTimes(1);
    expect(CommunicationUtils.runtimeSendMessage).toHaveBeenCalledWith(evmMessage);
  });

  it('closes the shared dialog after the last confirmation is removed', async () => {
    jest.mocked(getCurrentDialogItem).mockResolvedValue({
      message: null,
      height: 600,
      visibleRequests: [],
    });
    jest.mocked(getDialogWindowId).mockResolvedValue(10);

    await syncSharedDialogWindow();

    expect(removeWindow).toHaveBeenCalledWith(10);
    expect(createOrUpdateDialog).not.toHaveBeenCalled();
  });
});
