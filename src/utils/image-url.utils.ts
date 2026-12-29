import {
  MAX_REMOTE_IMAGE_URL_LENGTH,
  createRemoteImageUrlPredicates,
  isPrivateOrLocalHostname,
} from 'hive-keychain-commons/lib/evm/remote-image-url.utils';

const MAX_INLINE_IMAGE_URL_LENGTH = 64 * 1024;

const SAFE_DATA_IMAGE_PREFIX =
  /^data:image\/(?:avif|gif|jpeg|png|svg\+xml|webp)(?:(?:;charset=[^;,]+)|;utf8)?(?:;base64)?,/i;

const remoteImage = createRemoteImageUrlPredicates(URL);

const isExtensionOwnedBlobUrl = (url: URL): boolean => {
  if (url.protocol !== 'blob:') {
    return false;
  }

  const currentOrigin = globalThis.location?.origin;
  return Boolean(currentOrigin && url.origin === currentOrigin);
};

const isExtensionUrl = (url: URL): boolean => {
  if (url.protocol !== 'chrome-extension:' && url.protocol !== 'moz-extension:') {
    return false;
  }

  return Boolean(
    globalThis.location?.origin && url.origin === globalThis.location.origin,
  );
};

const getSafeInlineImageUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  return url.length <= MAX_INLINE_IMAGE_URL_LENGTH &&
    url.startsWith('data:') &&
    SAFE_DATA_IMAGE_PREFIX.test(url)
    ? url
    : undefined;
};

const getSafeImageUrl = (value?: string | null): string | undefined => {
  const trimmedValue = value?.trim();
  if (!trimmedValue) {
    return undefined;
  }

  if (trimmedValue.startsWith('/') && !trimmedValue.startsWith('//')) {
    return trimmedValue.length <= MAX_REMOTE_IMAGE_URL_LENGTH
      ? trimmedValue
      : undefined;
  }

  if (trimmedValue.startsWith('data:')) {
    return getSafeInlineImageUrl(trimmedValue);
  }

  try {
    const url = new URL(trimmedValue);
    if (isExtensionOwnedBlobUrl(url) || isExtensionUrl(url)) {
      return trimmedValue;
    }
  } catch {
    return undefined;
  }

  return remoteImage.getSafeHttpsImageUrl(trimmedValue);
};

const getSafeImageUrlForOrigin = (
  value: string | null | undefined,
  origin: string,
): string | undefined => {
  const safeUrl = getSafeImageUrl(value);
  if (!safeUrl || !safeUrl.startsWith('https:')) {
    return undefined;
  }

  return remoteImage.getSafeHttpsImageUrlForOrigin(safeUrl, origin);
};

export const ImageUrlUtils = {
  MAX_INLINE_IMAGE_URL_LENGTH,
  MAX_REMOTE_IMAGE_URL_LENGTH,
  getSafeImageUrl,
  getSafeInlineImageUrl,
  getSafeImageUrlForOrigin,
  isPrivateOrLocalHostname,
};
