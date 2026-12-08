import type { AccountSelectorOrderRef } from 'hive-keychain-commons/lib/evm/account-selector-order.utils';

export type { AccountSelectorOrderRef };

export interface AccountSelectorDisplayOrderPayload {
  list: AccountSelectorOrderRef[];
}
