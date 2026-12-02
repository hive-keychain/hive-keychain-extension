import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';

const source = {
  tab: 7,
  frameId: 2,
  documentId: 'native-document',
  documentIdentity: 'isolated-document',
  origin: 'https://example.com',
};

const message = {
  command: BackgroundCommand.SEND_EVM_RESPONSE,
  value: { requestId: 1, result: 'confidential' },
};

describe('DocumentResponseUtils', () => {
  const previousIsFirefox = process.env.IS_FIREFOX;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.IS_FIREFOX = previousIsFirefox;
  });

  it('targets the original native Chromium document and adds isolated identity', async () => {
    delete process.env.IS_FIREFOX;
    const sendMessage = jest
      .spyOn(chrome.tabs, 'sendMessage')
      .mockResolvedValue(undefined);

    await expect(DocumentResponseUtils.send(source, message)).resolves.toBe(
      true,
    );
    expect(sendMessage).toHaveBeenCalledWith(
      source.tab,
      { ...message, documentIdentity: source.documentIdentity },
      { frameId: source.frameId, documentId: source.documentId },
    );
  });

  it('uses frame targeting on Firefox while preserving isolated identity', async () => {
    process.env.IS_FIREFOX = 'true';
    const sendMessage = jest
      .spyOn(chrome.tabs, 'sendMessage')
      .mockResolvedValue(undefined);

    await DocumentResponseUtils.send(source, message);

    expect(sendMessage).toHaveBeenCalledWith(
      source.tab,
      { ...message, documentIdentity: source.documentIdentity },
      { frameId: source.frameId },
    );
  });

  it('refuses legacy responses without isolated recipient identity', async () => {
    const sendMessage = jest.spyOn(chrome.tabs, 'sendMessage');

    await expect(
      DocumentResponseUtils.send(
        { ...source, documentIdentity: undefined },
        message,
      ),
    ).resolves.toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('does not retry failed document delivery with weaker targeting', async () => {
    const sendMessage = jest
      .spyOn(chrome.tabs, 'sendMessage')
      .mockRejectedValue(new Error('Receiving end does not exist'));

    await expect(DocumentResponseUtils.send(source, message)).resolves.toBe(
      false,
    );
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});
