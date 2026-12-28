import '@testing-library/jest-dom';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import dataTestIdButton from 'src/__tests__/utils-for-testing/data-testid/data-testid-button';
import dataTestIdIcon from 'src/__tests__/utils-for-testing/data-testid/data-testid-icon';
import accounts from 'src/__tests__/utils-for-testing/data/accounts';
import initialStates from 'src/__tests__/utils-for-testing/data/initial-states';
import mk from 'src/__tests__/utils-for-testing/data/mk';
import reactTestingLibrary from 'src/__tests__/utils-for-testing/react-testing-library-render/react-testing-library-render-functions';
import { Screen } from '@interfaces/screen.interface';
import { HiveAppComponent } from 'src/popup/hive/hive-app.component';
import { getSettingsMainPageMenuItems } from 'src/popup/multichain/pages/settings/settings-main-page-menu-items';
import { SVGIcons } from 'src/common-ui/icons.enum';
import VaultUtils from 'src/utils/vault.utils';

describe('settings-main-page.component tests:\n', () => {
  const menuItems = getSettingsMainPageMenuItems({
    hasEvmAccounts: false,
    hasHiveAccounts: true,
  });
  let store: Awaited<
    ReturnType<typeof reactTestingLibrary.renderWithConfiguration>
  >;

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.resetModules();
    cleanup();
  });
  beforeEach(async () => {
    store = await reactTestingLibrary.renderWithConfiguration(
      <HiveAppComponent />,
      initialStates.iniStateAs.defaultExistent,
      {
        app: {
          accountsRelated: {
            AccountUtils: {
              getAccountsFromLocalStorage: accounts.twoAccounts,
            },
          },
        },
      },
    );
    await act(async () => {
      await userEvent.click(screen.getByTestId(dataTestIdButton.menu));
    });
  });
  it('Must show all menu items', () => {
    const navigableMenuItems = menuItems.filter((item) => item.nextScreen);

    for (let i = 0; i < navigableMenuItems.length; i++) {
      expect(
        screen.getByTestId(
          dataTestIdButton.menuPreFix + navigableMenuItems[i].icon,
        ),
      ).toBeInTheDocument();
    }

    expect(
      screen.getByTestId(
        dataTestIdButton.menuPreFix + SVGIcons.MENU_USER_PREFERENCES_THEME,
      ),
    ).toBeInTheDocument();
  });
  it('Must open each menu item', async () => {
    const pageItems = menuItems.filter((item) => item.nextScreen);
    for (let i = 0; i < pageItems.length; i++) {
      await act(async () => {
        await userEvent.click(
          screen.getByTestId(
            dataTestIdButton.menuPreFix + pageItems[i].icon,
          ),
        );
      });
      const pageTestId =
        pageItems[i].nextScreen === Screen.SETTINGS_PREFERENCES_AND_DISPLAY
          ? 'settings-preferences-display-content-page'
          : `${pageItems[i].nextScreen}-page`;
      expect(screen.getByTestId(pageTestId)).toBeInTheDocument();
      await act(async () => {
        await userEvent.click(screen.getByTestId(dataTestIdIcon.arrowBack));
      });
    }
  });
  it('Must open a new window when clicking PeakD link', async () => {
    const spy = jest.spyOn(chrome.tabs, 'create');
    await act(async () => {
      await userEvent.click(
        document.querySelector(
          '.link-panel .network-icon',
        ) as HTMLElement,
      );
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('locks the wallet and leaves settings after logout', async () => {
    jest.spyOn(VaultUtils, 'removeFromVault').mockResolvedValue(true);

    await act(async () => {
      await userEvent.click(screen.getByTestId('log-out-button'));
    });

    await waitFor(() => {
      expect(store.getState().mk).toBe('');
      expect(store.getState().hive.accounts).toEqual([]);
      expect(store.getState().hive.activeAccount.keys).toEqual({});
      expect(store.getState().evm.accounts).toEqual([]);
      expect(store.getState().navigation.stack[0]?.currentPage).toBe(
        Screen.SIGN_IN_PAGE,
      );
    });
  });

  it('keeps the session and reports an error when logout cannot lock', async () => {
    const stackLength = store.getState().navigation.stack.length;
    jest
      .spyOn(VaultUtils, 'removeFromVault')
      .mockRejectedValue(new Error('Unable to lock the wallet'));

    await act(async () => {
      await userEvent.click(screen.getByTestId('log-out-button'));
    });

    await waitFor(() => {
      expect(store.getState().message.key).toBe('popup_html_unable_to_lock');
    });
    expect(store.getState().mk).toBe(mk.user.one);
    expect(store.getState().hive.accounts.length).toBeGreaterThan(0);
    expect(store.getState().navigation.stack).toHaveLength(stackLength);
    expect(screen.getByTestId('log-out-button')).toBeInTheDocument();
  });
});
