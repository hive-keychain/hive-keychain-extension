import type {
  AccountUpdateOperation,
  Authority,
  ClaimAccountOperation,
  DynamicGlobalProperties,
  ExtendedAccount,
} from '@hiveio/dhive/lib/index-browser';
import { CurrencyPrices } from '@interfaces/bittrex.interface';
import {
  ExportedAccountsV2,
  ExportedSettings,
} from '@interfaces/exported-accounts.interface';
import { HiveInternalMarketLockedInOrders } from '@interfaces/hive-market.interface';
import { Token, TokenBalance, TokenMarket } from '@interfaces/tokens.interface';
import { StoredEvmAccountSource } from '@popup/evm/interfaces/wallet.interface';
import { AccountValueType } from '@reference-data/account-value-type.enum';
import { EXPORTABLE_SETTINGS_KEYS } from '@reference-data/exportable-settings.list';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { isWif } from 'hive-keychain-commons';
import { getHiveHoldingsUsd } from 'hive-keychain-commons/lib/hive/hive-valuation.utils';
import Config from 'src/config';
import { Accounts } from 'src/interfaces/accounts.interface';
import { ActiveAccount, RC } from 'src/interfaces/active-account.interface';
import {
  Key,
  Keys,
  KeyType,
  TransactionOptions,
} from 'src/interfaces/keys.interface';
import { LocalAccount } from 'src/interfaces/local-account.interface';
import { KeychainError } from 'src/keychain-error';
import EncryptUtils from 'src/popup/hive/utils/encrypt.utils';
import { HiveTxUtils } from 'src/popup/hive/utils/hive-tx.utils';
import { KeysUtils } from 'src/popup/hive/utils/keys.utils';
import { LocalStorageKeyEnum } from 'src/reference-data/local-storage-key.enum';
import FormatUtils from 'src/utils/format.utils';
import KeychainExportFileUtils from 'src/utils/keychain-export-file.utils';
import { LedgerUtils } from 'src/utils/ledger.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import { PortfolioUtils } from 'src/utils/porfolio.utils';
import VaultUtils from 'src/utils/vault.utils';

export enum AccountErrorMessages {
  INCORRECT_KEY = 'popup_accounts_incorrect_key',
  INCORRECT_USER = 'popup_accounts_incorrect_user',
  MISSING_FIELDS = 'popup_accounts_fill',
  ALREADY_REGISTERED = 'popup_accounts_already_registered',
  PASSWORD_IS_PUBLIC_KEY = 'popup_account_password_is_public_key',
}

const getKeys = async (username: string, password: string) => {
  const hiveAccounts = await AccountUtils.getAccount(username);
  if (hiveAccounts.length === 0) {
    throw new Error(AccountErrorMessages.INCORRECT_USER);
  }
  const activeInfo = hiveAccounts[0].active;
  const postingInfo = hiveAccounts[0].posting;
  const memoKey = hiveAccounts[0].memo_key;

  if (isWif(password)) {
    let matchingKeys: Keys = {};
    const pubUnknown = KeysUtils.getPublicKeyFromPrivateKeyString(password);
    if (pubUnknown === memoKey) {
      matchingKeys = {
        ...matchingKeys,
        memo: password,
        memoPubkey: memoKey,
      };
    }
    if (KeysUtils.getPubkeyWeight(pubUnknown, postingInfo)) {
      matchingKeys = {
        ...matchingKeys,
        posting: password,
        postingPubkey: pubUnknown,
      };
    }
    if (KeysUtils.getPubkeyWeight(pubUnknown, activeInfo)) {
      matchingKeys = {
        ...matchingKeys,
        active: password,
        activePubkey: pubUnknown,
      };
    }
    return matchingKeys;
  }

  const keys = KeysUtils.derivateFromMasterPassword(
    username,
    password,
    hiveAccounts[0],
  );

  if (!keys) {
    throw new Error(AccountErrorMessages.INCORRECT_KEY);
  }
  return keys;
};

const verifyAccount = async (
  username: string,
  password: string,
  existingAccounts: LocalAccount[],
): Promise<Keys | null> => {
  if (password.startsWith('STM')) {
    throw new Error(AccountErrorMessages.PASSWORD_IS_PUBLIC_KEY);
  }

  if (username.length === 0 || password.length === 0) {
    throw new Error(AccountErrorMessages.MISSING_FIELDS);
  }
  if (isAccountNameAlreadyExisting(existingAccounts, username)) {
    throw new Error(AccountErrorMessages.ALREADY_REGISTERED);
  }

  const keys = await getKeys(username, password);
  if (!keys || KeysUtils.keysCount(keys) === 0) {
    throw new Error(AccountErrorMessages.INCORRECT_KEY);
  }
  return keys;
};
/* istanbul ignore next */
const saveAccounts = async (localAccounts: LocalAccount[], mk: string) => {
  const accounts: Accounts = { list: localAccounts };
  const encyptedAccounts = await AccountUtils.encryptAccounts(accounts, mk);
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.ACCOUNTS,
    encyptedAccounts,
  );

  const { default: AccountSelectorOrderUtils } = await import(
    '@popup/multichain/utils/account-selector-order.utils'
  );
  const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
  const evmVisibleAccounts = (
    await EvmWalletUtils.rebuildAccountsFromLocalStorage(mk)
  ).filter((account) => !account.hide);
  await AccountSelectorOrderUtils.syncDisplayOrderWithAccounts(
    mk,
    localAccounts,
    evmVisibleAccounts,
  );
};

const getAccountFromLocalStorage = async (
  username: string,
): Promise<LocalAccount | undefined> => {
  const mk = await VaultUtils.getValueFromVault(VaultKey.__MK);
  const accounts = await getAccountsFromLocalStorage(mk);
  return accounts.find((acc) => acc.name === username);
};

/* istanbul ignore next */
const getAccountsFromLocalStorage = async (
  mk: string,
): Promise<LocalAccount[]> => {
  const encryptedAccounts = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.ACCOUNTS,
  );
  const accounts = await EncryptUtils.decryptToJson(encryptedAccounts, mk);
  if (
    accounts &&
    encryptedAccounts &&
    !EncryptUtils.isEncryptedJsonV2(encryptedAccounts)
  ) {
    await LocalStorageUtils.saveValueInLocalStorage(
      LocalStorageKeyEnum.ACCOUNTS,
      await EncryptUtils.encryptJson({ list: accounts.list }, mk),
    );
  }
  return accounts?.list.filter(
    (e: LocalAccount) => e.name.length,
  ) as LocalAccount[];
};

const isAccountNameAlreadyExisting = (
  existingAccounts: LocalAccount[],
  accountName: string,
): boolean => {
  if (!existingAccounts || existingAccounts.length === 0) {
    return false;
  }
  return existingAccounts.some(
    (account: LocalAccount) => account.name === accountName,
  );
};
/* istanbul ignore next */
const encryptAccounts = async (accounts: Accounts, mk: string) => {
  return await EncryptUtils.encryptJson(accounts, mk);
};

const hasStoredAccounts = async () => {
  return (
    (await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.ACCOUNTS,
    )) !== undefined
  );
};

const addAuthorizedKey = async (
  activeAccount: ActiveAccount,
  authorizedAccountName: string,
  existingAccounts: LocalAccount[],
  mk: string,
  keyType: string,
) => {
  let authorizedAccount = existingAccounts.find(
    (account: LocalAccount) => account.name === authorizedAccountName,
  );

  let localActiveAccount = existingAccounts.find(
    (account: LocalAccount) => account.name === activeAccount.name,
  );

  if (!authorizedAccount || !localActiveAccount) return; // check error

  localActiveAccount.keys[keyType.toLowerCase() as keyof Keys] =
    authorizedAccount.keys[keyType.toLowerCase() as keyof Keys];
  localActiveAccount.keys[
    `${keyType.toLowerCase()}Pubkey` as keyof Keys
  ] = `@${authorizedAccountName}`;

  return await AccountUtils.saveAccounts(existingAccounts, mk);
};

const addAuthorizedAccount = async (
  username: string,
  authorizedAccount: string,
  existingAccounts: LocalAccount[],
): Promise<Keys | null> => {
  let localAuthorizedAccount: LocalAccount;

  if (username === '' || authorizedAccount === '') {
    throw new KeychainError('popup_accounts_fill', []);
  }

  if (
    !existingAccounts
      .map((localAccount: LocalAccount) => localAccount.name)
      .includes(authorizedAccount)
  ) {
    throw new KeychainError('popup_no_auth_account', [authorizedAccount]);
  } else {
    localAuthorizedAccount = existingAccounts.find(
      (localAccount: LocalAccount) => localAccount.name === authorizedAccount,
    )!;
  }

  if (
    existingAccounts
      .map((localAccount: LocalAccount) => localAccount.name)
      .includes(username)
  ) {
    throw new KeychainError('popup_accounts_already_registered', []);
  }

  const hiveAccounts = await AccountUtils.getAccount(username);
  if (!hiveAccounts || hiveAccounts.length === 0) {
    throw new KeychainError('popup_accounts_incorrect_user', []);
  }
  let hiveAccount = hiveAccounts[0];

  const activeKeyInfo = hiveAccount.active;
  const postingKeyInfo = hiveAccount.posting;

  let keys: Keys = {};

  const activeAuth = activeKeyInfo.account_auths.find(
    (accountAuth) => accountAuth[0] === authorizedAccount,
  );
  const postingAuth = postingKeyInfo.account_auths.find(
    (accountAuth) => accountAuth[0] === authorizedAccount,
  );
  if (!activeAuth && !postingAuth) {
    throw new KeychainError('popup_accounts_no_auth', [
      authorizedAccount,
      username,
    ]);
  }

  if (activeAuth) {
    keys.active = localAuthorizedAccount.keys.active;
    keys.activePubkey = `@${authorizedAccount}`;
  }
  if (postingAuth) {
    keys.posting = localAuthorizedAccount.keys.posting;
    keys.postingPubkey = `@${authorizedAccount}`;
  }

  return keys;
};

const addKey = async (
  activeAccount: ActiveAccount,
  accounts: LocalAccount[],
  privateKey: string,
  keyType: KeyType,
  mk: string,
) => {
  if (privateKey.length === 0 || privateKey.trim().length === 0) {
    throw new Error(AccountErrorMessages.MISSING_FIELDS);
  }

  if (privateKey.startsWith('STM')) {
    throw new Error(AccountErrorMessages.PASSWORD_IS_PUBLIC_KEY);
  }
  const keys = await AccountUtils.getKeys(activeAccount.name!, privateKey);
  let account = accounts.find(
    (account: LocalAccount) => account.name === activeAccount.name,
  );
  if (keys && account) {
    switch (keyType) {
      case KeyType.ACTIVE:
        if (!keys.active) {
          throw new Error('popup_html_wrong_key_active');
        }
        account.keys.active = keys.active;
        account.keys.activePubkey = keys.activePubkey;
        break;
      case KeyType.POSTING:
        if (!keys.posting) {
          throw new Error('popup_html_wrong_key_posting');
        }
        account.keys.posting = keys.posting;
        account.keys.postingPubkey = keys.postingPubkey;
        break;
      case KeyType.MEMO:
        if (!keys.memo) {
          throw new Error('popup_html_wrong_key_memo');
        }
        account.keys.memo = keys.memo;
        account.keys.memoPubkey = keys.memoPubkey;
        break;
    }

    AccountUtils.saveAccounts(accounts, mk);
    return accounts;
  }
};

const deleteKey = (
  keyType: KeyType,
  accounts: LocalAccount[],
  activeAccount: ActiveAccount,
  mk: string,
): LocalAccount[] => {
  const account = accounts.find(
    (account: LocalAccount) => account.name === activeAccount.name,
  );

  if (KeysUtils.keysCount(account?.keys!) > 2) {
    switch (keyType) {
      case KeyType.ACTIVE:
        delete account?.keys.active;
        delete account?.keys.activePubkey;
        break;
      case KeyType.POSTING:
        delete account?.keys.posting;
        delete account?.keys.postingPubkey;
        break;
      case KeyType.MEMO:
        delete account?.keys.memo;
        delete account?.keys.memoPubkey;
        break;
    }
    AccountUtils.saveAccounts(accounts, mk);
    return accounts;
  } else {
    Logger.error('Cannot delete the last key');
    return accounts;
  }
};

const deleteAccount = (
  accountName: string,
  accounts: LocalAccount[],
): LocalAccount[] => {
  return accounts.filter(
    (account: LocalAccount) => account.name !== accountName,
  );
};

const accountUsesAuthorizedAccount = (
  account: LocalAccount,
  authorizedAccountName: string,
) => {
  const authorizedAccountRef = `@${authorizedAccountName}`;
  return [
    account.keys.activePubkey,
    account.keys.memoPubkey,
    account.keys.postingPubkey,
  ].includes(authorizedAccountRef);
};

const removeAuthorizedAccountReferences = (
  account: LocalAccount,
  authorizedAccountName: string,
): LocalAccount | undefined => {
  const authorizedAccountRef = `@${authorizedAccountName}`;
  const keys = { ...account.keys };

  if (keys.activePubkey === authorizedAccountRef) {
    delete keys.active;
    delete keys.activePubkey;
  }
  if (keys.postingPubkey === authorizedAccountRef) {
    delete keys.posting;
    delete keys.postingPubkey;
  }
  if (keys.memoPubkey === authorizedAccountRef) {
    delete keys.memo;
    delete keys.memoPubkey;
  }

  if (Object.keys(keys).length === 0) {
    return undefined;
  }

  return { ...account, keys };
};

const getAccountsAfterAccountRemoval = (
  accountName: string,
  accounts: LocalAccount[],
): LocalAccount[] => {
  const hasAuthorizedAccountLinked = accounts.some((account) =>
    accountUsesAuthorizedAccount(account, accountName),
  );
  const accountsAfterRemoval = deleteAccount(accountName, accounts);

  if (!hasAuthorizedAccountLinked) {
    return accountsAfterRemoval;
  }

  return accountsAfterRemoval.flatMap((account) => {
    const accountWithoutAuthorizedReference = removeAuthorizedAccountReferences(
      account,
      accountName,
    );
    return accountWithoutAuthorizedReference
      ? [accountWithoutAuthorizedReference]
      : [];
  });
};

const isAccountListIdentical = (
  a: LocalAccount[],
  b: LocalAccount[],
): boolean => {
  return JSON.stringify(a) === JSON.stringify(b);
};
/* istanbul ignore next */
const downloadMultichainAccounts = async (
  hiveAccounts: LocalAccount[],
  evmAccounts: StoredEvmAccountSource[],
  mk: string,
) => {
  const settings: ExportedSettings =
    await LocalStorageUtils.getMultipleValueFromLocalStorage(
      EXPORTABLE_SETTINGS_KEYS,
    );
  const exportedAccounts: ExportedAccountsV2 = {
    v: 2,
    hiveAccounts,
    evmAccounts,
    settings,
  };
  const data = new Blob(
    [await EncryptUtils.encryptJson(exportedAccounts, mk)],
    {
      type: 'text/plain',
    },
  );
  const url = window.URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = KeychainExportFileUtils.getKeychainExportFileName();
  a.click();
};

const downloadAccounts = async (acc: LocalAccount[], mk: string) => {
  const { EvmWalletUtils } = await import('@popup/evm/utils/wallet.utils');
  const evmAccounts = await EvmWalletUtils.getAccountsFromLocalStorage(mk);
  await downloadMultichainAccounts(acc, evmAccounts, mk);
};

const getAccountValue = (
  {
    hbd_balance,
    balance,
    vesting_shares,
    savings_balance,
    savings_hbd_balance,
    name,
  }: ExtendedAccount,
  prices: CurrencyPrices,
  props: DynamicGlobalProperties,
  tokensBalance: TokenBalance[],
  tokensMarket: TokenMarket[],
  accountValueType: AccountValueType,
  tokens: Token[],
  hiveMarketLockedOpenOrdersValues: HiveInternalMarketLockedInOrders,
  hiddenTokensList: string[],
) => {
  if (accountValueType === AccountValueType.HIDDEN) return '⁎ ⁎ ⁎';
  if (!prices.hive_dollar?.usd || !prices.hive?.usd) return 0;
  const userLayerTwoPortfolio = PortfolioUtils.generateUserLayerTwoPortolio(
    {
      username: name,
      tokensBalance: tokensBalance,
    },
    prices,
    tokensMarket,
    tokens,
    hiddenTokensList,
  );
  const layerTwoTokensTotalValue = userLayerTwoPortfolio.reduce(
    (acc, curr) => acc + curr.usdValue,
    0,
  );
  const dollarValue = getHiveHoldingsUsd({
    hive: parseFloat(balance as string),
    hbd: parseFloat(hbd_balance as string),
    savingsHive: parseFloat(savings_balance as string),
    savingsHbd: parseFloat(savings_hbd_balance as string),
    hivePower: FormatUtils.toHP(vesting_shares as string, props),
    layerTwoUsd: layerTwoTokensTotalValue,
    lockedHive: hiveMarketLockedOpenOrdersValues.hive,
    lockedHbd: hiveMarketLockedOpenOrdersValues.hbd,
    hiveUsd: prices.hive.usd,
    hbdUsd: prices.hive_dollar.usd,
  });
  if (dollarValue == null) return 0;
  const value =
    accountValueType === AccountValueType.DOLLARS
      ? dollarValue
      : dollarValue / prices.hive.usd;
  return FormatUtils.withCommas(value.toString());
};
/* istanbul ignore next */
const getPublicMemo = async (username: string): Promise<string> => {
  const extendedAccounts = await AccountUtils.getAccount(username);
  return extendedAccounts[0].memo_key;
};

const getPowerDown = (
  account: ExtendedAccount,
  globalProperties: DynamicGlobalProperties,
) => {
  const totalSteem = Number(
    globalProperties.total_vesting_fund_hive.toString().split(' ')[0],
  );
  const totalVests = Number(
    globalProperties.total_vesting_shares.toString().split(' ')[0],
  );

  const withdrawn = (
    ((Number(account.withdrawn) / totalVests) * totalSteem) /
    1000000
  ).toFixed(0);

  const total_withdrawing = (
    ((Number(account.to_withdraw) / totalVests) * totalSteem) /
    1000000
  ).toFixed(0);
  const next_vesting_withdrawal = account.next_vesting_withdrawal;
  return [withdrawn, total_withdrawing, next_vesting_withdrawal];
};

const doesAccountExist = async (username: string) => {
  return (await AccountUtils.getAccount(username)).length > 0;
};
/* istanbul ignore next */
const getExtendedAccount = async (
  username: string,
): Promise<ExtendedAccount> => {
  return (await AccountUtils.getExtendedAccounts([username]))[0];
};

const getExtendedAccounts = async (
  usernames: string[],
): Promise<ExtendedAccount[]> => {
  return await HiveTxUtils.getData('condenser_api.get_accounts', [usernames]);
};
/* istanbul ignore next */
const getAccount = async (username: string): Promise<ExtendedAccount[]> => {
  return HiveTxUtils.getData('condenser_api.get_accounts', [[username]]);
};
const getRCMana = async (username: string) => {
  const result = await HiveTxUtils.getData('rc_api.find_rc_accounts', {
    accounts: [username],
  });

  let manabar = result.rc_accounts[0].rc_manabar;
  const max_mana = Number(result.rc_accounts[0].max_rc);

  const delta: number = Date.now() / 1000 - manabar.last_update_time;
  let current_mana = Number(manabar.current_mana) + (delta * max_mana) / 432000;
  let percentage: number = +((current_mana / max_mana) * 100).toFixed(2);

  if (!isFinite(percentage) || percentage < 0) {
    percentage = 0;
  } else if (percentage > 100) {
    percentage = 100;
  }

  return {
    ...result.rc_accounts[0],
    percentage: percentage,
  };
};

const addKeyFromLedger = async (username: string, keys: Keys) => {
  const mk = await VaultUtils.getValueFromVault(VaultKey.__MK);
  let accounts = await AccountUtils.getAccountsFromLocalStorage(mk);
  let account = accounts.find(
    (account: LocalAccount) => account.name === username,
  );

  if (account) {
    account.keys = { ...account.keys, ...keys };
  }
  return await AccountUtils.saveAccounts(accounts, mk);
};
/* istanbul ignore next */
const generateQRCode = (account: LocalAccount, includePublicKey = true) => {
  let acc: LocalAccount = { name: account.name, keys: {} };
  if (KeysUtils.isExportable(account.keys.active, account.keys.activePubkey)) {
    acc.keys.active = account.keys.active;
    if (includePublicKey || account.keys.activePubkey?.startsWith('@'))
      acc.keys.activePubkey = account.keys.activePubkey;
  }
  if (
    KeysUtils.isExportable(account.keys.posting, account.keys.postingPubkey)
  ) {
    acc.keys.posting = account.keys.posting;
    if (includePublicKey || account.keys.postingPubkey?.startsWith('@'))
      acc.keys.postingPubkey = account.keys.postingPubkey;
  }
  if (KeysUtils.isExportable(account.keys.memo, account.keys.memoPubkey)) {
    acc.keys.memo = account.keys.memo;
    if (includePublicKey) acc.keys.memoPubkey = account.keys.memoPubkey;
  }
  return acc;
};

const claimAccounts = async (
  rc: RC,
  activeAccount: ActiveAccount,
  options?: TransactionOptions,
) => {
  const freeAccountConfig = Config.claims.freeAccount;
  if (
    activeAccount.rc.percentage > freeAccountConfig.MIN_RC_PCT &&
    parseFloat(rc.rc_manabar.current_mana) > freeAccountConfig.MIN_RC
  ) {
    Logger.info(`Claiming free account for @${activeAccount.name}`);

    return HiveTxUtils.sendOperation(
      [
        [
          'claim_account',
          {
            creator: activeAccount.name,
            extensions: [],
            fee: '0.000 HIVE',
          },
        ] as ClaimAccountOperation,
      ],
      activeAccount.keys.active!,
      false,
      options,
    );
  } else Logger.info('Not enough RC% to claim account');
};

const updateAccount = (
  username: string,
  active: Authority | undefined,
  posting: Authority | undefined,
  memo: string,
  stringifiedMetadata: string,
  key: Key,
  options?: TransactionOptions,
) => {
  return HiveTxUtils.sendOperation(
    [
      AccountUtils.getUpdateAccountOperation(
        username,
        active,
        posting,
        memo,
        stringifiedMetadata,
      ),
    ],
    key!,
    false,
    options,
  );
};

const getUpdateAccountOperation = (
  username: string,
  active: Authority | undefined,
  posting: Authority | undefined,
  memo: string,
  stringifiedMetadata: string,
) => {
  return [
    'account_update',
    {
      account: username,
      owner: undefined,
      active,
      posting,
      memo_key: memo,
      json_metadata: stringifiedMetadata,
    },
  ] as AccountUpdateOperation;
};
/* istanbul ignore next */
const getUpdateAccountTransaction = (
  username: string,
  active: Authority | undefined,
  posting: Authority | undefined,
  memo: string,
  stringifiedMetadata: string,
) => {
  return HiveTxUtils.createTransaction([
    AccountUtils.getUpdateAccountOperation(
      username,
      active,
      posting,
      memo,
      stringifiedMetadata,
    ),
  ]);
};

const addAccount = async (username: string, keys: Keys) => {
  const mk = await VaultUtils.getValueFromVault(VaultKey.__MK);

  const localAccounts = await AccountUtils.getAccountsFromLocalStorage(mk);
  localAccounts.push({ name: username, keys: keys });
  await AccountUtils.saveAccounts(localAccounts, mk);
};

const addMultipleAccounts = async (localAccounts: LocalAccount[]) => {
  const mk = await VaultUtils.getValueFromVault(VaultKey.__MK);

  let savedAccounts = await AccountUtils.getAccountsFromLocalStorage(mk);
  if (!savedAccounts) savedAccounts = [];
  const newSavedAccounts = [...savedAccounts, ...localAccounts];
  await AccountUtils.saveAccounts(newSavedAccounts, mk);
};

const reorderAccounts = (
  accounts: LocalAccount[],
  start: number,
  end: number,
) => {
  const list = Array.from(accounts);
  const [removed] = list.splice(start, 1);
  list.splice(end, 0, removed);
  return list;
};

const getAccountFromKey = async (key: Key) => {
  const isLedger = key?.startsWith('#');
  const pubKey = isLedger
    ? await LedgerUtils.getKeyFromDerivationPath(key!.replace('#', ''))
    : KeysUtils.getPublicKeyFromPrivateKeyString(key!.toString());
  const accountName = (await KeysUtils.getKeyReferences([pubKey!]))[0];
  return AccountUtils.getExtendedAccount(accountName[0]);
};

const processAuthorityUpdate = async (
  userAccount: ExtendedAccount,
  role: 'posting' | 'active',
  authorizedUsername: string,
  weight?: number,
) => {
  const updatedAuthority = userAccount[role];

  /** Check if account already exists in the account_auths array */
  const authorizedAccounts = updatedAuthority.account_auths.map(
    (auth) => auth[0],
  );

  const hasAuthority = authorizedAccounts.indexOf(authorizedUsername) !== -1;
  if (hasAuthority) {
    throw new KeychainError('already_has_authority_error');
  }

  /** Use weight_threshold as default weight */
  const finalWeight = weight ?? userAccount[role].weight_threshold;
  updatedAuthority.account_auths.push([authorizedUsername, +finalWeight]);
  updatedAuthority.account_auths.sort((a, b) => a[0].localeCompare(b[0]));

  const active = role === 'active' ? updatedAuthority : userAccount.active;
  const posting = role === 'posting' ? updatedAuthority : userAccount.posting;

  return { active, posting };
};

const processAuthorityRemoval = async (
  userAccount: ExtendedAccount,
  role: 'posting' | 'active',
  authorizedUsername: string,
) => {
  const updatedAuthority = userAccount[role];
  const totalAuthorizedUser = updatedAuthority.account_auths.length;

  // Remove the authority if it exists
  for (let i = 0; i < totalAuthorizedUser; i++) {
    const user = updatedAuthority.account_auths[i];
    if (user[0] === authorizedUsername) {
      updatedAuthority.account_auths.splice(i, 1);
      break;
    }
  }

  /** Check if the account was actually removed */
  if (totalAuthorizedUser === updatedAuthority.account_auths.length) {
    throw new KeychainError('nothing_to_remove_error');
  }

  const active = role === 'active' ? updatedAuthority : userAccount.active;
  const posting = role === 'posting' ? updatedAuthority : userAccount.posting;

  return { active, posting };
};

const processKeyAuthorityUpdate = async (
  userAccount: ExtendedAccount,
  role: 'posting' | 'active',
  authorizedKey: string,
  weight?: number,
) => {
  const updatedAuthority = userAccount[role];

  /** Check if key already exists in the key_auths array */
  const authorizedKeys = updatedAuthority.key_auths.map((auth) => auth[0]);
  const hasAuthority = authorizedKeys.indexOf(authorizedKey) !== -1;
  if (hasAuthority) {
    throw new KeychainError('already_has_authority_error');
  }

  /** Use weight_threshold only when the caller omits a weight. Zero is a real weight. */
  const finalWeight = weight ?? userAccount[role].weight_threshold;
  updatedAuthority.key_auths.push([authorizedKey, +finalWeight]);
  updatedAuthority.key_auths.sort((a, b) =>
    (a[0] as string).localeCompare(b[0] as string),
  );

  const active = role === 'active' ? updatedAuthority : userAccount.active;
  const posting = role === 'posting' ? updatedAuthority : userAccount.posting;

  return { active, posting };
};

const processKeyAuthorityRemoval = async (
  userAccount: ExtendedAccount,
  role: 'posting' | 'active',
  authorizedKey: string,
) => {
  const updatedAuthority = userAccount[role];
  const totalAuthorizedKey = updatedAuthority.key_auths.length;

  // Remove the key authority if it exists
  for (let i = 0; i < totalAuthorizedKey; i++) {
    const key = updatedAuthority.key_auths[i];
    if (key[0] === authorizedKey) {
      updatedAuthority.key_auths.splice(i, 1);
      break;
    }
  }

  /** Check if the key was actually removed */
  if (totalAuthorizedKey === updatedAuthority.key_auths.length) {
    throw new KeychainError('missing_authority_error');
  }

  const active = role === 'active' ? updatedAuthority : userAccount.active;
  const posting = role === 'posting' ? updatedAuthority : userAccount.posting;

  return { active, posting };
};

const AccountUtils = {
  verifyAccount,
  getAccountsFromLocalStorage,
  getAccountFromLocalStorage,
  saveAccounts,
  hasStoredAccounts,
  addAuthorizedAccount,
  addKey,
  addKeyFromLedger,
  addMultipleAccounts,
  deleteKey,
  isAccountListIdentical,
  deleteAccount,
  getAccountsAfterAccountRemoval,
  downloadAccounts,
  downloadMultichainAccounts,
  getKeys,
  getAccountValue,
  getPublicMemo,
  getPowerDown,
  doesAccountExist,
  getExtendedAccount,
  getExtendedAccounts,
  AccountErrorMessages,
  isAccountNameAlreadyExisting,
  getRCMana,
  getAccount,
  generateQRCode,
  encryptAccounts,
  claimAccounts,
  updateAccount,
  getUpdateAccountOperation,
  getUpdateAccountTransaction,
  addAccount,
  reorderAccounts,
  addAuthorizedKey,
  getAccountFromKey,
  processAuthorityUpdate,
  processAuthorityRemoval,
  processKeyAuthorityUpdate,
  processKeyAuthorityRemoval,
};

export const BackgroundAccountUtils = {
  getAccountsFromLocalStorage,
};

export default AccountUtils;
