import { Card } from '@common-ui/card/card.component';
import { EvmRequestMessage } from '@dialog/interfaces/messages.interface';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { EvmCustomToken } from '@popup/evm/interfaces/evm-custom-tokens.interface';
import {
  EVMSmartContractType,
  EvmSmartContractInfoErc20,
} from '@popup/evm/interfaces/evm-tokens.interface';
import {
  EvmCustomErc20Form,
  EvmCustomErc20FormData,
  EvmCustomErc20FormRef,
} from '@popup/evm/pages/home/evm-add-custom-asset-popup/evm-custom-erc20-form.component';
import { EvmChainUtils } from '@popup/evm/utils/evm-chain.utils';
import { Erc20Abi } from '@popup/evm/reference-data/abi.data';
import { EthersUtils } from '@popup/evm/utils/ethers.utils';
import { EvmTokensUtils } from '@popup/evm/utils/evm-tokens.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { ethers } from 'ethers';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EvmOperation } from 'src/dialog/evm/evm-operation/evm-operation';
import { CommunicationUtils } from 'src/utils/communication.utils';
import {
  claimEvmDialogApproval,
  reportFailedEvmDialogApproval,
} from '@dialog/evm/requests/claim-dialog-approval';
import LocalStorageUtils from 'src/utils/localStorage.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
interface WatchAssetOptions {
  address: string;
  symbol?: string;
  decimals?: number;
  image?: string;
}

interface WatchAssetRequest {
  type: string;
  options: WatchAssetOptions;
}

interface Props {
  request: EvmRequest<WatchAssetRequest>;
  data: EvmRequestMessage;
  afterCancel: (requestId: number, tab: number) => void;
}

const getWatchAssetRequest = (
  request: EvmRequest<WatchAssetRequest>,
): WatchAssetRequest | null => {
  const watchAssetRequest = request.params?.[0] as
    | WatchAssetRequest
    | undefined;
  if (
    !watchAssetRequest ||
    watchAssetRequest.type !== EVMSmartContractType.ERC20 ||
    !watchAssetRequest.options ||
    typeof watchAssetRequest.options.address !== 'string'
  ) {
    return null;
  }
  return watchAssetRequest;
};

const isSameTokenAddress = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

const isZeroBalance = (balance: bigint | undefined) =>
  balance !== undefined && balance === BigInt(0);

const readRawErc20Balance = async (
  walletAddress: string,
  chain: EvmChain,
  tokenAddress: string,
) => {
  const provider = await EthersUtils.getProvider(chain);
  const contract = new ethers.Contract(tokenAddress, Erc20Abi, provider);
  const balance = await contract.balanceOf(walletAddress);
  return BigInt(balance.toString());
};

const getActiveWalletAddress = async (fallbackAddress: string) => {
  try {
    const savedActiveAccount =
      await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.EVM_ACTIVE_ACCOUNT_WALLET,
      );
    return typeof savedActiveAccount === 'string' && savedActiveAccount
      ? savedActiveAccount
      : fallbackAddress;
  } catch {
    return fallbackAddress;
  }
};

export const WatchAsset = ({ request, data, afterCancel }: Props) => {
  const [chain, setChain] = useState<EvmChain | null>(null);
  const [alreadyAdded, setAlreadyAdded] = useState(false);
  const [zeroBalance, setZeroBalance] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const formRef = useRef<EvmCustomErc20FormRef>(null);
  const watchAssetRequest = getWatchAssetRequest(request);
  const activeWalletAddress = data.accounts?.[0]?.address ?? '';

  useEffect(() => {
    let mounted = true;

    const loadChain = async () => {
      const chainId =
        request.chainId ??
        (await EvmChainUtils.getLastEvmChainIdForOrigin(data.dappInfo.origin));

      if (!chainId) {
        return;
      }

      const activeChain = await ChainUtils.getChain<EvmChain>(chainId);
      if (!mounted || !activeChain) {
        return;
      }

      setChain(activeChain);

      const tokenAddress = watchAssetRequest?.options.address;
      if (!tokenAddress) {
        setStatusReady(true);
        return;
      }

      const customTokens = await EvmTokensUtils.getCustomTokens(
        activeChain,
        activeWalletAddress,
      );
      if (!mounted) {
        return;
      }

      setAlreadyAdded(
        customTokens.some(
          (token) =>
            token.type === EVMSmartContractType.ERC20 &&
            isSameTokenAddress(token.address, tokenAddress),
        ),
      );

      const walletAddress = await getActiveWalletAddress(activeWalletAddress);
      if (walletAddress) {
        const balance = await EvmTokensUtils.getTokenBalance(
          walletAddress,
          activeChain,
          {
            type: EVMSmartContractType.ERC20,
            contractAddress: tokenAddress,
            decimals: watchAssetRequest?.options.decimals ?? 18,
          } as EvmSmartContractInfoErc20,
        );
        const rawBalance =
          balance?.balance ??
          (await readRawErc20Balance(
            walletAddress,
            activeChain,
            tokenAddress,
          ).catch(() => undefined));
        if (mounted) {
          setZeroBalance(isZeroBalance(rawBalance));
        }
      }

      if (mounted) {
        setStatusReady(true);
      }
    };

    void loadChain();

    return () => {
      mounted = false;
    };
  }, [activeWalletAddress, data.dappInfo.origin, request, watchAssetRequest]);

  const initialForm = useMemo(
    () => ({
      contractAddress: watchAssetRequest?.options.address ?? '',
      symbol: watchAssetRequest?.options.symbol ?? '',
      decimals: watchAssetRequest?.options.decimals ?? '',
      logo: watchAssetRequest?.options.image ?? '',
    }),
    [watchAssetRequest],
  );

  const handleCancel = () => {
    afterCancel(request.request_id, data.tab);
  };

  const handleSave = async (form: EvmCustomErc20FormData) => {
    if (!chain) {
      throw new Error('Missing EVM chain');
    }

    const token: EvmCustomToken = {
      address: form.contractAddress,
      type: EVMSmartContractType.ERC20,
      metadata: {
        type: EVMSmartContractType.ERC20,
        name: form.name,
        symbol: form.symbol,
        decimals: form.decimals,
        logo: form.logo,
      },
    };

    const source = data.dappInfo.requestSource;
    if (!(await claimEvmDialogApproval(source, request.request_id))) {
      throw new Error(I18nUtils.getMessage('bgd_auth_canceled'));
    }
    try {
      await EvmTokensUtils.addCustomToken(chain, activeWalletAddress, token);
    } catch (error) {
      await reportFailedEvmDialogApproval(source, request.request_id);
      throw error;
    }
  };

  const acceptRequest = () => {
    CommunicationUtils.runtimeSendMessage({
      command: BackgroundCommand.SEND_EVM_RESPONSE_TO_SW,
      value: {
        requestId: request.request_id,
        tab: data.tab,
        origin: data.dappInfo.origin,
        requestSource: data.dappInfo.requestSource,
        result: true,
      },
    });
  };

  const handleConfirm = async () => {
    if (alreadyAdded) {
      acceptRequest();
      return;
    }

    const saved = await formRef.current?.submit();
    if (!saved) {
      return;
    }

    acceptRequest();
  };

  return (
    <EvmOperation
      afterCancel={handleCancel}
      request={request}
      domain={data.dappInfo.domain}
      origin={data.dappInfo.origin}
      requestSource={data.dappInfo.requestSource}
      tab={data.tab}
      title={I18nUtils.getMessage(
        alreadyAdded
          ? 'evm_watch_asset_already_added_title'
          : 'evm_watch_asset_title',
      )}
      caption={I18nUtils.getMessage(
        alreadyAdded
          ? 'evm_watch_asset_already_added_caption'
          : 'evm_watch_asset_caption',
        [data.dappInfo.domain],
      )}
      onConfirm={handleConfirm}
      confirmDisabled={!chain || !watchAssetRequest || !statusReady}
      bottomPanel={
        chain &&
        watchAssetRequest && (
          <Card className="watch-asset-card evm-add-custom-asset-popup">
            {alreadyAdded ? null : (
              <EvmCustomErc20Form
                ref={formRef}
                chain={chain}
                walletAddress={activeWalletAddress}
                initialForm={initialForm}
                autoResolveContract
                renderFooter={false}
                notice={
                  zeroBalance
                    ? I18nUtils.getMessage('evm_watch_asset_zero_balance')
                    : undefined
                }
                onSave={handleSave}
              />
            )}
          </Card>
        )
      }
    />
  );
};
