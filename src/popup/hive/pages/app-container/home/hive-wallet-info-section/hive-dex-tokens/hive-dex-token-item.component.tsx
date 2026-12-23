import { HiveDexTokenBalance } from '@interfaces/hive-dex.interface';
import { HiveDexUtils } from '@popup/hive/utils/hive-dex.utils';
import { RootState } from '@popup/multichain/store';
import ImageUtils from 'hive-keychain-commons/lib/utils/images.utils';
import React, { useState } from 'react';
import { ConnectedProps, connect } from 'react-redux';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { PreloadedImage } from 'src/common-ui/preloaded-image/preloaded-image.component';
import { Separator } from 'src/common-ui/separator/separator.component';
import { WalletTokenDetailPanel } from 'src/common-ui/wallet-token-detail-panel/wallet-token-detail-panel.component';
import { WalletTokenHoldings } from 'src/common-ui/wallet-token-holdings/wallet-token-holdings.component';
import { WalletTokenHoldingsUtils } from 'src/common-ui/wallet-token-holdings/wallet-token-holdings.utils';
import FormatUtils from 'src/utils/format.utils';
import { I18nUtils } from 'src/utils/i18n.utils';

interface Props {
  token: HiveDexTokenBalance;
}

/** Read-only: HiveDEX tokens are not Hive Engine tokens, so none of the Hive Engine operations apply to them. */
const HiveDexTokenItem = ({ token, hive }: PropsFromRedux & Props) => {
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const detailsId = `hive-dex-details-${token.symbol}`;
  const unitPriceUsd =
    token.priceInHive !== undefined && hive?.usd !== undefined
      ? token.priceInHive * hive.usd
      : undefined;
  const totalValueUsd = WalletTokenHoldingsUtils.formatWalletTokenHoldingUsd(
    HiveDexUtils.getTotalAmount(token),
    unitPriceUsd,
  );

  const formatAmount = (amount: string) =>
    FormatUtils.trimUselessZero(parseFloat(amount), token.precision);
  const isNotZero = (amount: string) => parseFloat(amount) > 0;

  const details = [
    { label: 'html_tokens_issuer', value: `@${token.issuer}` },
    ...(totalValueUsd ? [{ label: 'token_value', value: totalValueUsd }] : []),
    { label: 'liquid_balance', value: formatAmount(token.balance) },
    ...[
      { label: 'popup_html_token_staking', amount: token.staked },
      {
        label: 'popup_html_token_pending_unstake',
        amount: token.pendingUnstake,
      },
      { label: 'popup_html_token_delegation_in', amount: token.delegatedIn },
      { label: 'popup_html_token_delegation_out', amount: token.delegatedOut },
    ]
      .filter(({ amount }) => isNotZero(amount))
      .map(({ label, amount }) => ({ label, value: formatAmount(amount) })),
  ];

  const tokenIcon = (
    <PreloadedImage
      src={token.icon ? ImageUtils.getImmutableImage(token.icon) : ''}
      className="currency-icon"
      addBackground
      symbol={token.symbol}
      useDefaultSVG={SVGIcons.HIVE_DEX}
    />
  );

  return (
    <div className={`wallet-info-row ${isPanelOpen ? 'opened' : ''}`}>
      <div className="information-panel-hive">
        <button
          type="button"
          data-testid={`hive-dex-token-${token.symbol}`}
          className="wallet-info-disclosure"
          aria-expanded={isPanelOpen}
          aria-haspopup="dialog"
          aria-controls={isPanelOpen ? detailsId : undefined}
          onClick={() => setIsPanelOpen(true)}>
          {tokenIcon}
          <div className="main-value-label">{token.symbol}</div>
          <div className="value">
            <div className="main-value">
              {FormatUtils.formatCurrencyValue(token.balance)}
            </div>
          </div>
        </button>
      </div>
      <WalletTokenDetailPanel
        isOpen={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        title={token.name}
        titleId={detailsId}
        compact
        dataTestId={`hive-dex-detail-panel-${token.symbol}`}
        logo={tokenIcon}>
        <div className="wallet-info-details">
          <WalletTokenHoldings
            symbol={token.symbol}
            amount={FormatUtils.formatCurrencyValue(token.balance)}
            usdValue={WalletTokenHoldingsUtils.formatWalletTokenHoldingUsd(
              parseFloat(token.balance),
              unitPriceUsd,
            )}
          />
          <div className="token-info-panel">
            {details.map(({ label, value }, index) => (
              <React.Fragment key={label}>
                {index > 0 && <Separator type="horizontal" />}
                <div className="token-info-row">
                  <div className="label">{I18nUtils.getMessage(label)}</div>
                  <div className="value">{value}</div>
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      </WalletTokenDetailPanel>
    </div>
  );
};

const mapStateToProps = (state: RootState) => {
  return { hive: state.hive.currencyPrices.hive };
};

const connector = connect(mapStateToProps);
type PropsFromRedux = ConnectedProps<typeof connector>;

export const HiveDexTokenItemComponent = connector(HiveDexTokenItem);
