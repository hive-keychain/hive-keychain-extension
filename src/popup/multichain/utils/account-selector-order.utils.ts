import { EvmAccount } from '@popup/evm/interfaces/wallet.interface';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import EncryptUtils from '@popup/hive/utils/encrypt.utils';
import AccountUtils from '@popup/hive/utils/account.utils';
import { ChainType } from '@popup/multichain/interfaces/chains.interface';
import {
  AccountSelectorDisplayOrderPayload,
  AccountSelectorOrderRef,
} from '@interfaces/account-selector-order.interface';
import { LocalAccount } from '@interfaces/local-account.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import {
  areEvmOrderRefsEqual,
  buildDefaultDisplayOrder as buildPublicDisplayOrder,
  evmOrderRef,
  getDisplayOrderIndices,
  getOrderRefKey,
  hiveOrderRef,
  isEvmOrderRef,
  mergeDisplayOrder as mergePublicDisplayOrder,
} from 'hive-keychain-commons/lib/evm/account-selector-order.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';

export type AccountSelectorListItem =
  | {
      account: LocalAccount;
      id: string;
      type: ChainType.HIVE;
    }
  | {
      account: EvmAccount;
      id: string;
      type: ChainType.EVM;
    };

const isStoredDisplayOrderPayload = (
  value: unknown,
): value is AccountSelectorDisplayOrderPayload =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as AccountSelectorDisplayOrderPayload).list);

const isStoredDisplayOrderRefArray = (
  value: unknown,
): value is AccountSelectorOrderRef[] => Array.isArray(value);

const normalizeDecryptedDisplayOrder = (
  decrypted: unknown,
): AccountSelectorOrderRef[] => {
  if (isStoredDisplayOrderPayload(decrypted)) {
    return decrypted.list;
  }
  if (isStoredDisplayOrderRefArray(decrypted)) {
    return decrypted;
  }
  return [];
};

const toHiveName = ({ name }: LocalAccount) => name;
const toEvmSelectorAccount = ({ seedId, id, order }: EvmAccount) => ({
  seedId,
  id,
  order,
});
const evmRefFromAccount = ({ seedId, id }: EvmAccount) => evmOrderRef(seedId, id);

const buildAccountSelectorListItems = (
  hiveAccounts: LocalAccount[],
  evmAccounts: EvmAccount[],
): AccountSelectorListItem[] => [
  ...hiveAccounts.map((account) => ({
    account,
    id: `hive-${account.name}`,
    type: ChainType.HIVE as const,
  })),
  ...evmAccounts.map((account) => ({
    account,
    id: `evm-${account.seedId}-${account.id}`,
    type: ChainType.EVM as const,
  })),
];

const buildDefaultDisplayOrder = (
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
): AccountSelectorOrderRef[] =>
  buildPublicDisplayOrder(
    hiveAccounts.map(toHiveName),
    evmVisibleAccounts.map(toEvmSelectorAccount),
  );

const mergeDisplayOrder = (
  savedOrder: AccountSelectorOrderRef[],
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
): AccountSelectorOrderRef[] =>
  mergePublicDisplayOrder(
    savedOrder,
    hiveAccounts.map(toHiveName),
    evmVisibleAccounts.map(toEvmSelectorAccount),
  );

const sortListItemsByDisplayOrder = (
  items: AccountSelectorListItem[],
  displayOrder: AccountSelectorOrderRef[],
): AccountSelectorListItem[] =>
  getDisplayOrderIndices(items.map(toOrderRef), displayOrder).map(
    (index) => items[index],
  );

const buildOrderedListItems = (
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
  displayOrder: AccountSelectorOrderRef[],
): AccountSelectorListItem[] => {
  const items = buildAccountSelectorListItems(hiveAccounts, evmVisibleAccounts);
  if (!displayOrder.length) {
    return items;
  }
  return sortListItemsByDisplayOrder(items, displayOrder);
};

const getDecryptedDisplayOrder = async (
  mk: string,
): Promise<AccountSelectorOrderRef[]> => {
  const stored = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.ACCOUNT_SELECTOR_DISPLAY_ORDER,
  );

  if (!stored) {
    return [];
  }

  if (
    isStoredDisplayOrderPayload(stored) ||
    isStoredDisplayOrderRefArray(stored)
  ) {
    return normalizeDecryptedDisplayOrder(stored);
  }

  if (typeof stored === 'string') {
    const decrypted = await EncryptUtils.decryptToJson(stored, mk);
    return normalizeDecryptedDisplayOrder(decrypted);
  }

  return [];
};

const saveDisplayOrder = async (
  _mk: string,
  refs: AccountSelectorOrderRef[],
): Promise<void> => {
  const payload: AccountSelectorDisplayOrderPayload = { list: refs };
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.ACCOUNT_SELECTOR_DISPLAY_ORDER,
    payload,
  );
};

const reorderHiveAccountsByRefs = (
  hiveAccounts: LocalAccount[],
  orderedRefs: AccountSelectorOrderRef[],
): LocalAccount[] => {
  const hiveByName = new Map(
    hiveAccounts.map((account) => [account.name, account] as const),
  );
  const reordered: LocalAccount[] = [];
  const seen = new Set<string>();

  for (const ref of orderedRefs) {
    if (ref.type !== 'hive' || seen.has(ref.name)) {
      continue;
    }
    const account = hiveByName.get(ref.name);
    if (account) {
      reordered.push(account);
      seen.add(ref.name);
    }
  }

  for (const account of hiveAccounts) {
    if (!seen.has(account.name)) {
      reordered.push(account);
    }
  }

  return reordered;
};

const syncDisplayOrderWithAccounts = async (
  mk: string,
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
): Promise<AccountSelectorOrderRef[]> => {
  const savedOrder = await getDecryptedDisplayOrder(mk);
  const merged =
    savedOrder.length > 0
      ? mergeDisplayOrder(savedOrder, hiveAccounts, evmVisibleAccounts)
      : buildDefaultDisplayOrder(hiveAccounts, evmVisibleAccounts);

  await saveDisplayOrder(mk, merged);
  return merged;
};

const applyDisplayOrder = async (
  mk: string,
  orderedRefs: AccountSelectorOrderRef[],
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
): Promise<{
  displayOrder: AccountSelectorOrderRef[];
  hiveAccounts: LocalAccount[];
  evmAccounts: EvmAccount[];
}> => {
  const reorderedHive = reorderHiveAccountsByRefs(hiveAccounts, orderedRefs);
  await AccountUtils.saveAccounts(reorderedHive, mk);

  const evmRefs = orderedRefs.filter(isEvmOrderRef);
  const evmByKey = new Map(
    evmVisibleAccounts.map(
      (account) =>
        [getOrderRefKey(evmRefFromAccount(account)), account] as const,
    ),
  );
  const orderedVisibleForEvm = evmRefs
    .map((ref) => evmByKey.get(getOrderRefKey(ref)))
    .filter((account): account is EvmAccount => !!account);

  const remainingVisible = evmVisibleAccounts.filter(
    (account) =>
      !orderedVisibleForEvm.some(
        (ordered) =>
          ordered.seedId === account.seedId && ordered.id === account.id,
      ),
  );
  const orderedVisibleAccounts = [
    ...orderedVisibleForEvm,
    ...remainingVisible,
  ];

  const evmAccounts = await EvmWalletUtils.reorderAccounts(
    orderedVisibleAccounts.map((account) => ({
      id: account.id,
      seedId: account.seedId,
    })),
    mk,
  );

  await saveDisplayOrder(mk, orderedRefs);

  return {
    displayOrder: orderedRefs,
    hiveAccounts: reorderedHive,
    evmAccounts,
  };
};

const reencryptDisplayOrder = async (
  oldMk: string,
  newMk: string,
): Promise<void> => {
  const refs = await getDecryptedDisplayOrder(oldMk);
  if (!refs.length) {
    return;
  }
  await saveDisplayOrder(newMk, refs);
};

const toOrderRef = (item: AccountSelectorListItem): AccountSelectorOrderRef =>
  item.type === ChainType.HIVE
    ? hiveOrderRef(item.account.name)
    : evmRefFromAccount(item.account);

const toOrderRefs = (items: AccountSelectorListItem[]): AccountSelectorOrderRef[] =>
  items.map(toOrderRef);

const loadOrderedListItems = async (
  mk: string,
  hiveAccounts: LocalAccount[],
  evmVisibleAccounts: EvmAccount[],
): Promise<{
  displayOrder: AccountSelectorOrderRef[];
  listItems: AccountSelectorListItem[];
}> => {
  const savedOrder = await getDecryptedDisplayOrder(mk);
  const displayOrder =
    savedOrder.length > 0
      ? mergeDisplayOrder(savedOrder, hiveAccounts, evmVisibleAccounts)
      : buildDefaultDisplayOrder(hiveAccounts, evmVisibleAccounts);

  return {
    displayOrder,
    listItems: buildOrderedListItems(
      hiveAccounts,
      evmVisibleAccounts,
      displayOrder,
    ),
  };
};

const AccountSelectorOrderUtils = {
  buildAccountSelectorListItems,
  buildDefaultDisplayOrder,
  mergeDisplayOrder,
  sortListItemsByDisplayOrder,
  buildOrderedListItems,
  getDecryptedDisplayOrder,
  saveDisplayOrder,
  syncDisplayOrderWithAccounts,
  applyDisplayOrder,
  reencryptDisplayOrder,
  toOrderRef,
  toOrderRefs,
  loadOrderedListItems,
  isEvmOrderRef,
  areEvmOrderRefsEqual,
};

export default AccountSelectorOrderUtils;
