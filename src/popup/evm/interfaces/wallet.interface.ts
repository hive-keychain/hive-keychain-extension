import { EvmAddressType } from '@popup/evm/interfaces/evm-addresses.interface';
import { HDNodeWallet, Wallet } from 'ethers';
import {
  EvmAccountSource,
  EvmLedgerDerivationMode,
} from 'hive-keychain-commons/lib/evm/public-account.interface';
import type {
  EvmAccountMetadata,
  EvmAccountPublic,
} from 'hive-keychain-commons/lib/evm/public-account.interface';

export { EvmAccountSource, EvmLedgerDerivationMode };
export type { EvmAccountPublic };

export type EvmLedgerWallet = {
  address: string;
  path: string;
  index: number;
  derivationMode?: EvmLedgerDerivationMode;
  source: EvmAccountSource.LEDGER;
};

export type EvmImportedWallet = Wallet;

export type EvmWallet = HDNodeWallet | EvmLedgerWallet | EvmImportedWallet;

export type WalletWithBalance = {
  wallet: HDNodeWallet;
  balance: number;
  selected: boolean;
};
export type StoredSeed = {
  type?: EvmAccountSource.SEED;
  seed: string;
  id: number;
  nickname?: string;
  accounts: StoredEvmWalletAddress[];
};
export type StoredEvmWalletAddress = EvmAccountMetadata;

export type StoredEvmLedgerAccount = StoredEvmWalletAddress & {
  address: string;
  derivationMode?: EvmLedgerDerivationMode;
  ledgerIndex?: number;
};

export type StoredEvmLedgerWalletSource = {
  type: EvmAccountSource.LEDGER;
  id: number;
  nickname?: string;
  accounts: StoredEvmLedgerAccount[];
};

export type StoredEvmImportedAccount = StoredEvmWalletAddress & {
  address: string;
  privateKey: string;
};

export type StoredEvmImportedWalletSource = {
  type: EvmAccountSource.IMPORTED;
  id: number;
  nickname?: string;
  accounts: StoredEvmImportedAccount[];
};

export type StoredEvmAccountSource =
  | StoredSeed
  | StoredEvmLedgerWalletSource
  | StoredEvmImportedWalletSource;

export type EvmAccount = Omit<EvmAccountPublic, 'address'> & {
  address?: string;
  wallet: EvmWallet;
};

export type EvmAccountOrPublic = EvmAccount | EvmAccountPublic;

export interface SavedAddresses {
  [address: string]: EvmAddressType;
}
