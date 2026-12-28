import { Card } from '@common-ui/card/card.component';
import { EvmOperation } from '@dialog/evm/evm-operation/evm-operation';
import { EvmTransactionWarningsComponent } from '@dialog/evm/requests/transaction-warnings/transaction-warning.component';
import { useTransactionHook } from '@dialog/evm/requests/transaction-warnings/transaction.hook';
import { EvmRequestMessage } from '@dialog/interfaces/messages.interface';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { ChainListOrgChain } from '@popup/evm/interfaces/chain-list-org.interface';
import { AddChainRequest } from '@popup/evm/interfaces/evm-requests.interfaces';
import { CustomEvmChainForm } from '@popup/evm/pages/home/settings/evm-custom-chains/custom-evm-chain-form.component';
import {
  EvmTransactionType,
  TransactionConfirmationFields,
} from '@popup/evm/interfaces/evm-transactions.interface';
import { ChainListOrgUtils } from '@popup/evm/utils/chain-list-org.utils';
import { EvmLightNodeUtils } from '@popup/evm/utils/evm-light-node.utils';
import { EvmRpcUrlUtils } from '@popup/evm/utils/evm-rpc-url.utils';
import { EvmRpcUtils } from '@popup/evm/utils/evm-rpc.utils';
import { EvmInputDisplayType } from '@popup/evm/utils/evm-transaction-parser.utils';
import {
  BlockExplorerType,
  ChainType,
  EvmChain,
} from '@popup/multichain/interfaces/chains.interface';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import React, { useEffect, useState } from 'react';
import { LoadingComponent } from 'src/common-ui/loading/loading.component';
import { CommunicationUtils } from 'src/utils/communication.utils';
import {
  claimEvmDialogApproval,
  reportFailedEvmDialogApproval,
} from '@dialog/evm/requests/claim-dialog-approval';
import { I18nUtils } from 'src/utils/i18n.utils';
interface Props {
  request: EvmRequest<AddChainRequest>;
  data: EvmRequestMessage;
  afterCancel: (requestId: number, tab: number) => void;
}

export const AddChain = (props: Props) => {
  const { request, data } = props;
  const transactionHook = useTransactionHook(data, request);

  const addChainRequest = request.params[0] as AddChainRequest;
  const chainName = addChainRequest.chainName ?? '';
  const nativeCurrencySymbol = addChainRequest.nativeCurrency?.symbol ?? '';

  const [isUpdatingChain, setIsUpdatingChain] = useState<boolean>();
  const [defaultChainToAdd, setDefaultChainToAdd] = useState<EvmChain>();
  const [chainListChainToAdd, setChainListChainToAdd] = useState<EvmChain>();
  const [isResolvingRequestedChain, setIsResolvingRequestedChain] =
    useState(true);
  const [rpcValidationPending, setRpcValidationPending] = useState(true);
  const [validatedDappRpcUrls, setValidatedDappRpcUrls] = useState<
    string[] | undefined
  >();
  const dappBlockExplorerUrl = addChainRequest.blockExplorerUrls?.find((url) =>
    EvmRpcUrlUtils.isValidHttpsRpcUrl(url),
  );

  const dappRpcUrlsForDisplay =
    validatedDappRpcUrls ??
    addChainRequest.rpcUrls.filter((url) =>
      EvmRpcUrlUtils.isValidHttpsRpcUrl(url),
    );
  const initialChain: EvmChain = {
    name: chainName,
    type: ChainType.EVM,
    mainToken: nativeCurrencySymbol,
    defaultTransactionType: EvmTransactionType.EIP_1559,
    logo: addChainRequest.iconUrls?.[0] || '',
    chainId: addChainRequest.chainId,
    rpcs: dappRpcUrlsForDisplay.map((url, index) => ({
      url,
      isDefault: index === 0,
    })),
    blockExplorer: {
      url: dappBlockExplorerUrl || '',
      type: BlockExplorerType.BLOCKSCOUT,
    },
    blockExplorerApi: { url: '', type: BlockExplorerType.BLOCKSCOUT },
  };

  useEffect(() => {
    init();
  }, [request]);

  const getChainListChainId = (): number => {
    return Number(BigInt(addChainRequest.chainId));
  };

  const getValidDappRpcUrls = async (
    forceRefresh: boolean = false,
  ): Promise<string[]> => {
    if (!forceRefresh && validatedDappRpcUrls !== undefined) {
      return validatedDappRpcUrls;
    }
    const rpcUrls = await EvmRpcUtils.filterValidRpcsForChainId(
      addChainRequest.rpcUrls,
      addChainRequest.chainId,
    );
    setValidatedDappRpcUrls(rpcUrls);
    return rpcUrls;
  };

  const assertHasValidRpcUrls = (rpcUrls: string[]): void => {
    if (rpcUrls.length === 0) {
      throw new Error('no_valid_rpc_for_chain_id');
    }
  };

  const getRpcs = (rpcUrls: string[]) =>
    rpcUrls.map((url, index) => ({
      url,
      isDefault: index === 0,
    }));

  const getUniqueRpcUrls = (rpcUrls: string[]): string[] => {
    return [...new Set(rpcUrls)];
  };

  const getValidatedRpcUrls = (): string[] => {
    return getUniqueRpcUrls([
      ...(validatedDappRpcUrls ?? []),
      ...(chainListChainToAdd?.rpcs.map((rpc) => rpc.url) ?? []),
    ]);
  };

  const getChainWithValidatedRpcs = async (
    evmChain: EvmChain,
    dappRpcUrls: string[],
  ): Promise<EvmChain> => {
    const validChainRpcUrls = await EvmRpcUtils.filterValidRpcsForChainId(
      evmChain.rpcs.map((rpc) => rpc.url),
      addChainRequest.chainId,
    );
    const rpcUrls = getUniqueRpcUrls([...validChainRpcUrls, ...dappRpcUrls]);
    return {
      ...evmChain,
      rpcs: getRpcs(rpcUrls),
    };
  };

  const handleCancel = () => {
    props.afterCancel(request.request_id, data.tab);
  };

  const init = async () => {
    transactionHook.setLoading(true);
    transactionHook.setReady(false);
    setIsResolvingRequestedChain(true);
    setRpcValidationPending(true);
    setIsUpdatingChain(undefined);
    setValidatedDappRpcUrls(undefined);
    const validDappRpcUrlsPromise = getValidDappRpcUrls(true);
    const setupChains = await ChainUtils.getSetupChains();
    setDefaultChainToAdd(undefined);
    setChainListChainToAdd(undefined);
    let validDappRpcUrls: string[];
    let displayChain: EvmChain | undefined;
    const setupChain = setupChains.find(
      (chain) =>
        chain.chainId.toLowerCase() === addChainRequest.chainId.toLowerCase(),
    ) as EvmChain | undefined;
    if (setupChain) {
      validDappRpcUrls = await validDappRpcUrlsPromise;
      displayChain = setupChain;
      setIsUpdatingChain(true);
    } else {
      const defaultChain = await ChainUtils.getChainFromDefaultChains<EvmChain>(
        addChainRequest.chainId,
      );
      if (defaultChain) {
        validDappRpcUrls = await validDappRpcUrlsPromise;
        displayChain = defaultChain;
        setDefaultChainToAdd(defaultChain);
      } else {
        setIsUpdatingChain(false);
        setIsResolvingRequestedChain(false);
        const chainListChainPromise = ChainListOrgUtils.findByChainId(
          getChainListChainId(),
        ).catch(() => undefined as ChainListOrgChain | undefined);
        const [resolvedDappRpcUrls, chainListChain] = await Promise.all([
          validDappRpcUrlsPromise,
          chainListChainPromise,
        ]);
        validDappRpcUrls = resolvedDappRpcUrls;
        const chainListEvmChain = chainListChain
          ? ChainListOrgUtils.getEvmChain(
              chainListChain,
              addChainRequest.chainId,
            )
          : undefined;
        const chainListChainForForm = chainListEvmChain
          ? await getChainWithValidatedRpcs(chainListEvmChain, validDappRpcUrls)
          : undefined;
        setChainListChainToAdd(chainListChainForForm);
        displayChain = chainListChainForForm;
      }
      setIsUpdatingChain(false);
    }
    const fields: TransactionConfirmationFields = { otherFields: [] };

    fields.otherFields.push({
      name: 'evm_chain_name',
      value: displayChain?.name ?? chainName,
      type: EvmInputDisplayType.STRING,
    });
    fields.otherFields.push({
      name: 'evm_chain_id',
      value: addChainRequest.chainId,
      type: EvmInputDisplayType.STRING,
    });
    fields.otherFields.push({
      name: 'evm_chain_symbol',
      value: displayChain?.mainToken ?? nativeCurrencySymbol,
      type: EvmInputDisplayType.STRING,
    });
    const displayedRpcUrls = getUniqueRpcUrls([
      ...(displayChain?.rpcs.map((rpc) => rpc.url) ?? validDappRpcUrls),
      ...validDappRpcUrls,
    ]);
    fields.otherFields.push({
      name: 'evm_chain_rpcs',
      value: displayedRpcUrls.join(', '),
      type: EvmInputDisplayType.LONG_TEXT,
    });

    transactionHook.setFields(fields);
    setIsResolvingRequestedChain(false);
    setRpcValidationPending(false);
    setTimeout(() => {
      transactionHook.setReady(true);
      transactionHook.setLoading(false);
    }, 250);
  };

  const applyChainApproval = async (apply: () => Promise<void>) => {
    const source = data.dappInfo.requestSource;
    if (!(await claimEvmDialogApproval(source, request.request_id))) {
      throw new Error(I18nUtils.getMessage('bgd_auth_canceled'));
    }
    try {
      await apply();
    } catch {
      await reportFailedEvmDialogApproval(source, request.request_id);
      return;
    }
    sendSuccessResponse();
  };

  const addDefaultChain = async () => {
    if (defaultChainToAdd) {
      const validDappRpcUrls = await getValidDappRpcUrls();
      assertHasValidRpcUrls(validDappRpcUrls);
      await applyChainApproval(async () => {
        await ChainUtils.addChainToSetupChains(defaultChainToAdd);
        await EvmRpcUtils.addCustomRpcsFromList(
          validDappRpcUrls,
          defaultChainToAdd,
        );
        if (defaultChainToAdd.isCustom !== true) {
          await EvmLightNodeUtils.reconcileRegistrationState();
        }
      });
    }
  };

  const updateChain = async () => {
    const chain = await ChainUtils.getChain<EvmChain>(addChainRequest.chainId);
    const validDappRpcUrls = await getValidDappRpcUrls();
    assertHasValidRpcUrls(validDappRpcUrls);
    await applyChainApproval(() =>
      EvmRpcUtils.addCustomRpcsFromList(validDappRpcUrls, chain),
    );
  };

  const sendSuccessResponse = () => {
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

  const handleSubmitNewChain = async (
    chain: EvmChain,
    submission?: { validatedRpcUrls: string[] },
  ) => {
    const submittedRpcUrls = getUniqueRpcUrls(
      chain.rpcs.map((rpc) => rpc.url.trim()).filter(Boolean),
    );
    EvmRpcUrlUtils.assertValidHttpsRpcUrls(submittedRpcUrls);

    const rpcUrls = submission
      ? submittedRpcUrls.filter((rpcUrl) =>
          submission.validatedRpcUrls.includes(rpcUrl),
        )
      : await EvmRpcUtils.filterValidRpcsForChainId(
          submittedRpcUrls,
          chain.chainId,
        );
    assertHasValidRpcUrls(rpcUrls);

    let chainToSave = chain;
    if (chainListChainToAdd) {
      chainToSave = {
        ...chainListChainToAdd,
        name: chain.name,
        mainToken: chain.mainToken,
        logo: chain.logo,
        testnet: chain.testnet,
        defaultTransactionType: chain.defaultTransactionType,
        ...(chain.blockExplorer
          ? { blockExplorer: chain.blockExplorer }
          : {}),
        rpcs: getRpcs(rpcUrls),
      };
    } else {
      chainToSave = {
        ...chain,
        rpcs: getRpcs(rpcUrls),
      };
    }
    await applyChainApproval(async () => {
      await ChainUtils.addCustomChain(chainToSave);
      await EvmRpcUtils.addCustomRpcsFromList(rpcUrls, chainToSave);
      await EvmRpcUtils.setActiveRpc(chainToSave.rpcs[0], chainToSave);
    });
  };

  const handleConfirm = async () => {
    if (isUpdatingChain) {
      await updateChain();
    } else {
      await addDefaultChain();
    }
  };

  if (isResolvingRequestedChain) {
    return <LoadingComponent hide={false} />;
  }

  if (isUpdatingChain === false && !defaultChainToAdd) {
    return (
      <div className="request-add-custom-chain-page">
        <Card className="request-add-custom-chain-card">
          <div className="title">
            {I18nUtils.getMessage('evm_add_chain')}
          </div>
          <div className="caption">
            {I18nUtils.getMessage('evm_add_chain_caption', [
              data.dappInfo.domain,
            ])}
          </div>
          <CustomEvmChainForm
            onCancel={handleCancel}
            onSubmit={handleSubmitNewChain}
            initialChain={chainListChainToAdd ?? initialChain}
            rpcValidationPending={rpcValidationPending}
            validatedRpcUrls={getValidatedRpcUrls()}
            submitLabel="dialog_confirm"
          />
        </Card>
      </div>
    );
  }

  return (
    <EvmOperation
      request={request}
      domain={data.dappInfo.domain}
      origin={data.dappInfo.origin}
      requestSource={data.dappInfo.requestSource}
      tab={data.tab}
      afterCancel={handleCancel}
      title={I18nUtils.getMessage(
        isUpdatingChain ? 'evm_update_chain' : 'evm_add_chain',
      )}
      onConfirm={handleConfirm}
      caption={I18nUtils.getMessage(
        isUpdatingChain ? 'evm_update_chain_caption' : 'evm_add_chain_caption',
        [data.dappInfo.domain],
      )}
      fields={<EvmTransactionWarningsComponent warningHook={transactionHook} />}
      bottomPanel={<></>}
      transactionHook={transactionHook}></EvmOperation>
  );
};
