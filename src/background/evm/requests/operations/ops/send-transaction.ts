import {
  EvmRequestHandler,
  EvmRequestLocator,
} from '@background/evm/requests/evm-request-handler';
import { createEvmMessage, feedbackI18n } from '@background/hive/requests/operations/operations.utils';
import { EvmRequest } from '@interfaces/evm-provider.interface';
import { EvmAccount } from '@popup/evm/interfaces/wallet.interface';
import { EvmTransactionsUtils } from '@popup/evm/utils/evm-transactions.utils';
import Decimal from 'decimal.js';
import { EvmWarningUtils } from 'src/utils/evm/evm-warning.utils';
import Logger from 'src/utils/logger.utils';

export const sendEvmTransaction = async (
  requestHandler: EvmRequestHandler,
  request: EvmRequest,
  locator: EvmRequestLocator,
  extraData: any,
) => {
  const requestData = requestHandler.getRequestDataByLocator(locator);
  const account = requestHandler.accounts.find((account: EvmAccount) => {
    return (
      account.wallet.address.toLowerCase() ===
      request.params[0].from.toLowerCase()
    );
  });
  if (account) {
    extraData = {
      ...extraData,
      gasFee: {
        ...extraData.gasFee,
        baseFeePerGasInGwei: new Decimal(
          extraData.gasFee.baseFeePerGasInGwei ?? 0,
        ),
        estimatedFeeInEth: new Decimal(extraData.gasFee.estimatedFeeInEth ?? 0),
        gasPriceInGwei: new Decimal(extraData.gasFee.gasPriceInGwei ?? 0),
        maxFeePerGasInGwei: new Decimal(
          extraData.gasFee.maxFeePerGasInGwei ?? 0,
        ),
        priorityFeeInGwei: new Decimal(extraData.gasFee.priorityFeeInGwei ?? 0),
        gasLimit: new Decimal(extraData.gasFee.gasLimit),
        maxFeeInEth: new Decimal(extraData.gasFee.maxFeeInEth ?? 0),
      },
    };
    const res = await EvmTransactionsUtils.send(
      account.wallet,
      request.params[0],
      extraData.gasFee,
      request.chainId!,
    );
    try {
      await EvmWarningUtils.recordSubmittedRequest(request, locator.origin);
    } catch {
      Logger.warn('Unable to record submitted EVM transaction for duplicate checks');
    }

    return await createEvmMessage(
      null,
      res.hash,
      request,
      requestData?.tab!,
      feedbackI18n('evm_send_transaction_success'),
    );
  }
};
