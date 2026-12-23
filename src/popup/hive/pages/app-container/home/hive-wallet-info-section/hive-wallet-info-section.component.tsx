import { Conversion } from '@interfaces/conversion.interface';
import { Screen } from '@interfaces/screen.interface';
import { TokenBalance } from '@interfaces/tokens.interface';
import {
  loadPendingUnstaking,
  loadTokens,
  loadTokensMarket,
  loadUserTokens,
} from '@popup/hive/actions/token.actions';
import { HiveDexTokensComponent } from '@popup/hive/pages/app-container/home/hive-wallet-info-section/hive-dex-tokens/hive-dex-tokens.component';
import { HiveWalletInfoSectionItemComponent } from '@popup/hive/pages/app-container/home/hive-wallet-info-section/hive-wallet-info-section-item/hive-wallet-info-section-item.component';
import TokensUtils from '@popup/hive/utils/tokens.utils';
import { navigateTo } from '@popup/multichain/actions/navigation.actions';
import { HiveChain } from '@popup/multichain/interfaces/chains.interface';
import { RootState } from '@popup/multichain/store';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import FlatList from 'flatlist-react';
import { Asset } from 'hive-keychain-commons';
import React, { useEffect, useRef, useState } from 'react';
import { ConnectedProps, connect } from 'react-redux';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { InputType } from 'src/common-ui/input/input-type.enum';
import InputComponent from 'src/common-ui/input/input.component';
import RotatingLogoComponent from 'src/common-ui/rotating-logo/rotating-logo.component';
import { SVGIcon } from 'src/common-ui/svg-icon/svg-icon.component';
import { fetchConversionRequests } from 'src/popup/hive/actions/conversion.actions';
import ActiveAccountUtils from 'src/popup/hive/utils/active-account.utils';
import FormatUtils from 'src/utils/format.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

import { I18nUtils } from 'src/utils/i18n.utils';

enum LayerTwoTab {
  HIVE_ENGINE = 'hive-engine',
  HIVE_DEX = 'hive-dex',
}

const LAYER_TWO_TABS = [
  { tab: LayerTwoTab.HIVE_DEX, label: 'HiveDEX', icon: SVGIcons.HIVE_DEX },
  {
    tab: LayerTwoTab.HIVE_ENGINE,
    label: 'Hive Engine',
    icon: SVGIcons.HIVE_ENGINE,
  },
];

interface WalletSectionRefsProps {
  walletScrollRef?: React.RefObject<HTMLDivElement>;
}

const WalletInfoSection = ({
  activeAccount,
  currencyLabels,
  globalProperties,
  conversions,
  userTokens,
  market,
  allTokens,
  fetchConversionRequests,
  loadTokensMarket,
  navigateTo,
  loadUserTokens,
  loadTokens,
  loadPendingUnstaking,
  walletScrollRef,
}: PropsFromRedux & WalletSectionRefsProps) => {
  const [delegationAmount, setDelegationAmount] = useState<string | number>(
    '...',
  );

  const [filteredTokenList, setFilteredTokenList] = useState<TokenBalance[]>();
  const [hiddenTokens, setHiddenTokens] = useState<string[]>([]);
  const [tokenFilter, setTokenFilter] = useState('');
  const [showSearchHE, setShowSearchHE] = useState(false);
  const [activeTab, setActiveTab] = useState(LayerTwoTab.HIVE_ENGINE);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadHiddenTokens = async () => {
    setHiddenTokens(
      (await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.HIDDEN_TOKENS,
      )) ?? [],
    );
  };

  useEffect(() => {
    if (activeAccount && !ActiveAccountUtils.isEmpty(activeAccount)) {
      loadHiddenTokens();
      loadTokens();
      loadTokensMarket();
      loadUserTokens(activeAccount.name!);
      loadPendingUnstaking(activeAccount.name!);
      fetchConversionRequests(activeAccount.name!);

      const delegatedVestingShares = parseFloat(
        activeAccount.account.delegated_vesting_shares
          .toString()
          .replace(' VESTS', ''),
      );
      const receivedVestingShares = parseFloat(
        activeAccount.account.received_vesting_shares
          .toString()
          .replace(' VESTS', ''),
      );
      const delegationVestingShares = (
        receivedVestingShares - delegatedVestingShares
      ).toFixed(3);

      const delegation = FormatUtils.toHP(
        delegationVestingShares,
        globalProperties.globals,
      );
      setDelegationAmount(delegation);
    }
    /** Re-run when chain account data arrives (name alone is stable while `account` is still loading). */
  }, [
    activeAccount.name,
    activeAccount.account?.delegated_vesting_shares,
    activeAccount.account?.received_vesting_shares,
    globalProperties.globals,
  ]);

  useEffect(() => {
    if (userTokens.loading) {
      // addToLoadingList('html_popup_loading_tokens_operation');
    } else if (userTokens.list && market.length) {
      // removeFromLoadingList('html_popup_loading_tokens_operation');
      const orderedFiltered = userTokens.list
        .filter((token) => !hiddenTokens.includes(token.symbol))
        .sort(
          (a, b) =>
            TokensUtils.getHiveEngineTokenValue(
              b,
              market,
              undefined,
              allTokens,
            ) -
            TokensUtils.getHiveEngineTokenValue(
              a,
              market,
              undefined,
              allTokens,
            ),
        );
      setFilteredTokenList(orderedFiltered);
    }
  }, [userTokens, market]);

  useEffect(() => {
    const pendingHbdConversions = conversions.filter((conv: Conversion) => {
      return Asset.fromString(conv.amount).symbol === 'HBD';
    });
    if (pendingHbdConversions.length > 0) {
      // setHbdRowInfoContent(
      //   I18nUtils.getMessage('popup_html_pending_conversions', [
      //     pendingHbdConversions.length.toString(),
      //     'HIVE',
      //   ]),
      // );
    }

    const pendingHiveConversions = conversions.filter((conv: Conversion) => {
      return Asset.fromString(conv.amount).symbol === 'HIVE';
    });

    if (pendingHiveConversions.length > 0) {
      // setHiveRowInfoContent(
      //   I18nUtils.getMessage('popup_html_pending_conversions', [
      //     pendingHiveConversions.length.toString(),
      //     'HIVE',
      //   ]),
      // );
    }
  }, [conversions]);

  return (
    <div className="wallet-info-wrapper">
      <div className="wallet-background" />
      <div className="wallet-info-section" ref={walletScrollRef}>
        <HiveWalletInfoSectionItemComponent
          tokenSymbol="HIVE"
          icon={SVGIcons.WALLET_HIVE_LOGO}
          mainValue={activeAccount.account.balance}
          mainValueLabel={currencyLabels.hive}
          subValue={activeAccount.account.savings_balance}
          subValueLabel={I18nUtils.getMessage('popup_html_wallet_savings')}
        />
        <HiveWalletInfoSectionItemComponent
          tokenSymbol="HBD"
          icon={SVGIcons.WALLET_HBD_LOGO}
          mainValue={activeAccount.account.hbd_balance}
          mainValueLabel={currencyLabels.hbd}
          subValue={activeAccount.account.savings_hbd_balance}
          subValueLabel={I18nUtils.getMessage('popup_html_wallet_savings')}
        />
        <HiveWalletInfoSectionItemComponent
          tokenSymbol="HP"
          icon={SVGIcons.WALLET_HP_LOGO}
          mainValue={FormatUtils.toHP(
            activeAccount.account.vesting_shares as string,
            globalProperties.globals,
          )}
          mainValueLabel={currencyLabels.hp}
          subValue={delegationAmount}
          subValueLabel={
            I18nUtils.getMessage('popup_html_delegations').length <= 5
              ? I18nUtils.getMessage('popup_html_delegations')
              : I18nUtils.getMessage('popup_html_delegations').slice(0, 5) +
                '.'
          }
        />
        <div className="hive-engine-separator">
          <div className="layer-two-tabs" role="tablist">
            {LAYER_TWO_TABS.map(({ tab, label, icon }) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                aria-label={label}
                title={label}
                data-testid={`layer-two-tab-${tab}`}
                className={`layer-two-tab ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}>
                <SVGIcon icon={icon} />
                {(activeTab === tab || !showSearchHE) && <span>{label}</span>}
              </button>
            ))}
          </div>
          <div className="line" />

          <InputComponent
            classname={`token-searchbar ${showSearchHE ? '' : 'hide'}`}
            dataTestId="input-filter-box"
            type={InputType.TEXT}
            placeholder="popup_html_search"
            onChange={(e) => {
              setTokenFilter(e);
            }}
            value={tokenFilter}
            rightActionIcon={SVGIcons.WALLET_SEARCH}
            rightActionClicked={() => {
              setShowSearchHE(false);
            }}
            ref={inputRef}
          />

          <SVGIcon
            icon={SVGIcons.WALLET_SEARCH}
            className={`token-search ${!showSearchHE ? '' : 'hide'}`}
            dataTestId="open-tokens-filter"
            onClick={() => {
              setShowSearchHE(true);
              setTimeout(() => {
                inputRef.current?.focus();
              }, 200);
            }}
          />

          {activeTab === LayerTwoTab.HIVE_ENGINE && (
            <SVGIcon
              icon={SVGIcons.WALLET_SETTINGS}
              dataTestId="tokens-settings-icon"
              onClick={() => {
                navigateTo(Screen.TOKENS_FILTER);
              }}
            />
          )}
        </div>
        {activeTab === LayerTwoTab.HIVE_DEX && activeAccount.name && (
          <HiveDexTokensComponent
            key={activeAccount.name}
            username={activeAccount.name}
            tokenFilter={tokenFilter}
          />
        )}
        {activeTab === LayerTwoTab.HIVE_ENGINE &&
          !userTokens.loading &&
          allTokens?.length > 0 &&
          filteredTokenList &&
          filteredTokenList.length > 0 && (
            <>
              <FlatList
                list={filteredTokenList}
                renderItem={(token: TokenBalance) => (
                  <HiveWalletInfoSectionItemComponent
                    key={`token-${token.symbol}-${activeAccount.name}`}
                    tokenSymbol={token.symbol}
                    tokenBalance={token}
                    tokenInfo={allTokens.find((t) => t.symbol === token.symbol)}
                    tokenMarket={market}
                    defaultIcon={SVGIcons.HIVE_ENGINE}
                    addBackground
                    mainValue={token.balance}
                    mainValueLabel={token.symbol}
                  />
                )}
                renderOnScroll
                searchBy="symbol"
                searchTerm={tokenFilter}
                searchCaseInsensitive
              />
            </>
          )}
        {activeTab === LayerTwoTab.HIVE_ENGINE && userTokens.loading && (
          <RotatingLogoComponent />
        )}
        {activeTab === LayerTwoTab.HIVE_ENGINE &&
          !userTokens.loading &&
          filteredTokenList &&
          filteredTokenList.length === 0 && (
            <div className="no-token">
              <SVGIcon icon={SVGIcons.MESSAGE_ERROR} />
              <span className="text">
                {I18nUtils.getMessage('html_tokens_none_available')}
              </span>
            </div>
          )}
      </div>
    </div>
  );
};

const mapStateToProps = (state: RootState) => {
  return {
    activeAccount: state.hive.activeAccount,
    currencyLabels: (state.chain as HiveChain).mainTokens ?? {
      hive: 'HIVE',
      hbd: 'HBD',
      hp: 'HP',
    },
    globalProperties: state.hive.globalProperties,
    delegations: state.hive.delegations,
    conversions: state.hive.conversions,
    userTokens: state.hive.userTokens,
    market: state.hive.tokenMarket,
    allTokens: state.hive.tokens,
  };
};

const connector = connect(mapStateToProps, {
  fetchConversionRequests,
  loadTokensMarket,
  loadUserTokens,
  loadTokens,
  navigateTo,
  loadPendingUnstaking,
});
type PropsFromRedux = ConnectedProps<typeof connector>;

export const HiveWalletInfoSectionComponent = connector(WalletInfoSection);
