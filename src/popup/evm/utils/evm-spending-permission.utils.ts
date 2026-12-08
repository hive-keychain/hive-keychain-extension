import {
  EvmTransactionWarning,
  EvmTransactionWarningLevel,
  EvmTransactionWarningType,
  TransactionConfirmationField,
} from '@popup/evm/interfaces/evm-transactions.interface';
import { EvmFormatUtils } from '@popup/evm/utils/evm-format.utils';
import type {
  ClassifiedSpendingPermission,
  SpendingPermissionEntry,
} from 'hive-keychain-commons/lib/evm/spending-permission.utils';
import {
  classifyDecodedCall,
  classifyTypedData,
  isUnlimitedAmount,
} from 'hive-keychain-commons/lib/evm/spending-permission.utils';

export type {
  ClassifiedSpendingPermission,
  ClassifyDecodedCallParams,
  DecodedCallInput,
  SpendingAmountBits,
  SpendingPermissionEntry,
  SpendingPermissionKind,
  TypedDataMessage,
} from 'hive-keychain-commons/lib/evm/spending-permission.utils';

const toAddress = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const address = value.trim();
  return address.startsWith('0x') && address.length === 42 ? address : undefined;
};

const formatWarningLabel = (value: string) => {
  return toAddress(value) ? EvmFormatUtils.formatAddress(value) : value;
};

const buildWarning = (
  entry: SpendingPermissionEntry,
): EvmTransactionWarning | undefined => {
  if (!entry.requiresWarning) {
    return undefined;
  }
  const spender = formatWarningLabel(entry.spender ?? '');
  const asset = formatWarningLabel(
    entry.tokenSymbol || entry.tokenAddress || '',
  );
  if (entry.kind === 'operator-approval') {
    return {
      ignored: false,
      level: EvmTransactionWarningLevel.HIGH,
      type: EvmTransactionWarningType.BASE,
      message: 'evm_warning_approve_operator',
      messageParams: [spender, asset],
    };
  }
  return {
    ignored: false,
    level: EvmTransactionWarningLevel.HIGH,
    type: EvmTransactionWarningType.BASE,
    message: 'evm_warning_unlimited_approval',
    messageParams: [spender, asset],
  };
};

const findAmountField = (
  fields: TransactionConfirmationField[],
  entry: SpendingPermissionEntry,
) => {
  if (
    entry.kind === 'operator-approval' ||
    entry.kind === 'operator-revoke'
  ) {
    return fields.find(
      (field) =>
        field.name === 'evm_nft_approve_all' ||
        field.name === entry.amountInputName,
    );
  }
  return fields.find(
    (field) =>
      field.name === 'evm_operation_amount' ||
      (!!entry.amountInputName && field.name === entry.amountInputName),
  );
};

const applyDecodedFields = (
  fields: TransactionConfirmationField[],
  permission: ClassifiedSpendingPermission,
  formatUnlimited: (symbol: string) => string,
): TransactionConfirmationField[] => {
  const next = fields.map((field) => ({
    ...field,
    warnings: field.warnings ? [...field.warnings] : field.warnings,
  }));

  for (const entry of permission.entries) {
    const warning = buildWarning(entry);
    const amountField = findAmountField(next, entry);
    if (amountField && entry.unlimited && entry.kind === 'erc20-allowance') {
      amountField.value = formatUnlimited(
        entry.tokenSymbol || entry.tokenAddress || '',
      );
    }
    if (!warning) {
      continue;
    }
    if (amountField) {
      amountField.warnings = [...(amountField.warnings ?? []), warning];
      continue;
    }
    next.push({
      name: warning.message,
      type: 'warning-only',
      value: null,
      warnings: [warning],
    });
  }

  return next;
};

export const EvmSpendingPermissionUtils = {
  isUnlimitedAmount,
  classifyDecodedCall,
  classifyTypedData,
  buildWarning,
  applyDecodedFields,
};
