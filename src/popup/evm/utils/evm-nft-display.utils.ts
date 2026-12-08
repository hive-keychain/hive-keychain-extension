import {
  EvmErc1155Token,
  EvmErc1155TokenCollectionItem,
  EvmErc721Token,
  EvmErc721TokenCollectionItem,
} from '@popup/evm/interfaces/active-account.interface';
import { EVMSmartContractType } from '@popup/evm/interfaces/evm-tokens.interface';
import {
  getCollectionOwnedQuantity as getSharedCollectionOwnedQuantity,
  getNftContractExplorerUrl,
  getNftDisplayName as getSharedNftDisplayName,
  getNftOwnedQuantity as getSharedNftOwnedQuantity,
  namesMatch,
} from 'hive-keychain-commons/lib/evm/nft-display.utils';

const getNftOwnedQuantity = (
  item: EvmErc721TokenCollectionItem | EvmErc1155TokenCollectionItem,
) => getSharedNftOwnedQuantity(item);

const getCollectionOwnedQuantity = (
  collection: EvmErc721Token | EvmErc1155Token,
) => getSharedCollectionOwnedQuantity(collection);

const getNftDisplayName = (
  item: EvmErc721TokenCollectionItem | EvmErc1155TokenCollectionItem,
  collectionName?: string,
) => getSharedNftDisplayName(item, collectionName);

const formatNftStandard = (type: EVMSmartContractType) => {
  switch (type) {
    case EVMSmartContractType.ERC1155:
      return 'ERC1155';
    case EVMSmartContractType.ERC721:
    case EVMSmartContractType.ERC721Enumerable:
      return 'ERC721';
    default:
      return type;
  }
};

export const EvmNftDisplayUtils = {
  getNftOwnedQuantity,
  getCollectionOwnedQuantity,
  getNftDisplayName,
  formatNftStandard,
  namesMatch,
  getNftContractExplorerUrl,
};
