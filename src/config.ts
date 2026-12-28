import { HiveEngineConfig } from '@interfaces/hive-engine-rpc.interface';
const Config = {
  hiveEngine: {
    mainnet: 'ssc-mainnet-hive',
    accountHistoryApi: 'https://history.hive-engine.com/',
    rpc: 'https://api.hive-engine.com/rpc',
    maxSpread: 100,
  } as HiveEngineConfig,
  hiveDex: {
    rpcs: [
      'https://rpc.hive-swap.com',
      'https://swap.atexoras.com:8443',
      'https://rpc.herman-german.com',
    ],
    timeoutMs: 5000,
    // images.hive.blog refuses images that are not used in a Hive post.
    imageProxy: 'https://images.ecency.com/0x0/',
  },
  claims: {
    FREQUENCY: +(process.env.DEV_CLAIM_FREQUENCY || 10),
    freeAccount: {
      MIN_RC_PCT: +(process.env.DEV_CLAIM_ACCOUNT_RC_PCT || 85),
      MIN_RC: +(process.env.DEV_CLAIM_ACCOUNT_MIN_RC || 9484331370472),
    },
    savings: {
      delay: +(process.env.DEV_CLAIM_SAVINGS_DELAY || 30),
    },
  },
  autoStakeTokens: {
    FREQUENCY: +(process.env.DEV_CLAIM_FREQUENCY || 10),
  },
  paidAccountCreation: {
    SYNC_FREQUENCY_MINUTES: +(
      process.env.DEV_PAID_ACCOUNT_CREATION_SYNC_MINUTES || 1
    ),
  },
  KEYCHAIN_PROPOSAL: 373,
  PROPOSAL_MIN_VOTE_DIFFERENCE_HIDE_POPUP: 8 * 10 ** 6,
  MIN_LOADING_TIME: 1000,
  rpc: {
    DEFAULT: { uri: 'https://api.hive.blog', testnet: false },
  },
  governanceReminderDelayInSeconds: 30 * 24 * 3600, //days
  transak: {
    apiKey:
      process.env.TRANSAK_DEV_API_KEY || '716078e4-939c-445a-8c6d-534614cd31b1',
  },
  loader: {
    minDuration: process.env.NODE_ENV === 'test' ? 0 : 250,
  },
  transactions: {
    expirationTimeInMinutes: 10,
    multisigExpirationTimeInMinutes: 60,
    multisigExpirationTimeInMinutesForHardfork28: 24 * 60,
  },
  swaps: {
    autoRefreshPeriodSec: +(process.env.DEV_SWAP_AUTO_REFRESH ?? 30),
    autoRefreshHistoryPeriodSec: +(process.env.DEV_SWAP_AUTO_REFRESH ?? 10),
    baseURL:
      process.env.KEYCHAIN_SWAP_API_DEV === 'true'
        ? 'http://localhost:5050'
        : 'https://swap.hive-keychain.com',
  },
  witnesses: {
    feedWarningLimitInHours: 5,
  },
  multisig: {
    baseURL:
      process.env.MULTISIG_BACKEND_SERVER ||
      'https://api-multisig.hive-keychain.com',
  },
  tutorial: {
    baseUrl: process.env.DEV_TUTORIAL || 'https://tutorial.hive-keychain.com',
  },
  keyless: {
    host: process.env.KEYLESS_HOST || 'https://hive-auth.arcange.eu/',
  },
  social: {
    discord: 'https://discord.gg/BgNH8rRukz',
    peakd: 'https://peakd.com/@keychain',
    twitter: 'https://twitter.com/HiveKeychain',
  },
  vault: {
    portName: 'vault-connection',
  },
};

export default Config;
