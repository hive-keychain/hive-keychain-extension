export enum BackgroundCommand {
  PING = 'PING',

  // MK

  // Import
  IMPORT_ACCOUNTS = 'importAccounts',
  SEND_BACK_IMPORTED_ACCOUNTS = 'sendBackimportedAccounts',
  SEND_BACK_SETTINGS = 'sendBackSettings',
  IMPORT_SETTINGS_CALLBACK = 'importSettingsCallback',

  //RPC
  SAVE_RPC = 'saveRPC',
  SET_ACTIVE_RPC = 'setActiveRpc',

  // Keychain Request
  SEND_REQUEST = 'sendRequest',
  UNLOCK_FROM_DIALOG = 'unlockFromDialog',
  REGISTER_FROM_DIALOG = 'registerFromDialog',
  ACCEPT_TRANSACTION = 'acceptTransaction',
  REJECT_TRANSACTION = 'rejectTransaction',
  RECOVER_DOCUMENT_APPROVALS = 'recoverDocumentApprovals',

  // Keychain EVm Request
  SEND_EVM_REQUEST = 'sendEvmRequest',
  SEND_EVM_RESPONSE_TO_SW = 'sendEvmResponseToSw',
  CLAIM_EVM_DIALOG_APPROVAL = 'claimEvmDialogApproval',
  FAIL_EVM_DIALOG_APPROVAL = 'failEvmDialogApproval',
  SEND_EVM_RESPONSE = 'sendEvmResponse',
  SEND_EVM_ERROR = 'sendEvmError',
  SEND_EVM_EVENT = 'sendEvmEvent',
  SEND_EVM_EVENT_TO_CONTENT_SCRIPT = 'sendEvmEventToContentScript',
  SEND_BACK_CONNECTED_WALLETS = 'sendBackConnectedWallets',
  ACCEPT_EVM_TRANSACTION = 'acceptEvmTransaction',
  PREVIEW_EVM_DECRYPT = 'previewEvmDecrypt',
  EVM_TRANSACTION_SUBMISSION = 'evmTransactionSubmission',
  PREVIEW_EVM_CALLS = 'previewEvmCalls',
  GET_EVM_CALLS_STATUS = 'getEvmCallsStatus',
  REJECT_EVM_TRANSACTION = 'rejectEvmTransaction',
  GET_CHAIN_FROM_PROVIDER = 'getChainFromProvider',
  SEND_BACK_CHAIN_FROM_PROVIDER = 'sendBackChainFromProvider',
  SET_EVM_PROVIDER_CHAIN = 'setEvmProviderChain',
  WAIT_FOR_EVM_TRANSACTION_CONFIRMATION = 'waitForEvmTransactionConfirmation',
  EVM_TRANSACTION_RESOLVED = 'evmTransactionResolved',
  EVM_INCOMING_TRANSACTION = 'evmIncomingTransaction',
  EVM_WALLET_LOCK_STATE_CHANGED = 'evmWalletLockStateChanged',
  RECONCILE_EVM_LIGHT_NODE_REGISTRATION = 'reconcileEvmLightNodeRegistration',
  ACCEPT_ADD_EVM_CHAIN = 'acceptAddEvmChain',
  ACCEPT_ADD_CUSTOM_EVM_CHAIN = 'acceptAddCustomEvmChain',

  SEND_EVM_INITIALIZE_PROVIDER_REQUEST = 'sendEvmInitializeProviderRequest',

  // User preferences
  UPDATE_CLAIMS = 'updateClaims',
  UPDATE_AUTOLOCK = 'updateAutoLock',
  LOCK_APP = 'lockApp',

  // Multisig
  MULTISIG_ACCEPT_RESPONSE = 'MULTISIG_ACCEPT_RESPONSE',
  MULTISIG_ACK_ACCEPT_RESPONSE = 'MULTISIG_ACK_ACCEPT_RESPONSE',
  MULTISIG_SEND_DATA_TO_POPUP = 'MULTISIG_SEND_DATA_TO_POPUP',
  MULTISIG_TRANSACTION_BROADCASTED = 'MULTISIG_TRANSACTION_BROADCASTED',
  MULTISIG_UNLOCK_WALLET = 'MULTISIG_UNLOCK_WALLET',
  MULTISIG_REQUEST_SIGNATURES = 'MULTISIG_REQUEST_SIGNATURES',
  MULTISIG_REQUEST_SIGNATURES_RESPONSE = 'MULTISIG_REQUEST_SIGNATURES_RESPONSE',
  MULTISIG_REFRESH_CONNECTIONS = 'MULTISIG_REFRESH_CONNECTIONS',

  // Keyless Keychain
  KEYLESS_KEYCHAIN = 'KEYLESS_KEYCHAIN',
  KEYLESS_KEYCHAIN_REGISTER = 'KEYLESS_KEYCHAIN_REGISTER',
  VAULT_LOADED = 'VAULT_LOADED',

  // Hive notifications
  SYNC_HIVE_PUSH_NOTIFICATIONS = 'syncHivePushNotifications',

  SIDE_PANEL_CLOSED = 'SIDE_PANEL_CLOSED',
}

export type SendBackImportCommand = Extract<
  BackgroundCommand,
  | BackgroundCommand.SEND_BACK_IMPORTED_ACCOUNTS
  | BackgroundCommand.IMPORT_SETTINGS_CALLBACK
>;
