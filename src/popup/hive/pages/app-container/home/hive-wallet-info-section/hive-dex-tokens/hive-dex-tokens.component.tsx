import { HiveDexTokenBalance } from '@interfaces/hive-dex.interface';
import { HiveDexTokenItemComponent } from '@popup/hive/pages/app-container/home/hive-wallet-info-section/hive-dex-tokens/hive-dex-token-item.component';
import { HiveDexUtils } from '@popup/hive/utils/hive-dex.utils';
import React, { useEffect, useState } from 'react';
import { SVGIcons } from 'src/common-ui/icons.enum';
import RotatingLogoComponent from 'src/common-ui/rotating-logo/rotating-logo.component';
import { SVGIcon } from 'src/common-ui/svg-icon/svg-icon.component';
import { I18nUtils } from 'src/utils/i18n.utils';

interface Props {
  username: string;
  tokenFilter: string;
}

export const HiveDexTokensComponent = ({ username, tokenFilter }: Props) => {
  const [tokens, setTokens] = useState<HiveDexTokenBalance[]>();
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadTokens = async () => {
      try {
        const tokenBalances = await HiveDexUtils.getTokenBalances(username);
        if (!cancelled) setTokens(tokenBalances);
      } catch {
        if (!cancelled) setHasError(true);
      }
    };

    void loadTokens();
    return () => {
      cancelled = true;
    };
  }, [username]);

  if (hasError || tokens?.length === 0) {
    return (
      <div className="no-token" data-testid="hive-dex-message">
        <SVGIcon icon={SVGIcons.MESSAGE_ERROR} />
        <span className="text">
          {I18nUtils.getMessage(
            hasError
              ? 'html_hivedex_tokens_error'
              : 'html_hivedex_tokens_none_available',
          )}
        </span>
      </div>
    );
  }

  if (!tokens) return <RotatingLogoComponent />;

  return (
    <>
      {tokens
        .filter((token) =>
          token.symbol.toLowerCase().includes(tokenFilter.trim().toLowerCase()),
        )
        .map((token) => (
          <HiveDexTokenItemComponent key={token.symbol} token={token} />
        ))}
    </>
  );
};
