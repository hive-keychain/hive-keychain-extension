describe('DocumentIdentityUtils', () => {
  afterEach(() => {
    jest.resetModules();
  });

  it('keeps one stable cryptographic identity in the same isolated context', () => {
    const { DocumentIdentityUtils } = require(
      'src/content-scripts/document-identity.utils'
    );

    const identity = DocumentIdentityUtils.getDocumentIdentity();

    expect(DocumentIdentityUtils.getDocumentIdentity()).toBe(identity);
    expect(identity).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('creates a different identity for a replacement isolated context', () => {
    const identities: string[] = [];

    jest.isolateModules(() => {
      identities.push(
        require('src/content-scripts/document-identity.utils').DocumentIdentityUtils.getDocumentIdentity(),
      );
    });
    jest.isolateModules(() => {
      identities.push(
        require('src/content-scripts/document-identity.utils').DocumentIdentityUtils.getDocumentIdentity(),
      );
    });

    expect(identities[0]).not.toBe(identities[1]);
  });
});
