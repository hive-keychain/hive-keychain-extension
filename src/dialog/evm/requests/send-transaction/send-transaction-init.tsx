import {
  EvmSmartContractInfo,
  EvmSmartContractInfoErc20,
  EVMSmartContractType,
} from '@popup/evm/interfaces/evm-tokens.interface';
import {
  EvmTransactionType,
  EvmTransactionVerificationInformation,
  EvmTransactionWarningLevel,
  EvmTransactionWarningType,
  ProviderTransactionData,
  TransactionConfirmationField,
  TransactionConfirmationFields,
} from '@popup/evm/interfaces/evm-transactions.interface';
import { EvmAccountOrPublic } from '@popup/evm/interfaces/wallet.interface';
import { EvmTokenLogo } from '@popup/evm/pages/home/evm-token-logo/evm-token-logo.component';
import { SafeImage } from 'src/common-ui/safe-image/safe-image.component';
import { EthersUtils } from '@popup/evm/utils/ethers.utils';
import { EvmAccountUtils } from '@popup/evm/utils/evm-account.utils';
import { EvmAddressesUtils } from '@popup/evm/utils/evm-addresses.utils';
import { EvmFormatUtils } from '@popup/evm/utils/evm-format.utils';
import { EvmLedgerUtils } from '@popup/evm/utils/evm-ledger.utils';
import { EvmLightNodeUtils } from '@popup/evm/utils/evm-light-node.utils';
import { EvmTokensUtils } from '@popup/evm/utils/evm-tokens.utils';
import {
  EvmInputDisplayType,
  EvmTransactionParserUtils,
} from '@popup/evm/utils/evm-transaction-parser.utils';
import { EvmSpendingPermissionUtils } from '@popup/evm/utils/evm-spending-permission.utils';
import {
  EvmSwapAmountLeg,
  EvmSwapPreviewInput,
  EvmSwapPreviewUtils,
} from '@popup/evm/utils/evm-swap-preview.utils';
import { EvmNFTUtils } from '@popup/evm/utils/nft.utils';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import Decimal from 'decimal.js';
import { ethers } from 'ethers';
import React from 'react';
import { EvmAddressComponent } from 'src/common-ui/evm/evm-address/evm-address.component';
import {
  formatDecodedArgumentDisplayValue,
  isUnknownErc20Precision,
} from 'src/dialog/evm/requests/send-transaction/send-transaction-argument-format';
import {
  formatDecodedTupleForConfirmationField,
  isTupleAbiInput,
  type AbiParamFragment,
} from 'src/dialog/evm/requests/send-transaction/send-transaction-decoded-tuple';
import type { RunSendTransactionInitParams } from 'src/dialog/evm/requests/send-transaction/send-transaction.types';
import {
  removeMatchingFromField,
  reorderEvmConfirmationFields,
} from 'src/dialog/evm/requests/transaction-warnings/transaction-field-order.utils';
import Logger from 'src/utils/logger.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
const renderCopyableFormattedAddress = (
  address: string,
  chainId: string,
  localAccounts: EvmAccountOrPublic[],
  prefix?: React.ReactNode,
) => (
  <EvmAddressComponent
    address={address}
    chainId={chainId}
    canCopy
    prefix={prefix}
    localAccounts={localAccounts}
  />
);

const getSmartContractAddressPrefix = (tokenInfo: EvmSmartContractInfo) => {
  if (
    tokenInfo.logo?.trim() ||
    tokenInfo.name?.trim() ||
    tokenInfo.symbol?.trim()
  ) {
    return <EvmTokenLogo tokenInfo={tokenInfo} />;
  }

  return undefined;
};

const formatExactDecimalWithCommas = (
  value: string,
  decimals: number,
  removeTrailingZeros = false,
) => {
  const parts = new Decimal(value).toFixed(decimals).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let finalNumber = parts.join('.');

  if (removeTrailingZeros) {
    finalNumber = finalNumber.replace(
      /^([\d,]+)$|^([\d,]+)\.0*$|^([\d,]+\.[0-9]*?)0*$/,
      '$1$2$3',
    );
  }

  return finalNumber;
};

export const formatMainTokenWeiAmount = (
  value: ethers.BigNumberish,
  symbol?: string,
) =>
  `${formatExactDecimalWithCommas(
    ethers.formatEther(value),
    18,
    true,
  )} ${symbol ?? ''}`.trim();

const ERC20_METADATA_ABI = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
];

const readErc20Metadata = async (
  provider: ethers.Provider,
  address: string,
): Promise<{ symbol?: string; decimals?: number }> => {
  try {
    const contract = new ethers.Contract(address, ERC20_METADATA_ABI, provider);
    const [symbol, decimals] = await Promise.all([
      contract.symbol(),
      contract.decimals(),
    ]);
    const parsedDecimals = Number(decimals);
    return {
      symbol:
        typeof symbol === 'string' && symbol.trim() ? symbol.trim() : undefined,
      decimals:
        Number.isInteger(parsedDecimals) &&
        parsedDecimals >= 0 &&
        parsedDecimals <= 255
          ? parsedDecimals
          : undefined,
    };
  } catch {
    return {};
  }
};

const buildFallbackErc20TokenInfo = (
  chainId: string,
  contractAddress: string,
  metadata: { symbol?: string; decimals?: number },
): EvmSmartContractInfoErc20 => ({
  type: EVMSmartContractType.ERC20,
  chainId: String(chainId),
  contractAddress,
  name: '',
  symbol: metadata.symbol ?? '',
  logo: '',
  backgroundColor: '',
  priceUsd: 0,
  decimals: metadata.decimals ?? 0,
  ...(metadata.decimals == null ? { decimalsUnknown: true as const } : {}),
  validated: 0,
  isProxy: false,
  proxyTarget: null,
  possibleSpam: false,
  verifiedContract: false,
});

const getKnownTokenDecimals = (
  usedToken: EvmSmartContractInfo,
): number | undefined => {
  if (isUnknownErc20Precision(usedToken)) return undefined;
  if (usedToken.type === EVMSmartContractType.ERC20) {
    return (usedToken as EvmSmartContractInfoErc20).decimals;
  }
  return 18;
};

const toHumanTokenAmount = (
  rawAmount: string | number | bigint,
  decimals: number,
) =>
  new Decimal(rawAmount.toString())
    .div(new Decimal(10).pow(decimals))
    .toNumber();

const appendUnknownTokenPrecisionWarning = (
  field: TransactionConfirmationField,
  usedToken: EvmSmartContractInfo,
): TransactionConfirmationField => {
  if (
    !isUnknownErc20Precision(usedToken) ||
    (field.type !== EvmInputDisplayType.BALANCE &&
      field.name !== 'evm_operation_amount')
  ) {
    return field;
  }

  return {
    ...field,
    warnings: [
      ...(field.warnings ?? []),
      {
        ignored: false,
        level: EvmTransactionWarningLevel.MEDIUM,
        message: 'evm_warning_unknown_token_precision',
        type: EvmTransactionWarningType.BASE,
        warningKey: 'unknownTokenPrecision',
      },
    ],
  };
};

const formatSwapAmountLeg = async (
  leg: EvmSwapAmountLeg,
  provider: ethers.Provider,
  nativeSymbol: string | undefined,
  metadataCache: Map<string, Promise<{ symbol?: string; decimals?: number }>>,
): Promise<string> => {
  if (leg.native) {
    return formatMainTokenWeiAmount(leg.raw, nativeSymbol);
  }
  if (!leg.tokenAddress) {
    return leg.raw.toString();
  }

  const cacheKey = leg.tokenAddress.toLowerCase();
  let pending = metadataCache.get(cacheKey);
  if (!pending) {
    pending = readErc20Metadata(provider, leg.tokenAddress);
    metadataCache.set(cacheKey, pending);
  }
  const metadata = await pending;
  if (metadata.decimals == null) {
    return `${leg.raw.toString()} ${metadata.symbol ?? leg.tokenAddress}`;
  }

  const human = new Decimal(leg.raw.toString()).div(
    new Decimal(10).pow(metadata.decimals),
  );
  return `${EvmFormatUtils.formatTokenBalance(human, metadata.decimals)} ${
    metadata.symbol ?? leg.tokenAddress
  }`;
};

type SwapPreviewFragment = {
  name: string;
  type: string;
  components?: ReadonlyArray<SwapPreviewFragment> | null;
};

const toSwapPreviewInputs = (
  inputs: ReadonlyArray<SwapPreviewFragment>,
): EvmSwapPreviewInput[] =>
  inputs.map((input) => ({
    name: input.name,
    type: input.type,
    components: input.components
      ? toSwapPreviewInputs(input.components)
      : undefined,
  }));

const getNativePaymentValue = (
  decodedValue: ethers.BigNumberish | null | undefined,
  requestValue: ethers.BigNumberish | null | undefined,
) => {
  const decodedValueIsPositive =
    decodedValue != null && ethers.toBigInt(decodedValue) > BigInt(0);
  const value = decodedValueIsPositive ? decodedValue : requestValue;

  if (value == null || ethers.toBigInt(value) <= BigInt(0)) {
    return null;
  }

  return value;
};

const getDecodedFieldName = (
  tokenType: EVMSmartContractType | null,
  methodName: string,
  inputName: string,
  inputType: string,
  inputIndex: number,
) => {
  const normalizedMethodName = methodName.toLowerCase();
  const normalizedTokenType = `${tokenType ?? ''}`.toUpperCase();
  const normalizedInputType = `${inputType ?? ''}`.toLowerCase();
  const isErc721Like =
    normalizedTokenType.includes('ERC721') ||
    normalizedTokenType.includes('ERC721_ENUMERABLE');
  const isNft = isErc721Like || normalizedTokenType.includes('ERC1155');

  if (inputName === 'numberOfTokens') {
    return 'evm_nft_number_of_tokens';
  }

  if (isErc721Like && normalizedMethodName === 'approve' && inputIndex === 0) {
    return 'evm_operation_to';
  }

  if (
    isErc721Like &&
    normalizedMethodName === 'approve' &&
    (inputIndex === 1 ||
      normalizedInputType.startsWith('uint') ||
      ['amount', 'tokenid', 'id'].includes(inputName.toLowerCase()))
  ) {
    return 'evm_nft_token_id';
  }

  const erc20FieldName = EvmTransactionParserUtils.getErc20DecodedFieldName(
    methodName,
    inputName,
  );
  if (erc20FieldName) {
    return erc20FieldName;
  }

  if (
    isNft &&
    normalizedMethodName === 'setapprovalforall' &&
    (inputName === 'approved' || inputName === '_approved')
  ) {
    return 'evm_nft_approve_all';
  }

  return inputName?.trim() ? inputName : `param ${inputIndex + 1}`;
};

const shouldDisplayDecodedField = (
  tokenType: EVMSmartContractType | null,
  methodName: string,
  inputIndex: number,
) => {
  const normalizedMethodName = methodName.toLowerCase();
  const normalizedTokenType = `${tokenType ?? ''}`.toUpperCase();
  const isErc721Like =
    normalizedTokenType.includes('ERC721') ||
    normalizedTokenType.includes('ERC721_ENUMERABLE');

  if (isErc721Like && normalizedMethodName === 'approve') {
    return inputIndex <= 1;
  }

  return true;
};

const isNftTokenType = (tokenType?: EVMSmartContractType | null) => {
  const normalizedTokenType = `${tokenType ?? ''}`.toUpperCase();
  return (
    normalizedTokenType.includes('ERC721') ||
    normalizedTokenType.includes('ERC721_ENUMERABLE') ||
    normalizedTokenType.includes('ERC1155')
  );
};

const getDecodedFieldTokenType = (
  contractType: EVMSmartContractType | null,
  usedTokenType: EVMSmartContractType,
) => {
  if (isNftTokenType(usedTokenType)) return usedTokenType;
  return contractType ?? usedTokenType;
};

const appendLedgerClearSigningWarning = (
  field: TransactionConfirmationField,
  account: EvmAccountOrPublic | undefined,
  data: string | undefined,
): TransactionConfirmationField => {
  const warning = EvmLedgerUtils.getClearSigningFallbackWarning(account, data);
  if (!warning) return field;

  return {
    ...field,
    warnings: [...(field.warnings ?? []), warning],
  };
};

export async function runSendTransactionInit(
  initParams: RunSendTransactionInitParams,
): Promise<void> {
  const { request, data, accounts, transactionHook, onCopyAddress, setters } =
    initParams;
  const {
    setChain,
    setSelectedAccount,
    setCaption,
    setTokenInfo,
    setReceiver,
    setTransferAmount,
    setShouldDisplayBalanceChange,
    setTransactionData,
    setPrefetchedMainTokenFromInit,
  } = setters;

  transactionHook.setLoading(true);
  transactionHook.setReady(false);
  transactionHook.setSecurityCheckPending(true);
  let transactionConfirmationFields = {} as TransactionConfirmationFields;
  let lastTransactionInfo: EvmTransactionVerificationInformation | undefined;

  try {
    const chainTmp = await ChainUtils.getChain<EvmChain>(
      request.params[0].chainId ?? request.chainId!,
    );

    setChain(chainTmp as EvmChain);

    const params = request.params[0];
    let resolvedReceiver: string | null = null;
    let resolvedTransferAmount: number | undefined;

    const usedAccount = accounts.find(
      (account) =>
        EvmAccountUtils.getEvmAccountAddress(
          account as EvmAccountOrPublic,
        ).toLowerCase() === params.from.toLowerCase(),
    );
    const usedAccountAddress = usedAccount
      ? EvmAccountUtils.getEvmAccountAddress(usedAccount as EvmAccountOrPublic)
      : undefined;

    const contractPromise =
      params.data && params.to
        ? EvmLightNodeUtils.getContract(chainTmp.chainId, params.to).catch(
            (error) => {
              Logger.error(
                'Failed to fetch contract metadata from light node; falling back to bundled decoding',
                error,
              );
              return null;
            },
          )
        : undefined;
    const providerPromise = EthersUtils.getProvider(chainTmp as EvmChain);
    const mainTokenPromise = EvmTokensUtils.getMainTokenInfo(
      (chainTmp as EvmChain)!,
    ) as Promise<EvmSmartContractInfo>;
    const pendingTransactionWarningPromise =
      transactionHook.initPendingTransactionWarning(
        usedAccountAddress ?? params.from,
        chainTmp as EvmChain,
      );
    const usedAccountInputPromise = usedAccountAddress
      ? transactionHook.getWalletAddressInput(
          usedAccountAddress,
          chainTmp.chainId,
          {} as EvmTransactionVerificationInformation,
          accounts,
          'dialog_account',
        )
      : Promise.resolve(null);

    let tData = {
      data: params.data ?? '',
      from: params.from,
      gasLimit: params.gasLimit,
      gasPrice: params.gasPrice,
      maxFeePerGas: params.maxFeePerGas,
      maxPriorityFeePerGas: params.maxPriorityFeePerGas,
      accessList: params.accessList,
      to: params.to,
      type: params.type ?? (chainTmp as EvmChain)?.defaultTransactionType,
      value: params.value,
    } as ProviderTransactionData;

    const mainToken = await mainTokenPromise;
    setPrefetchedMainTokenFromInit(mainToken);
    setTokenInfo(mainToken);
    setTransferAmount(
      new Decimal(ethers.toBigInt(params?.value ?? '0').toString())
        .div(new Decimal(EvmFormatUtils.WEI))
        .toNumber(),
    );
    setShouldDisplayBalanceChange(true);
    setTransactionData(tData);

    if (usedAccount && usedAccountAddress) {
      const { wallet: _omitWallet, ...rest } = usedAccount as any;
      setSelectedAccount({ ...rest, address: usedAccountAddress });
    }

    transactionConfirmationFields.otherFields = [];
    if (chainTmp) {
      transactionConfirmationFields.otherFields.push({
        type: EvmInputDisplayType.STRING,
        name: 'evm_chain',
        value: (
          <div className="value-content">
            <EvmTokenLogo tokenInfo={mainToken} />
            <div className="chain-container">
              <div className="chain-name">{chainTmp.name}</div>
            </div>
          </div>
        ),
      });
    }
    transactionConfirmationFields.otherFields.push(
      transactionHook.buildInitialDomainField(),
    );
    if (usedAccountAddress) {
      transactionConfirmationFields.otherFields.push({
        address: usedAccountAddress,
        name: 'dialog_account',
        type: EvmInputDisplayType.WALLET_ADDRESS,
        value: renderCopyableFormattedAddress(
          usedAccountAddress,
          chainTmp.chainId,
          accounts,
        ),
        warnings: [],
      });
    }
    if (params.data && params.to) {
      transactionConfirmationFields.operationName = I18nUtils.getMessage(
        'dialog_evm_decrypt_send_transaction_title',
      );
      transactionConfirmationFields.otherFields.push({
        address: params.to,
        name: 'evm_operation_smart_contract_address',
        type: EvmInputDisplayType.CONTRACT_ADDRESS,
        value: renderCopyableFormattedAddress(
          params.to,
          chainTmp.chainId,
          accounts,
        ),
        warnings: [],
      });
      transactionConfirmationFields.otherFields.push({
        name: 'evm_transaction_data',
        type: EvmInputDisplayType.LONG_TEXT,
        value: params.data,
      });
    } else if (!params.data && params.to) {
      transactionConfirmationFields.operationName =
        I18nUtils.getMessage('evm_operation_transfer');
      transactionConfirmationFields.mainTokenAmount = {
        name: 'evm_main_token_amount',
        type: EvmInputDisplayType.BALANCE,
        value: formatMainTokenWeiAmount(
          params.value,
          (chainTmp as EvmChain)?.mainToken,
        ),
      };
      transactionConfirmationFields.otherFields.push({
        address: params.to,
        name: 'evm_operation_to',
        type: EvmInputDisplayType.WALLET_ADDRESS,
        value: renderCopyableFormattedAddress(
          params.to,
          chainTmp.chainId,
          accounts,
        ),
        warnings: [],
      });
    } else if (params.data) {
      transactionConfirmationFields.operationName = I18nUtils.getMessage(
        'evm_operation_contract_deployment_transaction',
      );
      transactionConfirmationFields.otherFields.push({
        name: 'evm_smart_contract_data',
        type: EvmInputDisplayType.LONG_TEXT,
        value: params.data,
      });
    }
    transactionHook.setFields({ ...transactionConfirmationFields });
    transactionHook.setLoading(false);
    transactionConfirmationFields = {
      otherFields: transactionConfirmationFields.otherFields.filter((field) =>
        ['evm_chain', 'dialog_evm_domain'].includes(field.name),
      ),
    };

    void pendingTransactionWarningPromise;

    const provider = await providerPromise;
    let tokenAddress: string | null = null;


    if (usedAccount) {
      const usedAccountInput = await usedAccountInputPromise;
      if (usedAccountInput) {
        transactionConfirmationFields.otherFields.push({
          ...usedAccountInput,
        });
      }

      // Case with data
      if (params.data) {
        tData.value = params.value;

        tokenAddress = params.to;
        // Case of the execution of a smart contract
        if (params.to) {
          const fetchedContractOnce = (await contractPromise!) ?? undefined;
          const usedTokenPromise = EvmTokensUtils.getTokenInfo(
            chainTmp.chainId,
            tokenAddress!,
            fetchedContractOnce,
          ).catch(async (error) => {
            Logger.error(
              'Failed to resolve token info from light node; reading ERC20 metadata on chain',
              error,
            );
            const metadata = await readErc20Metadata(provider, tokenAddress!);
            return buildFallbackErc20TokenInfo(
              chainTmp.chainId,
              tokenAddress!,
              metadata,
            );
          });
          const lightNodeAbiPromise = EvmLightNodeUtils.getAbi(
            chainTmp.chainId,
            params.to,
            fetchedContractOnce,
          ).catch((error) => {
            Logger.error(
              'Failed to fetch ABI from light node; bundled-ABI fallback will be used if applicable',
              error,
            );
            return null;
          });
          const [usedToken, lightNodeAbi] = await Promise.all([
            usedTokenPromise,
            lightNodeAbiPromise,
          ]);
          const proxyTarget =
            usedToken.type !== EVMSmartContractType.NATIVE
              ? usedToken.proxyTarget
              : null;
          const transactionInfoPromise =
            EvmTransactionParserUtils.verifyTransactionInformation({
              domain: data.dappInfo.domain,
              origin: data.dappInfo.origin,
              contract: usedAccountAddress,
              tokenContract: tokenAddress ?? undefined,
              prefetchedContract: fetchedContractOnce ?? undefined,
              proxyTarget,
              chainId: chainTmp.chainId,
              tokenType: usedToken.type,
            });
          const resolveDecodedTransactionInfo = async (
            inputs: ReadonlyArray<{ name: string }>,
            args: ReadonlyArray<unknown>,
          ) => {
            let transactionInfo = await transactionInfoPromise;
            const recipientAddresses =
              EvmTransactionParserUtils.collectRecipientAddressesFromDecodedArgs(
                inputs,
                args,
              );
            if (recipientAddresses.length > 0) {
              transactionInfo =
                await EvmTransactionParserUtils.enrichVerificationForAddresses(
                  transactionInfo,
                  recipientAddresses,
                  {
                    chainId: chainTmp.chainId,
                    domain: data.dappInfo.domain,
                  },
                );
            }
            return transactionInfo;
          };
          const populateFallbackParsedDataFields = async (reason: string) => {
            const transactionInfo = await transactionInfoPromise;
            lastTransactionInfo = transactionInfo;

            transactionHook.setUnableToReachBackend(
              !!(transactionInfo && transactionInfo.unableToReach),
            );

            transactionConfirmationFields.otherFields.push(
              appendLedgerClearSigningWarning(
                {
                  name: 'evm_operation_smart_contract_address',
                  type: EvmInputDisplayType.CONTRACT_ADDRESS,
                  value: renderCopyableFormattedAddress(
                    tokenAddress!,
                    chainTmp.chainId,
                    accounts,
                    getSmartContractAddressPrefix(usedToken),
                  ),
                  ...(await EvmTransactionParserUtils.getSmartContractWarningAndInfo(
                    params.to,
                    chainTmp.chainId,
                    transactionInfo,
                    accounts,
                    usedToken,
                  )),
                },
                usedAccount,
                params.data,
              ),
            );

            transactionConfirmationFields.operationName =
              I18nUtils.getMessage(
                'dialog_evm_decrypt_send_transaction_title',
              );

            transactionConfirmationFields.otherFields.push({
              name: 'evm_transaction_data',
              type: EvmInputDisplayType.LONG_TEXT,
              value: params.data,
            });
          };

          const abi = lightNodeAbi;

          let normalizedAbi = EvmTokensUtils.normalizeAbi(abi);
          const normalizedBundledAbi = EvmTokensUtils.normalizeAbi(
            EvmTransactionParserUtils.getBundledAbiByDataSelector(params.data),
          );
          const hasAnyAbi = !!normalizedAbi || !!normalizedBundledAbi;

          const decodeTransactionData = (abiToDecode: any[] | null) => {
            if (!abiToDecode) {
              return null;
            }

            try {
              const contract = new ethers.Contract(
                params.to,
                abiToDecode,
                provider,
              );
              const decoded = contract.interface.parseTransaction({
                data: params.data,
                value: params.value,
              });
              return decoded;
            } catch (error) {
              return null;
            }
          };

          let decodedTransactionData = decodeTransactionData(normalizedAbi);
          if (
            (!normalizedAbi || !decodedTransactionData) &&
            normalizedBundledAbi
          ) {
            const bundledDecodedTransactionData =
              decodeTransactionData(normalizedBundledAbi);
            if (bundledDecodedTransactionData) {
              normalizedAbi = normalizedBundledAbi;
              decodedTransactionData = bundledDecodedTransactionData;
            }
          }

          tData.abi = normalizedAbi ?? undefined;

          if (normalizedAbi && decodedTransactionData) {
            const contractType = EvmTokensUtils.getTokenType(normalizedAbi);
            const parsedArgs = decodedTransactionData.args
              ? EvmTransactionParserUtils.parseArgs(decodedTransactionData.args)
              : [];
            const contract = new ethers.Contract(
              params.to,
              normalizedAbi,
              provider,
            );

            tData.method = decodedTransactionData.name;
            tData.args = parsedArgs;
            tData.signature = decodedTransactionData.signature;

            const shouldDisplayTokenBalance =
              EvmTransactionParserUtils.shouldDisplayBalanceChange(
                normalizedAbi,
                decodedTransactionData.name,
              );
            const shouldUseDecodedAmountForBalance = shouldDisplayTokenBalance;

            if (shouldDisplayTokenBalance) {
              setTokenInfo(usedToken);
            }

            setShouldDisplayBalanceChange(true);

            transactionConfirmationFields.operationName = I18nUtils.getMessage(
              'dialog_evm_decrypt_send_transaction_title',
            );

            const transactionInfo = await resolveDecodedTransactionInfo(
              decodedTransactionData.fragment.inputs,
              decodedTransactionData.args,
            );
            lastTransactionInfo = transactionInfo;

            transactionHook.setUnableToReachBackend(
              !!(transactionInfo && transactionInfo.unableToReach),
            );

            transactionConfirmationFields.otherFields.push(
              appendLedgerClearSigningWarning(
                {
                  name: 'evm_operation_smart_contract_address',
                  type: EvmInputDisplayType.CONTRACT_ADDRESS,
                  value: renderCopyableFormattedAddress(
                    tokenAddress!,
                    chainTmp.chainId,
                    accounts,
                    getSmartContractAddressPrefix(usedToken),
                  ),
                  ...(await EvmTransactionParserUtils.getSmartContractWarningAndInfo(
                    params.to,
                    chainTmp.chainId,
                    transactionInfo,
                    accounts,
                    usedToken,
                  )),
                },
                usedAccount,
                params.data,
              ),
            );
            transactionConfirmationFields.otherFields.push({
              name: 'evm_operation_action',
              type: EvmInputDisplayType.STRING,
              value: decodedTransactionData.name,
            });

            const nativePaymentValue = getNativePaymentValue(
              decodedTransactionData.value,
              params.value,
            );

            if (nativePaymentValue) {
              transactionConfirmationFields.mainTokenAmount = {
                name: 'evm_main_token_amount',
                type: EvmInputDisplayType.BALANCE,
                value: formatMainTokenWeiAmount(
                  nativePaymentValue,
                  chainTmp?.mainToken,
                ),
              };
            }

            let tokenId;

            if (decodedTransactionData.fragment.inputs) {
              for (
                let index = 0;
                index < decodedTransactionData.fragment.inputs.length;
                index++
              ) {
                const input = decodedTransactionData.fragment.inputs[index];
                const argumentValue = decodedTransactionData.args[index];

                if (
                  (EvmTransactionParserUtils.isErc20TransferRecipientArg(
                    decodedTransactionData.name,
                    input.name,
                  ) ||
                    EvmTransactionParserUtils.recipientInputNameList.includes(
                      input.name,
                    )) &&
                  (typeof argumentValue === 'string' ||
                    typeof argumentValue === 'bigint')
                ) {
                  resolvedReceiver = String(argumentValue);
                  setReceiver(resolvedReceiver);
                  if (typeof argumentValue === 'string') {
                    tData.to = argumentValue;
                  }
                }
                if (
                  shouldUseDecodedAmountForBalance &&
                  (EvmTransactionParserUtils.isErc20TransferAmountArg(
                    decodedTransactionData.name,
                    input.name,
                  ) ||
                    EvmTransactionParserUtils.amountInputNameList.includes(
                      input.name,
                    )) &&
                  (typeof argumentValue === 'bigint' ||
                    typeof argumentValue === 'number' ||
                    typeof argumentValue === 'string')
                ) {
                  const decimals = getKnownTokenDecimals(usedToken);
                  if (decimals != null) {
                    resolvedTransferAmount = toHumanTokenAmount(
                      argumentValue,
                      decimals,
                    );
                    setTransferAmount(resolvedTransferAmount);
                  } else {
                    resolvedTransferAmount = undefined;
                    setTransferAmount(undefined);
                  }
                }
                if (input.name === 'tokenId' || input.name === 'id') {
                  tokenId = argumentValue;
                }

                const inputDisplayType =
                  EvmTransactionParserUtils.getDisplayInputType(
                    normalizedAbi,
                    decodedTransactionData.name,
                    input.type,
                    input.name,
                    usedToken,
                  );
                const resolvedDisplayType = isTupleAbiInput(
                  input as AbiParamFragment,
                )
                  ? EvmInputDisplayType.TUPLE
                  : inputDisplayType;
                const decodedFieldTokenType = getDecodedFieldTokenType(
                  contractType,
                  usedToken.type,
                );
                const fieldName = getDecodedFieldName(
                  decodedFieldTokenType,
                  decodedTransactionData.name,
                  input.name,
                  input.type,
                  index,
                );
                if (
                  !shouldDisplayDecodedField(
                    decodedFieldTokenType,
                    decodedTransactionData.name,
                    index,
                  )
                ) {
                  continue;
                }
                const fieldAddress = [
                  EvmInputDisplayType.ADDRESS,
                  EvmInputDisplayType.WALLET_ADDRESS,
                ].includes(resolvedDisplayType)
                  ? String(argumentValue)
                  : undefined;
                const value = isTupleAbiInput(input as AbiParamFragment)
                  ? await formatDecodedTupleForConfirmationField(
                      input as AbiParamFragment,
                      argumentValue,
                      usedToken,
                      chainTmp as EvmChain,
                      transactionInfo,
                      accounts,
                      transactionHook,
                      normalizedAbi,
                      decodedTransactionData.name,
                    )
                  : await formatDecodedArgumentDisplayValue(
                      inputDisplayType,
                      argumentValue,
                      usedToken,
                      chainTmp as EvmChain,
                      transactionInfo,
                      accounts,
                      transactionHook,
                    );
                transactionConfirmationFields.otherFields.push(
                  appendUnknownTokenPrecisionWarning(
                    {
                      name: fieldName,
                      type: resolvedDisplayType,
                      value: value,
                      ...(fieldAddress ? { address: fieldAddress } : {}),
                      warnings:
                        await EvmTransactionParserUtils.getFieldWarnings(
                          normalizedAbi,
                          decodedTransactionData.name,
                          input.type,
                          input.name,
                          argumentValue,
                          chainTmp.chainId,
                          transactionInfo,
                          accounts,
                        ),
                    },
                    usedToken,
                  ),
                );
              }
              if (
                (contractType === EVMSmartContractType.ERC721 ||
                  contractType === EVMSmartContractType.ERC1155) &&
                tokenId
              ) {
                const metadata = await EvmNFTUtils.getMetadata(
                  contractType,
                  tokenId,
                  contract,
                );
                const src = metadata.image;
                transactionConfirmationFields.otherFields.push({
                  name: '',
                  type: EvmInputDisplayType.STRING_CENTERED,
                  value: <div className="nft-name">{metadata.name}</div>,
                });
                transactionConfirmationFields.otherFields.push({
                  name: '',
                  type: EvmInputDisplayType.IMAGE,
                  value: <SafeImage src={src} />,
                });
              }
            }

            const decodedCall = decodedTransactionData;
            const spendingPermission =
              EvmSpendingPermissionUtils.classifyDecodedCall({
                method: decodedCall.name,
                inputs: decodedCall.fragment.inputs?.map((input) => ({
                  name: input.name,
                  type: input.type,
                })),
                args: decodedCall.fragment.inputs?.map(
                  (_input, index) => decodedCall.args[index],
                ),
                tokenAddress: tokenAddress ?? undefined,
                tokenSymbol: usedToken.symbol,
                tokenType: usedToken.type,
              });
            if (spendingPermission) {
              transactionConfirmationFields.operationName =
                I18nUtils.getMessage(spendingPermission.operationNameKey);
              transactionConfirmationFields.otherFields =
                EvmSpendingPermissionUtils.applyDecodedFields(
                  transactionConfirmationFields.otherFields,
                  spendingPermission,
                  (symbol) =>
                    I18nUtils.getMessage(
                      'evm_history_unlimited_approval_value',
                      [symbol],
                    ),
                );
            }

            const swapPreview = EvmSwapPreviewUtils.classifyDecodedSwap({
              method: decodedCall.name,
              inputs: toSwapPreviewInputs(decodedCall.fragment.inputs ?? []),
              args: decodedCall.fragment.inputs?.map(
                (_input, index) => decodedCall.args[index],
              ),
              nativeValue: nativePaymentValue,
            });
            if (swapPreview?.kind === 'bundled') {
              transactionConfirmationFields.operationName = I18nUtils.getMessage(
                'evm_operation_bundled_call',
              );
            } else if (swapPreview) {
              transactionConfirmationFields.operationName =
                I18nUtils.getMessage('evm_operation_swap');
              const metadataCache = new Map<
                string,
                Promise<{ symbol?: string; decimals?: number }>
              >();
              const summaryFields: TransactionConfirmationField[] = [
                {
                  name:
                    swapPreview.kind === 'exact-out'
                      ? 'evm_swap_maximum_spent'
                      : 'evm_swap_you_pay',
                  type: EvmInputDisplayType.STRING,
                  value: await formatSwapAmountLeg(
                    swapPreview.pay,
                    provider,
                    (chainTmp as EvmChain).mainToken,
                    metadataCache,
                  ),
                },
                {
                  name:
                    swapPreview.kind === 'exact-in'
                      ? 'evm_swap_minimum_received'
                      : 'evm_swap_you_receive',
                  type: EvmInputDisplayType.STRING,
                  value: await formatSwapAmountLeg(
                    swapPreview.receive,
                    provider,
                    (chainTmp as EvmChain).mainToken,
                    metadataCache,
                  ),
                },
              ];
              if (swapPreview.recipient) {
                summaryFields.push({
                  name: 'evm_swap_recipient',
                  type: EvmInputDisplayType.WALLET_ADDRESS,
                  address: swapPreview.recipient,
                  value: renderCopyableFormattedAddress(
                    swapPreview.recipient,
                    chainTmp.chainId,
                    accounts,
                  ),
                });
              }
              const actionIndex =
                transactionConfirmationFields.otherFields.findIndex(
                  (field) => field.name === 'evm_operation_action',
                );
              const insertAt =
                actionIndex >= 0
                  ? actionIndex + 1
                  : transactionConfirmationFields.otherFields.length;
              transactionConfirmationFields.otherFields.splice(
                insertAt,
                0,
                ...summaryFields,
              );
            }

            if (
              shouldUseDecodedAmountForBalance &&
              (resolvedReceiver == null ||
                resolvedTransferAmount === undefined) &&
              decodedTransactionData.fragment.inputs
            ) {
              const resolvedTransfer =
                EvmTransactionParserUtils.resolveErc20TransferFromDecodedArgs(
                  decodedTransactionData.name,
                  decodedTransactionData.fragment.inputs,
                  decodedTransactionData.args,
                );
              if (resolvedTransfer) {
                resolvedReceiver = resolvedTransfer.receiverAddress;
                setReceiver(resolvedReceiver);
                tData.to = resolvedTransfer.receiverAddress;
                const decimals = getKnownTokenDecimals(usedToken);
                if (decimals != null) {
                  resolvedTransferAmount = toHumanTokenAmount(
                    resolvedTransfer.amountRaw,
                    decimals,
                  );
                  setTransferAmount(resolvedTransferAmount);
                } else {
                  resolvedTransferAmount = undefined;
                  setTransferAmount(undefined);
                }
              }
            }

            if (resolvedReceiver && resolvedTransferAmount !== undefined) {
              tData.decodedData = {
                receiverAddress: resolvedReceiver,
                amount: resolvedTransferAmount,
              };
            }
          } else {
            await populateFallbackParsedDataFields(
              hasAnyAbi ? 'decode-failed' : 'missing-abi',
            );
          }

          tData.from = params.from;
          tData.value = params.value;
          tData.to = tokenAddress!;
          tData.data = params.data;
        } else {
          // Case of smart contract deployment
          // Unknown ABI
          setCaption(
            I18nUtils.getMessage(
              'evm_contract_deployment_transaction_caption',
            ),
          );

          setReceiver('');

          tData.data = params.data;

          transactionConfirmationFields.operationName = I18nUtils.getMessage(
            `evm_operation_contract_deployment_transaction`,
          );

          const transactionInfo =
            await EvmTransactionParserUtils.verifyTransactionInformation({
              domain: data.dappInfo.domain,
              origin: data.dappInfo.origin,
              to: params.to,
              contract: usedAccountAddress,
              chainId: chainTmp.chainId,
            });
          lastTransactionInfo = transactionInfo;
          transactionHook.setUnableToReachBackend(
            !!(transactionInfo && transactionInfo.unableToReach),
          );

          transactionConfirmationFields.otherFields.push({
            name: 'evm_smart_contract_data',
            type: EvmInputDisplayType.LONG_TEXT,
            value: params.data,
          });
        }
      } else {
        // Classic transfer
        const transactionInfo =
          await EvmTransactionParserUtils.verifyTransactionInformation({
            domain: data.dappInfo.domain,
            origin: data.dappInfo.origin,
            to: params.to,
            contract: usedAccountAddress,
            chainId: chainTmp.chainId,
            tokenType: mainToken?.type,
          });
        lastTransactionInfo = transactionInfo;

        transactionHook.setUnableToReachBackend(
          !!(transactionInfo && transactionInfo.unableToReach),
        );

        setTokenInfo(mainToken);

        setShouldDisplayBalanceChange(true);

        transactionConfirmationFields.operationName = I18nUtils.getMessage(
          'evm_operation_transfer',
        );

        transactionConfirmationFields.mainTokenAmount = {
          name: 'evm_main_token_amount',
          type: EvmInputDisplayType.BALANCE,
          value: formatMainTokenWeiAmount(
            params.value,
            (chainTmp as EvmChain)?.mainToken,
          ),
        };

        const [fromInput, toInput] = await Promise.all([
          transactionHook.getWalletAddressInput(
            params.from,
            chainTmp.chainId,
            transactionInfo,
            accounts,
            'evm_operation_from',
            true,
          ),
          transactionHook.getWalletAddressInput(
            params.to,
            chainTmp.chainId,
            transactionInfo,
            accounts,
            'evm_operation_to',
          ),
        ]);

        transactionConfirmationFields.otherFields.push(fromInput, toInput);

        resolvedReceiver = params.to;
        resolvedTransferAmount = new Decimal(
          ethers.toBigInt(params?.value ?? '0').toString(),
        )
          .div(new Decimal(EvmFormatUtils.WEI))
          .toNumber();
        setReceiver(resolvedReceiver);
        setTransferAmount(resolvedTransferAmount);
        tData.decodedData = {
          receiverAddress: resolvedReceiver!,
          amount: resolvedTransferAmount,
        };

        tData.from = params.from;
        tData.value = params.value;
        tData.to = params.to;
      }

      tData.type =
        params.type ?? (chainTmp as EvmChain)?.defaultTransactionType;

      switch (tData.type) {
        case EvmTransactionType.EIP_1559: {
          if (!tData.maxFeePerGas) tData.maxFeePerGas = tData.gasPrice;
          if (!tData.maxPriorityFeePerGas)
            tData.maxPriorityFeePerGas = tData.gasPrice;
          break;
        }
        case EvmTransactionType.LEGACY: {
          if (!tData.gasPrice) {
            tData.gasPrice = tData.maxFeePerGas;
          }
          break;
        }
        case EvmTransactionType.EIP_155: {
          transactionConfirmationFields.otherFields.push({
            name: 'evm_access_list',
            type: EvmInputDisplayType.LONG_TEXT,
            value: JSON.stringify(params.accessList),
            style: { fontWeight: 500 },
          });
          setCaption(I18nUtils.getMessage('evm_access_list_caption_message'));
          break;
        }
      }
      const recipientToValidate =
        resolvedReceiver ??
        (!params.data && ethers.isAddress(params.to) ? params.to : null);
      if (recipientToValidate) {
        const recipientValidation =
          await EvmAddressesUtils.validateTransferRecipient(
            recipientToValidate,
            chainTmp.chainId,
            accounts,
          );
        if (!recipientValidation.valid) {
          transactionHook.setErrorMessage({
            message: recipientValidation.messageKey,
            params: recipientValidation.messageParams,
            isBlocking: true,
          });
        }
      }

      setTransactionData(tData);
      transactionConfirmationFields.otherFields = reorderEvmConfirmationFields(
        removeMatchingFromField(transactionConfirmationFields.otherFields),
      );
      transactionHook.setFields(transactionConfirmationFields);
      if (lastTransactionInfo) {
        void transactionHook.hydrateDomainFieldWarnings(lastTransactionInfo);
      }
    } else {
      Logger.error('No corresponding account found');
    }
  } catch (error) {
    Logger.error(
      'Unhandled error while initializing send-transaction dialog; clearing loading state to avoid hang',
      error,
    );
  } finally {
    transactionHook.setSecurityCheckPending(false);
    transactionHook.setReady(true);
    transactionHook.setLoading(false);
  }
}
