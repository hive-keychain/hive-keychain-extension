export type {
  SecurityReasonWarningContext as EvmSecurityReasonWarningContext,
  SecurityReasonWarningMessage as EvmSecurityReasonWarningMessage,
} from 'hive-keychain-commons/lib/evm/security-reason.utils';
import {
  buildWarningsForRugPullReasons,
  buildWarningsForSecurityReasons,
  getWarningForReason,
  getWarningForRugPullReason,
} from 'hive-keychain-commons/lib/evm/security-reason.utils';

export const EvmSecurityReasonUtils = {
  getWarningForReason,
  getWarningForRugPullReason,
  buildWarningsForSecurityReasons,
  buildWarningsForRugPullReasons,
};
