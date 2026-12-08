import { createRpcUrlPredicates } from 'hive-keychain-commons/lib/evm/rpc-url.utils';

const { isValidHttpsRpcUrl, isValidHttpOrHttpsRpcUrl, isHttpRpcUrl } =
  createRpcUrlPredicates(URL);

const assertValidHttpsRpcUrl = (url: string): void => {
  if (!isValidHttpsRpcUrl(url)) {
    throw new Error('RPC URL must use HTTPS');
  }
};

const assertValidHttpOrHttpsRpcUrl = (url: string): void => {
  if (!isValidHttpOrHttpsRpcUrl(url)) {
    throw new Error('RPC URL must use HTTP or HTTPS');
  }
};

const assertValidHttpsRpcUrls = (urls: string[]): void => {
  urls.forEach(assertValidHttpsRpcUrl);
};

export const EvmRpcUrlUtils = {
  isValidHttpsRpcUrl,
  isValidHttpOrHttpsRpcUrl,
  isHttpRpcUrl,
  assertValidHttpsRpcUrl,
  assertValidHttpOrHttpsRpcUrl,
  assertValidHttpsRpcUrls,
};
