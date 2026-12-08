import { createUrlOriginUtils } from 'hive-keychain-commons/lib/evm/url-origin.utils';

const { getOriginFromUrl, getHostnameFromUrl } = createUrlOriginUtils(URL);

export { getHostnameFromUrl, getOriginFromUrl };

type MessageSenderLike = Pick<chrome.runtime.MessageSender, 'tab'> & {
  origin?: string;
  url?: string;
};

export const getOriginFromMessageSender = (
  sender: MessageSenderLike,
): string | null => {
  return (
    getOriginFromUrl(sender.origin) ??
    getOriginFromUrl(sender.url) ??
    getOriginFromUrl(sender.tab?.url)
  );
};

export const getHostnameFromMessageSender = (
  sender: MessageSenderLike,
): string | null => {
  return (
    getHostnameFromUrl(sender.origin) ??
    getHostnameFromUrl(sender.url) ??
    getHostnameFromUrl(sender.tab?.url)
  );
};

export const getWindowOrigin = (): string => {
  return window.location.origin;
};

export const getWindowHostname = (): string => {
  return window.location.hostname;
};
