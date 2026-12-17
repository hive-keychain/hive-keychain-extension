import { ChainType } from '@popup/multichain/interfaces/chains.interface';
import { encodeCustomEvmChainQr } from '@popup/evm/utils/evm-chain-qr-export.utils';
import {
  EVM_CHAIN_QR_PREFIX,
  decodeEvmChainQrPayload,
} from 'hive-keychain-commons/lib/evm/evm-chain-qr.utils';

describe('encodeCustomEvmChainQr', () => {
  it('encodes the saved custom chain for the mobile form', () => {
    const url = encodeCustomEvmChainQr({
      name: 'Local',
      type: ChainType.EVM,
      logo: '',
      chainId: '0x3e7',
      mainToken: 'LOC',
      rpcs: [{ url: 'https://rpc.example', isDefault: true }],
      blockExplorer: { url: 'https://explorer.example' },
      testnet: true,
      isCustom: true,
      defaultTransactionType: 'EIP1559' as any,
    });
    expect(url.startsWith(EVM_CHAIN_QR_PREFIX)).toBe(true);
    expect(decodeEvmChainQrPayload(url)?.chain).toEqual({
      name: 'Local',
      chainId: '0x3e7',
      symbol: 'LOC',
      rpcUrls: ['https://rpc.example'],
      explorerUrl: 'https://explorer.example',
      testnet: true,
    });
  });
});
