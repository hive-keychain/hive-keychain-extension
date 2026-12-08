import { ethers } from 'ethers';
import { createEvmAddressUtils } from 'hive-keychain-commons/lib/evm/address.utils';

export const EvmAddressUtils = createEvmAddressUtils(ethers.isAddress);
