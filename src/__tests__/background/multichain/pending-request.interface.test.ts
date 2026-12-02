import { isPendingRequestSourceMatch } from '@background/multichain/pending-request.interface';

const source = {
  tab: 7,
  frameId: 2,
  documentId: 'native-document-a',
  documentIdentity: 'isolated-document-a',
  origin: 'https://example.com',
};

describe('pending request source matching', () => {
  it('matches the complete original document source', () => {
    expect(isPendingRequestSourceMatch(source, { ...source })).toBe(true);
  });

  it('rejects same-origin document replacement without native cleanup', () => {
    expect(
      isPendingRequestSourceMatch(
        { ...source, documentId: undefined },
        {
          ...source,
          documentId: undefined,
          documentIdentity: 'isolated-document-b',
        },
      ),
    ).toBe(false);
  });

  it('rejects cross-origin replacement', () => {
    expect(
      isPendingRequestSourceMatch(source, {
        ...source,
        origin: 'https://replacement.example',
        documentIdentity: 'isolated-document-b',
      }),
    ).toBe(false);
  });

  it('rejects frame replacement', () => {
    expect(
      isPendingRequestSourceMatch(source, {
        ...source,
        frameId: 3,
        documentIdentity: 'isolated-document-b',
      }),
    ).toBe(false);
  });
});
