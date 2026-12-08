import { EvmSendCallsParams } from '@interfaces/evm-call-batch.interface';
import { createCallBatchValidation } from 'hive-keychain-commons/lib/evm/call-batch-validation.utils';
import { EvmAddressUtils } from 'src/utils/evm/evm-address.utils';

const validation = createCallBatchValidation({
  isValidEvmAddress: EvmAddressUtils.isValidEvmAddress,
});

export const EvmCallBatchValidationUtils = {
  MAX_CALLS: validation.MAX_CALLS,
  error: validation.error,
  assertId: validation.assertId,
  validateSendCalls: (params: unknown[]): EvmSendCallsParams =>
    validation.validateSendCalls(params) as EvmSendCallsParams,
  validateGetCapabilities: validation.validateGetCapabilities,
};
