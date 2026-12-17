import {
  EvmChainQrPayload,
  encodeEvmChainQrPayload,
} from 'hive-keychain-commons/lib/evm/evm-chain-qr.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';

/** Public settings for one saved custom chain. The phone reviews them before saving. */
export const encodeCustomEvmChainQr = (chain: EvmChain): string => {
  const rpcUrls = (chain.rpcs ?? [])
    .map((rpc) => (typeof rpc?.url === 'string' ? rpc.url.trim() : ''))
    .filter((url) => url.length > 0);
  const explorerUrl = chain.blockExplorer?.url?.trim();
  const payload: EvmChainQrPayload = {
    version: 1,
    type: 'keychain_evm_chain',
    chain: {
      name: chain.name,
      chainId: String(chain.chainId),
      symbol: String(chain.mainToken ?? '').trim(),
      rpcUrls,
      ...(explorerUrl ? {explorerUrl} : {}),
      ...(chain.testnet ? {testnet: true} : {}),
    },
  };
  return encodeEvmChainQrPayload(payload);
};
