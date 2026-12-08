import { Screen } from '@interfaces/screen.interface';
import { MultichainScreen } from '@popup/multichain/reference-data/multichain-screen.enum';
import { ExtensionPageUtils } from '@popup/multichain/utils/extension-page.utils';
import type { PortfolioSwapIncomingToken } from 'hive-keychain-commons/lib/portfolio/swap-shortcut.utils';
import { createSwapShortcutUtils } from 'hive-keychain-commons/lib/portfolio/swap-shortcut.utils';

export type { PortfolioSwapIncomingToken } from 'hive-keychain-commons/lib/portfolio/swap-shortcut.utils';

const {
  buildSwapIncomingTokenParams,
  clearSwapIncomingTokenParams,
  readSwapIncomingToken,
} = createSwapShortcutUtils(URLSearchParams);

const PORTFOLIO_HASH = '#portfolio';
const PORTFOLIO_BUY_HASH = '#buy';
const PORTFOLIO_SWAP_HASH = '#swap';
const PORTFOLIO_PATH = 'portfolio.html';

const parseHash = (hash: string): Screen | undefined =>
  hash === PORTFOLIO_HASH ? MultichainScreen.PORTFOLIO_PAGE : undefined;

const clearHash = () => {
  window.history.replaceState(
    null,
    document.title,
    window.location.pathname + window.location.search,
  );
};

const open = (): void => {
  ExtensionPageUtils.openInTab(PORTFOLIO_PATH);
};

const openBuy = (): void => {
  ExtensionPageUtils.openInTab(`${PORTFOLIO_PATH}${PORTFOLIO_BUY_HASH}`);
};

const openSwap = (incomingToken?: PortfolioSwapIncomingToken): void => {
  const query = buildSwapIncomingTokenParams(incomingToken).toString();
  ExtensionPageUtils.openInTab(
    `${PORTFOLIO_PATH}${query ? `?${query}` : ''}${PORTFOLIO_SWAP_HASH}`,
  );
};

const clearSwapIncomingTokenQuery = (): void => {
  const params = clearSwapIncomingTokenParams(window.location.search);
  const query = params.toString();
  window.history.replaceState(
    null,
    document.title,
    `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
  );
};

export const PortfolioRouteUtils = {
  PORTFOLIO_HASH,
  PORTFOLIO_BUY_HASH,
  PORTFOLIO_SWAP_HASH,
  PORTFOLIO_PATH,
  clearHash,
  open,
  openBuy,
  openSwap,
  parseHash,
  readSwapIncomingToken,
  clearSwapIncomingTokenQuery,
};
