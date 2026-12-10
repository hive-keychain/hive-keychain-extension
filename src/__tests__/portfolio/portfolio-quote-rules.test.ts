import {
  resolvePortfolioQuoteAction,
  resolvePortfolioSwapQuoteRecipient,
} from 'hive-keychain-commons/lib/portfolio/portfolio-rules.utils';

describe('portfolio quote recipient rules', () => {
  it('distinguishes a provisional swap from one addressed to the placeholder', () => {
    const placeholder = '0x0000000000000000000000000000000000000001';
    const preview = resolvePortfolioSwapQuoteRecipient('swap', true, undefined);
    const addressed = resolvePortfolioSwapQuoteRecipient(
      'swap',
      true,
      placeholder,
    );

    expect(preview).toBeNull();
    expect(addressed).toBe(placeholder);
    expect(resolvePortfolioQuoteAction(preview, true)).toBe(
      'validate_recipient',
    );
    expect(resolvePortfolioQuoteAction(preview, false)).toBe(
      'validate_recipient',
    );
    expect(resolvePortfolioQuoteAction(addressed, true)).toBe('execute');
    expect(resolvePortfolioQuoteAction(addressed, false)).toBe('unavailable');
  });

  it('does not make other flows provisional', () => {
    expect(
      resolvePortfolioSwapQuoteRecipient('swap', false, undefined),
    ).toBeUndefined();
    for (const mode of ['buy', 'sell', 'bridge'] as const) {
      expect(
        resolvePortfolioSwapQuoteRecipient(mode, true, undefined),
      ).toBeUndefined();
    }
    expect(resolvePortfolioQuoteAction(undefined, true)).toBe('execute');
    expect(resolvePortfolioQuoteAction(undefined, false)).toBe('unavailable');
  });
});
