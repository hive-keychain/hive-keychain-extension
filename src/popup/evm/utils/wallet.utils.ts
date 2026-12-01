import { EvmRequestPermission } from '@background/evm/evm-methods/evm-permission.list';
import {
  EvmEventName,
  EvmWalletOriginPermissions,
  EvmWalletPermissions,
  RoutedEvmEvent,
} from '@interfaces/evm-provider.interface';
import { EvmPendingTransaction } from '@popup/evm/interfaces/evm-tokens.interface';
import { UserCanceledTransactions } from '@popup/evm/interfaces/evm-transactions.interface';
import {
  EvmAccount,
  EvmAccountSource,
  EvmImportedWallet,
  EvmLedgerWallet,
  StoredEvmAccountSource,
  StoredEvmImportedAccount,
  StoredEvmImportedWalletSource,
  StoredEvmLedgerAccount,
  StoredEvmLedgerWalletSource,
  StoredSeed,
  WalletWithBalance,
} from '@popup/evm/interfaces/wallet.interface';
import { EthersUtils } from '@popup/evm/utils/ethers.utils';
import { EvmLedgerUtils } from '@popup/evm/utils/evm-ledger.utils';
import { EvmRpcUtils } from '@popup/evm/utils/evm-rpc.utils';
import { EvmSettingsUtils } from '@popup/evm/utils/evm-settings.utils';
import EncryptUtils from '@popup/hive/utils/encrypt.utils';
import { EvmChain, MultichainRpc } from '@popup/multichain/interfaces/chains.interface';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { EthersError, HDNodeWallet, Wallet, ethers } from 'ethers';
import {
  getHostnameFromUrl,
  getOriginFromUrl,
} from 'src/utils/browser-origin.utils';
import { CommunicationUtils } from 'src/utils/communication.utils';
import { normalizeEvmAccounts } from 'src/utils/evm-provider-value.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import VaultUtils from 'src/utils/vault.utils';

const INITIAL_PATH = "44'/60'/0'/0";
const IMPORTED_SOURCE_NICKNAME = 'Imported';
const DERIVE_WALLETS_BALANCE_TIMEOUT_MS = 2000;

const DERIVE_WALLETS_RPC_UNAVAILABLE_ERROR = 'evm_rpcs_not_responding';

const createDeriveWalletBalanceTimeoutError = () =>
  new Error('derive_wallet_balance_timeout');

const getDeriveWalletBalanceWithTimeout = async (
  provider: Awaited<ReturnType<typeof EthersUtils.getProvider>>,
  address: string,
): Promise<bigint> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      provider.getBalance(address),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(createDeriveWalletBalanceTimeoutError()),
          DERIVE_WALLETS_BALANCE_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
};

const orderRpcsStartingWithActive = (
  rpcList: MultichainRpc[],
  activeRpc: MultichainRpc,
): MultichainRpc[] => {
  const activeIndex = rpcList.findIndex((rpc) => rpc.url === activeRpc.url);
  if (activeIndex <= 0) {
    return rpcList;
  }

  return [...rpcList.slice(activeIndex), ...rpcList.slice(0, activeIndex)];
};

const getDeriveWalletBalance = async (
  chain: EvmChain,
  address: string,
): Promise<bigint> => {
  const rpcList = await EvmRpcUtils.getRpcListForChain(chain);
  if (rpcList.length === 0) {
    throw new Error(DERIVE_WALLETS_RPC_UNAVAILABLE_ERROR);
  }

  const activeRpc = await EvmRpcUtils.getActiveRpc(chain);
  const orderedRpcs = orderRpcsStartingWithActive(rpcList, activeRpc);

  for (const rpc of orderedRpcs) {
    await EvmRpcUtils.setActiveRpc(rpc, chain);
    const provider = await EthersUtils.getProvider(chain);
    try {
      return await getDeriveWalletBalanceWithTimeout(provider, address);
    } catch {
      // try next RPC in the cycle
    }
  }

  throw new Error(DERIVE_WALLETS_RPC_UNAVAILABLE_ERROR);
};

const getEvmAccountOrderKey = (seedId: number, addressId: number) =>
  `${seedId}-${addressId}`;

const isSeedSource = (source: StoredEvmAccountSource): source is StoredSeed =>
  !source.type || source.type === EvmAccountSource.SEED;

const isLedgerSource = (
  source: StoredEvmAccountSource,
): source is StoredEvmLedgerWalletSource =>
  source.type === EvmAccountSource.LEDGER;

const isImportedSource = (
  source: StoredEvmAccountSource,
): source is StoredEvmImportedWalletSource =>
  source.type === EvmAccountSource.IMPORTED;

const isLedgerAccount = (
  account: EvmAccount,
): account is EvmAccount & {
  wallet: EvmLedgerWallet;
  source: EvmAccountSource.LEDGER;
} => account.source === EvmAccountSource.LEDGER;

const isSeedAccount = (
  account: EvmAccount,
): account is EvmAccount & {
  wallet: HDNodeWallet;
  source: EvmAccountSource.SEED;
} => account.source === EvmAccountSource.SEED;

const isImportedAccount = (
  account: EvmAccount,
): account is EvmAccount & {
  wallet: EvmImportedWallet;
  source: EvmAccountSource.IMPORTED;
} => account.source === EvmAccountSource.IMPORTED;

const hasValidAccountOrders = (savedSources: StoredEvmAccountSource[]) => {
  const orders = savedSources
    .map((source) => source.accounts.map((account) => account.order))
    .flat();

  return (
    orders.every(
      (order) => typeof order === 'number' && Number.isFinite(order),
    ) && new Set(orders).size === orders.length
  );
};

const mergeLedgerSources = (
  savedSources: StoredEvmAccountSource[],
): StoredEvmAccountSource[] => {
  let mergedLedgerSource: StoredEvmLedgerWalletSource | undefined;
  const ledgerAddresses = new Set<string>();

  return savedSources.reduce<StoredEvmAccountSource[]>((sources, source) => {
    if (!isLedgerSource(source)) {
      sources.push(source);
      return sources;
    }

    if (!mergedLedgerSource) {
      mergedLedgerSource = {
        ...source,
        accounts: [],
      };
      sources.push(mergedLedgerSource);
    }

    for (const account of source.accounts) {
      const address = account.address.toLowerCase();
      if (ledgerAddresses.has(address)) continue;

      ledgerAddresses.add(address);
      mergedLedgerSource.accounts.push(account);
    }

    return sources;
  }, []);
};

const mergeImportedSources = (
  savedSources: StoredEvmAccountSource[],
): StoredEvmAccountSource[] => {
  let mergedImportedSource: StoredEvmImportedWalletSource | undefined;
  const importedAddresses = new Set<string>();

  return savedSources.reduce<StoredEvmAccountSource[]>((sources, source) => {
    if (!isImportedSource(source)) {
      sources.push(source);
      return sources;
    }

    if (!mergedImportedSource) {
      mergedImportedSource = {
        ...source,
        accounts: [],
      };
      sources.push(mergedImportedSource);
    }

    for (const account of source.accounts) {
      const address = account.address.toLowerCase();
      if (importedAddresses.has(address)) continue;

      importedAddresses.add(address);
      mergedImportedSource.accounts.push(account);
    }

    return sources;
  }, []);
};

const normalizeSeedAccountOrders = (
  savedSources: StoredEvmAccountSource[],
): StoredEvmAccountSource[] => {
  const mergedSources = mergeImportedSources(mergeLedgerSources(savedSources));

  if (hasValidAccountOrders(mergedSources)) {
    return mergedSources;
  }

  let order = 0;
  return mergedSources.map((source): StoredEvmAccountSource => {
    if (isLedgerSource(source)) {
      return {
        ...source,
        accounts: source.accounts.map((account) => ({
          ...account,
          order: order++,
        })),
      };
    }

    if (isImportedSource(source)) {
      return {
        ...source,
        accounts: source.accounts.map((account) => ({
          ...account,
          order: order++,
        })),
      };
    }

    return {
      ...source,
      accounts: source.accounts.map((account) => ({
        ...account,
        order: order++,
      })),
    };
  });
};

const getMaxAccountOrder = (savedSources: StoredEvmAccountSource[]) => {
  return savedSources
    .map((source) => source.accounts.map((account) => account.order ?? -1))
    .flat()
    .reduce((max, current) => Math.max(max, current), -1);
};

const getWalletWithoutMnemonic = (seed: string, path: string) => {
  const derivedWallet = HDNodeWallet.fromPhrase(seed, undefined, path);
  return new Wallet(derivedWallet.privateKey);
};

const getMnemonicPhraseFromWallet = (wallet: EvmAccount['wallet']) => {
  return 'mnemonic' in wallet ? wallet.mnemonic?.phrase : undefined;
};

const getMaxSourceId = (savedSources: StoredEvmAccountSource[]) => {
  return savedSources
    .map((source) => source.id)
    .reduce((max, current) => Math.max(max, current), 0);
};

const getAvailableLedgerAccountId = (
  requestedId: number,
  usedIds: Set<number>,
) => {
  if (!usedIds.has(requestedId)) {
    usedIds.add(requestedId);
    return requestedId;
  }

  let nextId = requestedId;
  while (usedIds.has(nextId)) {
    nextId++;
  }
  usedIds.add(nextId);
  return nextId;
};

const buildLedgerWallet = (
  account: StoredEvmLedgerAccount,
): EvmLedgerWallet => {
  const derivationMode =
    account.derivationMode ??
    EvmLedgerUtils.getDerivationModeFromPath(account.path);

  return {
    address: account.address,
    path: account.path,
    index:
      account.ledgerIndex ??
      EvmLedgerUtils.getDerivationIndexFromPath(account.path) ??
      account.id,
    derivationMode,
    source: EvmAccountSource.LEDGER,
  };
};

const buildImportedWallet = (
  account: StoredEvmImportedAccount,
): EvmImportedWallet => {
  return new Wallet(account.privateKey);
};

const getAccountAddress = (account: EvmAccount) => account.wallet.address;

const getWalletFromSeedPhrase = (seed: string) => {
  let wallet: HDNodeWallet | undefined, error;
  let errorParams: string[] = [];
  try {
    wallet = HDNodeWallet.fromPhrase(seed, undefined, INITIAL_PATH);
  } catch (e) {
    const ethersError = e as EthersError;
    if (ethersError.shortMessage === 'invalid mnemonic length') {
      error = 'html_popup_evm_invalid_mnemonic_length';
    } else if (ethersError.shortMessage.startsWith('invalid mnemonic word')) {
      error = 'html_popup_evm_invalid_mnemonic_word';
      const wordIndex =
        parseInt(
          ethersError.shortMessage.replace(
            'invalid mnemonic word at index ',
            '',
          ),
        ) + 1;
      errorParams = [wordIndex + ''];
    } else if (ethersError.shortMessage === 'invalid mnemonic checksum') {
      error = 'html_popup_evm_invalid_mnemonic_checksum';
    }
  } finally {
    return { wallet, error, errorParams };
  }
};

const getWalletFromPrivateKey = (privateKey: string) => {
  try {
    return { wallet: new Wallet(privateKey.trim()) };
  } catch (e) {
    return { error: 'evm_invalid_private_key' };
  }
};

const deriveWallets = async (
  mnemonic: ethers.Mnemonic,

  chain: EvmChain,
): Promise<WalletWithBalance[]> => {
  const wallets: WalletWithBalance[] = [];
  let consecutiveEmptyWallets = 0;

  for (let i = 0; ; i++) {
    const derivedWallet = ethers.HDNodeWallet.fromMnemonic(
      mnemonic,
      `${INITIAL_PATH}/${i}`,
    );

    const wei = await getDeriveWalletBalance(chain, derivedWallet.address);
    const balance = Number(Number(ethers.formatEther(wei)).toFixed(6));
    wallets.push({
      wallet: derivedWallet,
      balance,
      selected: true,
    });

    if (balance === 0) consecutiveEmptyWallets++;
    else consecutiveEmptyWallets = 0;

    if (consecutiveEmptyWallets === 2) break;
  }

  return wallets.map((e, i) => {
    const length = wallets.length;
    e.selected = i < length - 2 || i === 0;
    return e;
  });
};

const createWallet = (seedLength: number) => {
  if (seedLength === 12) {
    return ethers.Wallet.createRandom();
  } else {
    const entropy = ethers.randomBytes(32);

    const mnemonic = ethers.Mnemonic.fromEntropy(entropy);
    return ethers.HDNodeWallet.fromMnemonic(mnemonic);
  }
};

const hideOrShowAddress = async (
  seedId: EvmAccount['seedId'],
  mk: string,
  addressId: number,
  hide: boolean,
) => {
  const savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  const seedIndex = savedSeeds.findIndex((seed) => seed.id === seedId);

  const savedSeed = savedSeeds[seedIndex];

  const addressIndex = savedSeed.accounts.findIndex(
    (account) => account.id === addressId,
  );

  savedSeed.accounts[addressIndex].hide = hide;

  await encryptAccountsInLocalStorage(mk, savedSeeds);
};

const updateAddressName = async (
  seedId: EvmAccount['seedId'],
  addressId: number,
  newName: string,
  mk: string,
) => {
  const savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  const seedIndex = savedSeeds.findIndex((seed) => seed.id === seedId);

  const savedSeed = savedSeeds[seedIndex];

  const addressIndex = savedSeed.accounts.findIndex(
    (account) => account.id === addressId,
  );

  savedSeed.accounts[addressIndex].nickname = newName;

  await encryptAccountsInLocalStorage(mk, savedSeeds);
};

const addAddressToSeed = async (
  seedId: EvmAccount['seedId'],
  mk: string,
  addressNickname: string,
) => {
  const savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  const seedIndex = savedSeeds.findIndex((account) => account.id === seedId);
  const savedSource = savedSeeds[seedIndex];
  if (!savedSource || !isSeedSource(savedSource)) {
    throw new Error('Cannot add a derived address to a Ledger source');
  }

  const wallet = HDNodeWallet.fromPhrase(
    savedSource.seed,
    undefined,
    INITIAL_PATH,
  );

  const savedSeed = savedSource;

  const newAccountIndex =
    savedSeed.accounts.map((e) => e.id).reduce((a, b) => Math.max(a, b), 0) + 1;

  const derivedWallet = wallet.deriveChild(newAccountIndex);

  savedSource.accounts.push({
    id: derivedWallet.index,
    path: derivedWallet.path!,
    order: getMaxAccountOrder(savedSeeds) + 1,
    nickname: addressNickname,
  });
  await encryptAccountsInLocalStorage(mk, savedSeeds);
  return savedSeeds;
};

const addSeedAndAccounts = async (
  wallet: HDNodeWallet,
  accounts: EvmAccount[],
  mk: string,
  nickname?: string,
) => {
  const previousAccounts = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );
  const id = getMaxSourceId(previousAccounts) + 1;
  let nextOrder = getMaxAccountOrder(previousAccounts) + 1;
  const newAccounts: StoredSeed = {
    type: EvmAccountSource.SEED,
    seed: wallet.mnemonic!.phrase,
    nickname: nickname,
    id,
    accounts: accounts.map((derivedWallet) => ({
      id: derivedWallet.id,
      path: derivedWallet.path!,
      order: nextOrder++,
      nickname: derivedWallet.nickname ?? '',
    })),
  };
  const allAccounts = [...previousAccounts, newAccounts];
  await encryptAccountsInLocalStorage(mk, allAccounts);
  return newAccounts.accounts;
};

const addLedgerAccounts = async (
  accounts: StoredEvmLedgerAccount[],
  mk: string,
  nickname?: string,
) => {
  const previousAccounts = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );
  const existingLedgerSource = previousAccounts.find(isLedgerSource);
  let nextOrder = getMaxAccountOrder(previousAccounts) + 1;
  const existingAddresses = new Set(
    previousAccounts
      .map((source) =>
        getStoredSourceAccountAddress(source).map((address) =>
          address.toLowerCase(),
        ),
      )
      .flat(),
  );
  const usedLedgerAccountIds = new Set(
    existingLedgerSource?.accounts.map((account) => account.id) ?? [],
  );
  const newStoredAccounts = accounts
    .filter((account) => {
      const address = account.address.toLowerCase();
      if (existingAddresses.has(address)) {
        return false;
      }
      existingAddresses.add(address);
      return true;
    })
    .map((account) => {
      const derivationMode =
        account.derivationMode ??
        EvmLedgerUtils.getDerivationModeFromPath(account.path);
      const ledgerIndex =
        account.ledgerIndex ??
        EvmLedgerUtils.getDerivationIndexFromPath(account.path) ??
        account.id;

      return {
        id: getAvailableLedgerAccountId(account.id, usedLedgerAccountIds),
        address: account.address,
        path: account.path,
        derivationMode,
        ledgerIndex,
        order: nextOrder++,
        nickname: account.nickname ?? '',
      };
    });

  if (existingLedgerSource) {
    existingLedgerSource.accounts.push(...newStoredAccounts);
    await encryptAccountsInLocalStorage(mk, previousAccounts);
    return newStoredAccounts;
  }

  const newLedgerSource: StoredEvmLedgerWalletSource = {
    type: EvmAccountSource.LEDGER,
    nickname,
    id: getMaxSourceId(previousAccounts) + 1,
    accounts: newStoredAccounts,
  };
  const allAccounts = [...previousAccounts, newLedgerSource];
  await encryptAccountsInLocalStorage(mk, allAccounts);
  return newLedgerSource.accounts;
};

const getStoredSourceAccountAddress = (source: StoredEvmAccountSource) => {
  if (isSeedSource(source)) {
    return source.accounts.map(
      (account) =>
        HDNodeWallet.fromPhrase(source.seed, undefined, account.path).address,
    );
  }

  return source.accounts.map((account) => account.address);
};

const hasStoredWalletAddress = (
  savedSources: StoredEvmAccountSource[],
  walletAddress: string,
) => {
  const normalizedWalletAddress = walletAddress.toLowerCase();
  return savedSources.some((source) =>
    getStoredSourceAccountAddress(source).some(
      (address) => address.toLowerCase() === normalizedWalletAddress,
    ),
  );
};

const isStoredSeed = (source: unknown): source is StoredSeed => {
  const storedSeed = source as StoredSeed;
  return (
    source !== null &&
    typeof source === 'object' &&
    (!storedSeed.type || storedSeed.type === EvmAccountSource.SEED) &&
    typeof storedSeed.seed === 'string' &&
    typeof storedSeed.id === 'number' &&
    Array.isArray(storedSeed.accounts)
  );
};

const isStoredImportedSource = (
  source: unknown,
): source is StoredEvmImportedWalletSource => {
  const importedSource = source as StoredEvmImportedWalletSource;
  return (
    source !== null &&
    typeof source === 'object' &&
    importedSource.type === EvmAccountSource.IMPORTED &&
    typeof importedSource.id === 'number' &&
    Array.isArray(importedSource.accounts) &&
    importedSource.accounts.every(
      (account) =>
        typeof account.address === 'string' &&
        typeof account.privateKey === 'string',
    )
  );
};

const isStoredLedgerSource = (
  source: unknown,
): source is StoredEvmLedgerWalletSource => {
  const ledgerSource = source as StoredEvmLedgerWalletSource;
  return (
    source !== null &&
    typeof source === 'object' &&
    ledgerSource.type === EvmAccountSource.LEDGER &&
    typeof ledgerSource.id === 'number' &&
    Array.isArray(ledgerSource.accounts) &&
    ledgerSource.accounts.every(
      (account) =>
        typeof account.address === 'string' && typeof account.path === 'string',
    )
  );
};

const isStoredEvmAccountSource = (
  source: unknown,
): source is StoredEvmAccountSource =>
  isStoredSeed(source) ||
  isStoredImportedSource(source) ||
  isStoredLedgerSource(source);

const getEvmAccountsFromFileData = async (
  fileContent: string,
  mk: string,
): Promise<StoredEvmAccountSource[]> => {
  const accounts = await EncryptUtils.decryptToJsonWithLegacySupport(
    fileContent,
    mk,
  );
  const importedAccounts = accounts?.list;
  if (
    !Array.isArray(importedAccounts) ||
    importedAccounts.length === 0 ||
    !importedAccounts.every(isStoredEvmAccountSource)
  ) {
    throw new Error('Invalid EVM accounts file');
  }
  return importedAccounts;
};

const mergeImportedEvmAccountsToExistingAccounts = (
  importedSources: StoredEvmAccountSource[],
  existingSources: StoredEvmAccountSource[],
) => {
  const mergedSources = normalizeSeedAccountOrders(existingSources);
  let existingImportedSource = mergedSources.find(isImportedSource);
  let existingLedgerSource = mergedSources.find(isLedgerSource);
  const existingAddresses = new Set(
    mergedSources
      .map((source) =>
        getStoredSourceAccountAddress(source).map((address) =>
          address.toLowerCase(),
        ),
      )
      .flat(),
  );
  const usedLedgerAccountIds = new Set(
    existingLedgerSource?.accounts.map((account) => account.id) ?? [],
  );
  let nextSourceId = getMaxSourceId(mergedSources) + 1;
  let nextOrder = getMaxAccountOrder(mergedSources) + 1;

  for (const source of normalizeSeedAccountOrders(importedSources)) {
    if (isSeedSource(source)) {
      const accounts = source.accounts.filter((account) => {
        const address = HDNodeWallet.fromPhrase(
          source.seed,
          undefined,
          account.path,
        ).address.toLowerCase();
        if (existingAddresses.has(address)) return false;
        existingAddresses.add(address);
        return true;
      });
      if (!accounts.length) continue;

      mergedSources.push({
        ...source,
        id: nextSourceId++,
        accounts: accounts.map((account) => ({
          ...account,
          order: nextOrder++,
        })),
      });
      continue;
    }

    if (isImportedSource(source)) {
      const accounts = source.accounts.filter((account) => {
        const address = account.address.toLowerCase();
        if (existingAddresses.has(address)) return false;
        existingAddresses.add(address);
        return true;
      });
      if (!accounts.length) continue;

      const normalizedAccounts = accounts.map((account, index) => ({
        ...account,
        id: (existingImportedSource?.accounts.length ?? 0) + index,
        order: nextOrder++,
      }));

      if (existingImportedSource) {
        existingImportedSource.accounts.push(...normalizedAccounts);
      } else {
        existingImportedSource = {
          ...source,
          id: nextSourceId++,
          nickname: source.nickname ?? IMPORTED_SOURCE_NICKNAME,
          accounts: normalizedAccounts,
        };
        mergedSources.push(existingImportedSource);
      }
      continue;
    }

    if (isLedgerSource(source)) {
      const accounts = source.accounts.filter((account) => {
        const address = account.address.toLowerCase();
        if (existingAddresses.has(address)) return false;
        existingAddresses.add(address);
        return true;
      });
      if (!accounts.length) continue;

      const normalizedAccounts = accounts.map((account) => ({
        ...account,
        id: getAvailableLedgerAccountId(account.id, usedLedgerAccountIds),
        derivationMode:
          account.derivationMode ??
          EvmLedgerUtils.getDerivationModeFromPath(account.path),
        ledgerIndex:
          account.ledgerIndex ??
          EvmLedgerUtils.getDerivationIndexFromPath(account.path) ??
          account.id,
        order: nextOrder++,
      }));

      if (existingLedgerSource) {
        existingLedgerSource.accounts.push(...normalizedAccounts);
      } else {
        existingLedgerSource = {
          ...source,
          id: nextSourceId++,
          accounts: normalizedAccounts,
        };
        mergedSources.push(existingLedgerSource);
      }
    }
  }

  return normalizeSeedAccountOrders(mergedSources);
};

const importAccountsFromFileData = async (fileContent: string, mk: string) => {
  const importedSources = await getEvmAccountsFromFileData(fileContent, mk);
  const existingSources = await getAccountsFromLocalStorage(mk);
  const mergedSources = mergeImportedEvmAccountsToExistingAccounts(
    importedSources,
    existingSources,
  );
  await encryptAccountsInLocalStorage(mk, mergedSources);
  return {
    accounts: await rebuildAccountsFromLocalStorage(mk),
    hasLedger: importedSources.some(isLedgerSource),
  };
};

const addImportedWallet = async (
  wallet: EvmImportedWallet,
  mk: string,
  nickname?: string,
) => {
  const previousAccounts = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );
  if (hasStoredWalletAddress(previousAccounts, wallet.address)) {
    throw new Error('evm_private_key_already_in_keychain');
  }

  const existingImportedSource = previousAccounts.find(isImportedSource);
  const newStoredAccount: StoredEvmImportedAccount = {
    id:
      (existingImportedSource?.accounts
        .map((account) => account.id)
        .reduce((max, current) => Math.max(max, current), -1) ?? -1) + 1,
    address: wallet.address,
    privateKey: wallet.privateKey,
    path: '',
    order: getMaxAccountOrder(previousAccounts) + 1,
    nickname: nickname ?? '',
  };

  if (existingImportedSource) {
    existingImportedSource.accounts.push(newStoredAccount);
    await encryptAccountsInLocalStorage(mk, previousAccounts);
    return newStoredAccount;
  }

  const newImportedSource: StoredEvmImportedWalletSource = {
    type: EvmAccountSource.IMPORTED,
    nickname: IMPORTED_SOURCE_NICKNAME,
    id: getMaxSourceId(previousAccounts) + 1,
    accounts: [newStoredAccount],
  };
  const allAccounts = [...previousAccounts, newImportedSource];
  await encryptAccountsInLocalStorage(mk, allAccounts);
  return newStoredAccount;
};

const updateSeedNickname = async (
  seedId: number,
  newNickname: string,
  mk: string,
) => {
  const savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  const seedIndex = savedSeeds.findIndex((account) => account.id === seedId);

  savedSeeds[seedIndex].nickname = newNickname;

  await encryptAccountsInLocalStorage(mk, savedSeeds);
  return savedSeeds;
};

const deleteSeed = async (
  seedId: number,
  accounts: EvmAccount[],
  mk: string,
) => {
  let savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  savedSeeds = savedSeeds.filter((seed) => seed.id !== seedId);

  const values = await LocalStorageUtils.getMultipleValueFromLocalStorage([
    LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS,
    LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS,
    LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
  ]);

  const seedAccounts = accounts.filter((account) => account.seedId === seedId);
  let pendingTransactions: EvmPendingTransaction[] = Array.isArray(
    values[LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS],
  )
    ? values[LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS]
    : [];
  let canceledTransactions: UserCanceledTransactions =
    values[LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS];
  let walletPermissions: EvmWalletPermissions =
    values[LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS];

  pendingTransactions = pendingTransactions.filter(
    (transaction) =>
      !seedAccounts.some(
        (account) =>
          getAccountAddress(account).toLowerCase() ===
          transaction.walletAddress.toLowerCase(),
      ),
  );

  for (const account of seedAccounts) {
    if (canceledTransactions)
      for (const chainId of Object.keys(canceledTransactions)) {
        delete canceledTransactions[chainId][getAccountAddress(account)];
      }

    if (walletPermissions)
      for (const origin of Object.keys(walletPermissions)) {
        for (const key of Object.keys(walletPermissions[origin])) {
          walletPermissions[origin][key as EvmRequestPermission] =
            walletPermissions[origin][key as EvmRequestPermission]!.filter(
              (address) => address !== getAccountAddress(account).toLowerCase(),
            );
        }
      }
  }

  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS,
    pendingTransactions,
  );
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS,
    canceledTransactions,
  );
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
    walletPermissions,
  );

  await encryptAccountsInLocalStorage(mk, savedSeeds);
  return savedSeeds;
};

const deleteAddress = async (
  seedId: number,
  addressId: number,
  accounts: EvmAccount[],
  mk: string,
) => {
  let savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );

  const sourceIndex = savedSeeds.findIndex((seed) => seed.id === seedId);
  const savedSource = savedSeeds[sourceIndex];
  if (!savedSource) return savedSeeds;

  savedSource.accounts = savedSource.accounts.filter(
    (account) => account.id !== addressId,
  );
  if (savedSource.accounts.length === 0) {
    savedSeeds = savedSeeds.filter((seed) => seed.id !== seedId);
  }

  const deletedAccounts = accounts.filter(
    (account) => account.seedId === seedId && account.id === addressId,
  );
  const values = await LocalStorageUtils.getMultipleValueFromLocalStorage([
    LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS,
    LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS,
    LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
  ]);

  let pendingTransactions: EvmPendingTransaction[] = Array.isArray(
    values[LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS],
  )
    ? values[LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS]
    : [];
  let canceledTransactions: UserCanceledTransactions =
    values[LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS];
  let walletPermissions: EvmWalletPermissions =
    values[LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS];

  pendingTransactions = pendingTransactions.filter(
    (transaction) =>
      !deletedAccounts.some(
        (account) =>
          getAccountAddress(account).toLowerCase() ===
          transaction.walletAddress.toLowerCase(),
      ),
  );

  for (const account of deletedAccounts) {
    if (canceledTransactions)
      for (const chainId of Object.keys(canceledTransactions)) {
        delete canceledTransactions[chainId][getAccountAddress(account)];
      }

    if (walletPermissions)
      for (const origin of Object.keys(walletPermissions)) {
        for (const key of Object.keys(walletPermissions[origin])) {
          walletPermissions[origin][key as EvmRequestPermission] =
            walletPermissions[origin][key as EvmRequestPermission]!.filter(
              (address) => address !== getAccountAddress(account).toLowerCase(),
            );
        }
      }
  }

  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_PENDING_TRANSACTIONS,
    pendingTransactions,
  );
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_CANCELED_TRANSACTIONS,
    canceledTransactions,
  );
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
    walletPermissions,
  );

  await encryptAccountsInLocalStorage(mk, savedSeeds);
  return savedSeeds;
};

let rebuildAccountsCache:
  | {
      mk: string;
      accounts: Promise<EvmAccount[]>;
    }
  | undefined;

const invalidateRebuildAccountsCache = () => {
  rebuildAccountsCache = undefined;
};

const countStoredEvmAccounts = (sources: StoredEvmAccountSource[]) =>
  sources.reduce((total, source) => total + source.accounts.length, 0);

const syncPreferOnLegacyDappsWithAccountCount = async (
  previousCount: number,
  nextCount: number,
) => {
  if (previousCount === 0 && nextCount > 0) {
    await EvmSettingsUtils.setPreferOnLegacyDapps(true);
    return;
  }

  if (previousCount > 0 && nextCount === 0) {
    await EvmSettingsUtils.setPreferOnLegacyDapps(null);
  }
};

const encryptAccountsInLocalStorage = async (
  mk: string,
  evmAccountObject: StoredEvmAccountSource[],
) => {
  const previousCount = countStoredEvmAccounts(
    await getAccountsFromLocalStorage(mk),
  );
  const nextCount = countStoredEvmAccounts(evmAccountObject);

  invalidateRebuildAccountsCache();

  const encryptedAccounts = await EncryptUtils.encryptJson(
    { list: evmAccountObject },
    mk,
  );

  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_ACCOUNTS,
    encryptedAccounts,
  );

  await syncPreferOnLegacyDappsWithAccountCount(previousCount, nextCount);

  const { default: AccountSelectorOrderUtils } = await import(
    '@popup/multichain/utils/account-selector-order.utils'
  );
  const AccountUtils = (await import('@popup/hive/utils/account.utils')).default;
  const hiveAccounts = await AccountUtils.getAccountsFromLocalStorage(mk);
  const evmVisibleAccounts = (
    await rebuildAccountsFromLocalStorage(mk)
  ).filter((account) => !account.hide);
  await AccountSelectorOrderUtils.syncDisplayOrderWithAccounts(
    mk,
    hiveAccounts ?? [],
    evmVisibleAccounts,
  );
};

const reencryptAccounts = async (oldMk: string, newMk: string) => {
  const savedSeeds = await getAccountsFromLocalStorage(oldMk);
  invalidateRebuildAccountsCache();
  const encryptedAccounts = await EncryptUtils.encryptJson(
    { list: savedSeeds },
    newMk,
  );
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_ACCOUNTS,
    encryptedAccounts,
  );
};

const getAccountsFromLocalStorage = async (
  mk: string,
  requireDecryption = false,
) => {
  const wallets = await LocalStorageUtils.getValueFromLocalStorage(
    LocalStorageKeyEnum.EVM_ACCOUNTS,
  );

  if (!wallets || Object.keys(wallets).length === 0) return [];
  else {
    const decryptResult = await EncryptUtils.decryptToJsonWithLegacySupport(
      wallets,
      mk,
    );
    if (requireDecryption && !Array.isArray(decryptResult?.list)) {
      throw new Error('EVM account inventory unavailable');
    }
    const decryptedAccounts = (decryptResult?.list ??
      []) as StoredEvmAccountSource[];
    return decryptedAccounts;
  }
};

const rebuildAccountsFromLocalStorageUncached = async (
  mk: string,
  requireDecryption = false,
) => {
  const seeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk, requireDecryption),
  );
  return seeds
    .map((seed) => {
      if (isLedgerSource(seed)) {
        return seed.accounts.map((account) => ({
          order: account.order ?? 0,
          account: {
            ...account,
            wallet: buildLedgerWallet(account),
            seedId: seed.id,
            seedNickname: seed.nickname,
            derivationMode:
              account.derivationMode ??
              EvmLedgerUtils.getDerivationModeFromPath(account.path),
            source: EvmAccountSource.LEDGER,
          } as EvmAccount,
        }));
      }

      if (isImportedSource(seed)) {
        return seed.accounts.map((account) => ({
          order: account.order ?? 0,
          account: {
            ...account,
            wallet: buildImportedWallet(account),
            seedId: seed.id,
            seedNickname: seed.nickname ?? IMPORTED_SOURCE_NICKNAME,
            source: EvmAccountSource.IMPORTED,
          } as EvmAccount,
        }));
      }

      return seed.accounts.map((account) => ({
        order: account.order ?? 0,
        account: {
          ...account,
          wallet: getWalletWithoutMnemonic(seed.seed, account.path),
          seedId: seed.id,
          seedNickname: seed.nickname,
          source: EvmAccountSource.SEED,
        } as EvmAccount,
      }));
    })
    .flat()
    .sort((first, second) => first.order - second.order)
    .map(({ account }) => account);
};

const rebuildAccountsFromLocalStorage = async (mk: string) => {
  if (rebuildAccountsCache?.mk === mk) {
    return rebuildAccountsCache.accounts;
  }

  const accountsPromise = rebuildAccountsFromLocalStorageUncached(mk);
  rebuildAccountsCache = { mk, accounts: accountsPromise };

  try {
    return await accountsPromise;
  } catch (error) {
    if (rebuildAccountsCache?.accounts === accountsPromise) {
      invalidateRebuildAccountsCache();
    }
    throw error;
  }
};

const reorderAccounts = async (
  orderedVisibleAccounts: Pick<EvmAccount, 'id' | 'seedId'>[],
  mk: string,
) => {
  const savedSeeds = normalizeSeedAccountOrders(
    await getAccountsFromLocalStorage(mk),
  );
  const orderedVisibleKeys = orderedVisibleAccounts.map((account) =>
    getEvmAccountOrderKey(account.seedId, account.id),
  );
  const visibleKeys = new Set(orderedVisibleKeys);

  const flattenedAccounts = savedSeeds
    .map((seed) =>
      seed.accounts.map((account) => ({
        key: getEvmAccountOrderKey(seed.id, account.id),
        hidden: !!account.hide,
      })),
    )
    .flat();

  let visibleIndex = 0;
  const mergedOrder = flattenedAccounts.map(({ key, hidden }) => {
    if (hidden || !visibleKeys.has(key)) {
      return key;
    }

    const reorderedKey = orderedVisibleKeys[visibleIndex];
    visibleIndex += 1;
    return reorderedKey ?? key;
  });

  const accountOrderByKey = new Map(
    mergedOrder.map((key, index) => [key, index] as const),
  );

  const reorderedSeeds = savedSeeds.map((seed): StoredEvmAccountSource => {
    if (isLedgerSource(seed)) {
      return {
        ...seed,
        accounts: seed.accounts.map((account) => ({
          ...account,
          order:
            accountOrderByKey.get(getEvmAccountOrderKey(seed.id, account.id)) ??
            account.order,
        })),
      };
    }

    if (isImportedSource(seed)) {
      return {
        ...seed,
        accounts: seed.accounts.map((account) => ({
          ...account,
          order:
            accountOrderByKey.get(getEvmAccountOrderKey(seed.id, account.id)) ??
            account.order,
        })),
      };
    }

    return {
      ...seed,
      accounts: seed.accounts.map((account) => ({
        ...account,
        order:
          accountOrderByKey.get(getEvmAccountOrderKey(seed.id, account.id)) ??
          account.order,
      })),
    };
  });

  await encryptAccountsInLocalStorage(mk, reorderedSeeds);
  return rebuildAccountsFromLocalStorage(mk);
};

const rebuildAccount = (account: EvmAccount) => {
  const mnemonicPhrase = getMnemonicPhraseFromWallet(account.wallet);
  if (!isSeedAccount(account)) {
    return account;
  }

  return {
    ...account,
    wallet: mnemonicPhrase
      ? getWalletWithoutMnemonic(mnemonicPhrase, account.path)
      : account.wallet,
  };
};

const isWalletAddress = async (address: string, chain: EvmChain) => {
  try {
    const provider = await EthersUtils.getProvider(chain);
    const code = await provider.getCode(address);
    if (code === '0x' || code.startsWith('0xef0100')) return true;
    else return false;
  } catch (error) {}
  // if it comes here, then it's not a contract.
  return true;
};

const getStoredWalletPermissions = async (): Promise<EvmWalletPermissions> => {
  return (
    (await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
    )) ?? {}
  );
};

const saveWalletPermissions = async (
  walletPermissions: EvmWalletPermissions,
) => {
  await LocalStorageUtils.saveValueInLocalStorage(
    LocalStorageKeyEnum.EVM_WALLET_PERMISSIONS,
    walletPermissions,
  );
};

const normalizeWalletPermissionEntry = (
  walletPermissions: EvmWalletOriginPermissions = {},
) => {
  const normalizedPermissions = {} as EvmWalletOriginPermissions;

  for (const [permissionKey, addresses] of Object.entries(walletPermissions)) {
    const normalizedAddresses = normalizeEvmAccounts(addresses);
    if (!normalizedAddresses.length) {
      continue;
    }

    normalizedPermissions[permissionKey as EvmRequestPermission] =
      normalizedAddresses;
  }

  return normalizedPermissions;
};

const areWalletPermissionEntriesEqual = (
  left: EvmWalletOriginPermissions = {},
  right: EvmWalletOriginPermissions = {},
) => {
  const permissions = new Set([
    ...Object.keys(left),
    ...Object.keys(right),
  ] as EvmRequestPermission[]);

  for (const permission of permissions) {
    const leftAddresses = left[permission] ?? [];
    const rightAddresses = right[permission] ?? [];

    if (leftAddresses.length !== rightAddresses.length) {
      return false;
    }

    if (
      leftAddresses.some((address, index) => rightAddresses[index] !== address)
    ) {
      return false;
    }
  }

  return true;
};

const getOriginPermissionEntry = (
  origin: string,
  walletPermissions: EvmWalletPermissions,
) => {
  const exactOriginPermissions = walletPermissions[origin];
  if (exactOriginPermissions) {
    const normalizedPermissions = normalizeWalletPermissionEntry(
      exactOriginPermissions,
    );
    walletPermissions[origin] = normalizedPermissions;
    return {
      permissions: normalizedPermissions,
      shouldSave: !areWalletPermissionEntriesEqual(
        exactOriginPermissions,
        normalizedPermissions,
      ),
    };
  }

  const legacyHostname = getHostnameFromUrl(origin);
  if (!legacyHostname || !walletPermissions[legacyHostname]) {
    return {
      permissions: {} as EvmWalletOriginPermissions,
      shouldSave: false,
    };
  }

  const normalizedPermissions = normalizeWalletPermissionEntry(
    walletPermissions[legacyHostname],
  );
  walletPermissions[legacyHostname] = normalizedPermissions;
  walletPermissions[origin] = normalizeWalletPermissionEntry(
    normalizedPermissions,
  );

  return { permissions: walletPermissions[origin], shouldSave: true };
};

const connectWallet = async (walletAddress: string, origin: string) => {
  return addWalletPermission(
    origin,
    EvmRequestPermission.ETH_ACCOUNTS,
    walletAddress,
  );
};

const disconnectWallet = async (walletAddress: string, origin: string) => {
  return removeWalletPermission(
    origin,
    EvmRequestPermission.ETH_ACCOUNTS,
    walletAddress,
  );
};

const setWalletPermissionAddresses = async (
  origin: string,
  permission: EvmRequestPermission,
  addresses: string[],
) => {
  const walletPermissions = await getStoredWalletPermissions();
  const { permissions: originPermissions } = getOriginPermissionEntry(
    origin,
    walletPermissions,
  );
  const normalizedAddresses = normalizeEvmAccounts(addresses);

  if (normalizedAddresses.length) {
    originPermissions[permission] = normalizedAddresses;
  } else {
    delete originPermissions[permission];
  }

  walletPermissions[origin] = originPermissions;
  await saveWalletPermissions(walletPermissions);

  return originPermissions[permission] ?? [];
};

const setConnectedWallets = async (
  origin: string,
  walletAddresses: string[],
) => {
  return setWalletPermissionAddresses(
    origin,
    EvmRequestPermission.ETH_ACCOUNTS,
    walletAddresses,
  );
};

const getConnectedWallets = async (origin: string): Promise<string[]> => {
  const permissions = await getWalletPermissionFull(origin);
  return (
    permissions[EvmRequestPermission.ETH_ACCOUNTS]?.map((address) =>
      address.toLowerCase(),
    ) ?? []
  );
};

const connectMultipleWallet = async (
  walletAddresses: string[],
  origin: string,
) => {
  const connectedWallets = await getConnectedWallets(origin);
  return setConnectedWallets(origin, [...connectedWallets, ...walletAddresses]);
};

const disconnectAllWallets = async (origin: string) => {
  return setConnectedWallets(origin, []);
};

const promoteConnectedWalletAddress = async (walletAddress: string) => {
  const normalizedAddress = normalizeEvmAccounts([walletAddress])[0];
  if (!normalizedAddress) {
    return;
  }

  const walletPermissions = await getStoredWalletPermissions();
  const accountChangeEvents: RoutedEvmEvent[] = [];
  let shouldPersist = false;

  for (const [originKey, permissionEntry] of Object.entries(walletPermissions)) {
    if (!permissionEntry) {
      continue;
    }
    const currentAddresses =
      permissionEntry[EvmRequestPermission.ETH_ACCOUNTS] ?? [];
    const normalizedAddresses = normalizeEvmAccounts(currentAddresses);
    const selectedAddressIndex = normalizedAddresses.indexOf(normalizedAddress);

    if (selectedAddressIndex <= 0) {
      continue;
    }

    permissionEntry[EvmRequestPermission.ETH_ACCOUNTS] = [
      normalizedAddress,
      ...normalizedAddresses.filter((address) => address !== normalizedAddress),
    ];
    const origin = getOriginFromUrl(originKey);
    if (origin) {
      accountChangeEvents.push({
        eventType: EvmEventName.ACCOUNT_CHANGED,
        args: permissionEntry[EvmRequestPermission.ETH_ACCOUNTS],
        scope: { kind: 'origin', origin },
      });
    }
    shouldPersist = true;
  }

  if (shouldPersist) {
    await saveWalletPermissions(walletPermissions);
    await Promise.all(
      accountChangeEvents.map((event) =>
        CommunicationUtils.runtimeSendMessage({
          command: BackgroundCommand.SEND_EVM_EVENT,
          value: event,
        }),
      ),
    );
  }
};

const getWalletPermissionFull = async (origin: string) => {
  const walletPermissions = await getStoredWalletPermissions();
  const { permissions, shouldSave } = getOriginPermissionEntry(
    origin,
    walletPermissions,
  );

  if (shouldSave) {
    await saveWalletPermissions(walletPermissions);
  }

  return permissions;
};

const getWalletPermission = async (origin: string) => {
  return Object.keys(await getWalletPermissionFull(origin));
};

const hasPermission = async (
  origin: string,
  permission: EvmRequestPermission,
) => {
  const walletPermissions = await getWalletPermission(origin);

  return walletPermissions.includes(permission);
};

const addWalletPermission = async (
  origin: string,
  permission: EvmRequestPermission,
  address?: string,
) => {
  const walletPermissions = await getStoredWalletPermissions();
  const { permissions: originPermissions, shouldSave } =
    getOriginPermissionEntry(origin, walletPermissions);
  const currentAddresses = originPermissions[permission] ?? [];
  const normalizedAddress = normalizeEvmAccounts(address ? [address] : [])[0];
  const nextAddresses = normalizedAddress
    ? [...currentAddresses, normalizedAddress]
    : currentAddresses;

  originPermissions[permission] = normalizeEvmAccounts(nextAddresses);
  walletPermissions[origin] = originPermissions;

  if (shouldSave || normalizedAddress !== undefined) {
    await saveWalletPermissions(walletPermissions);
  }

  return originPermissions[permission] ?? [];
};

const removeWalletPermission = async (
  origin: string,
  permission: EvmRequestPermission,
  address?: string,
) => {
  const walletPermissions = await getStoredWalletPermissions();
  const { permissions: originPermissions, shouldSave } =
    getOriginPermissionEntry(origin, walletPermissions);
  const currentAddresses = originPermissions[permission] ?? [];
  const normalizedAddress = normalizeEvmAccounts(address ? [address] : [])[0];

  if (normalizedAddress) {
    originPermissions[permission] = currentAddresses.filter(
      (savedAddress) => savedAddress !== normalizedAddress,
    );
  } else {
    delete originPermissions[permission];
  }

  if (!originPermissions[permission]?.length) {
    delete originPermissions[permission];
  }

  walletPermissions[origin] = originPermissions;
  if (
    shouldSave ||
    normalizedAddress !== undefined ||
    currentAddresses.length
  ) {
    await saveWalletPermissions(walletPermissions);
  }

  return originPermissions[permission] ?? [];
};

const revokeAllPermissions = async (origin: string) => {
  const walletPermissions = await getStoredWalletPermissions();
  getOriginPermissionEntry(origin, walletPermissions);
  walletPermissions[origin] = {} as EvmWalletOriginPermissions;

  await saveWalletPermissions(walletPermissions);
};

const getAllLocalAddresses = async (mk?: string) => {
  const accounts =
    mk === undefined
      ? await rebuildAccountsFromLocalStorage(
          await VaultUtils.getValueFromVault(VaultKey.__MK),
        )
      : await rebuildAccountsFromLocalStorageUncached(mk, true);
  return accounts.map((account) => getAccountAddress(account).toLowerCase());
};
const getAllLocalAccounts = async () => {
  const accounts = await rebuildAccountsFromLocalStorage(
    await VaultUtils.getValueFromVault(VaultKey.__MK),
  );
  return accounts;
};

export const EvmWalletUtils = {
  getWalletFromSeedPhrase,
  deriveWallets,
  createWallet,
  addSeedAndAccounts,
  addLedgerAccounts,
  addImportedWallet,
  getAccountsFromLocalStorage,
  reencryptAccounts,
  rebuildAccountsFromLocalStorage,
  invalidateRebuildAccountsCache,
  isWalletAddress,
  getConnectedWallets,
  setConnectedWallets,
  connectWallet,
  connectMultipleWallet,
  disconnectWallet,
  disconnectAllWallets,
  promoteConnectedWalletAddress,
  hasPermission,
  addWalletPermission,
  removeWalletPermission,
  revokeAllPermissions,
  getWalletPermission,
  getWalletPermissionFull,
  rebuildAccount,
  getAllLocalAddresses,
  addAddressToSeed,
  deleteSeed,
  deleteAddress,
  hideOrShowAddress,
  reorderAccounts,
  updateSeedNickname,
  updateAddressName,
  getAllLocalAccounts,
  getAccountAddress,
  isLedgerAccount,
  isSeedAccount,
  isImportedAccount,
  getWalletFromPrivateKey,
  getEvmAccountsFromFileData,
  mergeImportedEvmAccountsToExistingAccounts,
  importAccountsFromFileData,
};
