import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { DocumentIdentityUtils } from 'src/content-scripts/document-identity.utils';
import { sendResponse } from 'src/content-scripts/hive/web-interface/response.logic';

jest.mock('src/content-scripts/hive/web-interface/response.logic', () => ({
  sendIncompleteDataResponse: jest.fn(),
  sendRequestToBackground: jest.fn(),
  sendResponse: jest.fn(),
}));

import 'src/content-scripts/hive/web-interface';

describe('Hive isolated content-script response routing', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('forwards only a response addressed to the current isolated document', () => {
    const response = {
      success: true,
      result: 'confidential',
      data: { originalRequest: 'private' },
    };

    (chrome.runtime.onMessage as any).callListeners({
      command: DialogCommand.ANSWER_REQUEST,
      documentIdentity: DocumentIdentityUtils.getDocumentIdentity(),
      msg: response,
    });
    (chrome.runtime.onMessage as any).callListeners({
      command: DialogCommand.ANSWER_REQUEST,
      documentIdentity: 'replacement-document',
      msg: response,
    });
    (chrome.runtime.onMessage as any).callListeners({
      command: DialogCommand.ANSWER_REQUEST,
      msg: response,
    });

    expect(sendResponse).toHaveBeenCalledTimes(1);
    expect(sendResponse).toHaveBeenCalledWith(response);
  });
});
