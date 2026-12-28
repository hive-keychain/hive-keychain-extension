import { HiveDexTokenBalance } from '@interfaces/hive-dex.interface';
import { HiveDexUtils } from '@popup/hive/utils/hive-dex.utils';
import '@testing-library/jest-dom';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import initialStates from 'src/__tests__/utils-for-testing/data/initial-states';
import reactTestingLibrary from 'src/__tests__/utils-for-testing/react-testing-library-render/react-testing-library-render-functions';
import { HiveAppComponent } from 'src/popup/hive/hive-app.component';
import { I18nUtils } from 'src/utils/i18n.utils';

const swap: HiveDexTokenBalance = {
  symbol: 'SWAP',
  name: 'HiveSwap',
  issuer: 'hive-swap.com',
  icon: '',
  precision: 8,
  balance: '12.50000000',
  staked: '3.00000000',
  pendingUnstake: '0',
  delegatedIn: '0',
  delegatedOut: '0',
};
const bubble: HiveDexTokenBalance = {
  ...swap,
  symbol: 'BUBBLE',
  icon: 'https://hivebubbles.fun/token.png',
};

describe('hive-dex-tokens.component tests:\n', () => {
  let getTokenBalances: jest.SpyInstance;

  beforeEach(async () => {
    getTokenBalances = jest
      .spyOn(HiveDexUtils, 'getTokenBalances')
      .mockResolvedValue([swap, bubble]);
    await reactTestingLibrary.renderWithConfiguration(
      <HiveAppComponent />,
      initialStates.iniStateAs.defaultExistent,
    );
  });
  afterEach(() => {
    jest.restoreAllMocks();
    cleanup();
  });

  const openHiveDexTab = async () =>
    userEvent.click(await screen.findByTestId('layer-two-tab-hive-dex'));

  it('shows Hive Engine first and requests nothing from HiveDEX', async () => {
    expect(
      await screen.findByTestId('layer-two-tab-hive-engine'),
    ).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findAllByTestId('token-user-item')).not.toHaveLength(0);
    expect(getTokenBalances).not.toHaveBeenCalled();
  });

  it('replaces the Hive Engine tokens with the HiveDEX tokens', async () => {
    await openHiveDexTab();
    expect(await screen.findByTestId('hive-dex-token-SWAP')).toHaveTextContent(
      'SWAP12.500',
    );
    expect(screen.queryByTestId('token-user-item')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('tokens-settings-icon'),
    ).not.toBeInTheDocument();
  });

  it('shows the details without any operation', async () => {
    await openHiveDexTab();
    await userEvent.click(await screen.findByTestId('hive-dex-token-SWAP'));
    const panel = await screen.findByTestId('hive-dex-detail-panel-SWAP');
    expect(panel).toHaveTextContent('@hive-swap.com');
    expect(panel).toHaveTextContent('3.000');
    expect(within(panel).queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the logo of each token, or its initials without one', async () => {
    await openHiveDexTab();
    const bubbleRow = await screen.findByTestId('hive-dex-token-BUBBLE');
    expect(bubbleRow.querySelector('img')).toHaveAttribute(
      'src',
      'https://images.ecency.com/0x0/https://hivebubbles.fun/token.png',
    );
    const swapRow = screen.getByTestId('hive-dex-token-SWAP');
    expect(swapRow.querySelector('img')).toBeNull();
    expect(swapRow).toHaveTextContent('SWSWAP');
  });

  it('filters the tokens by symbol', async () => {
    await openHiveDexTab();
    await screen.findByTestId('hive-dex-token-SWAP');
    await userEvent.type(screen.getByTestId('input-filter-box'), 'bub');
    expect(screen.getByTestId('hive-dex-token-BUBBLE')).toBeInTheDocument();
    expect(screen.queryByTestId('hive-dex-token-SWAP')).not.toBeInTheDocument();
  });

  it('tells apart an account without tokens and a failed request', async () => {
    getTokenBalances.mockResolvedValueOnce([]);
    await openHiveDexTab();
    expect(await screen.findByTestId('hive-dex-message')).toHaveTextContent(
      I18nUtils.getMessage('html_hivedex_tokens_none_available'),
    );
    getTokenBalances.mockRejectedValueOnce(new Error('no node'));
    await userEvent.click(screen.getByTestId('layer-two-tab-hive-engine'));
    await openHiveDexTab();
    expect(await screen.findByTestId('hive-dex-message')).toHaveTextContent(
      I18nUtils.getMessage('html_hivedex_tokens_error'),
    );
  });
});
