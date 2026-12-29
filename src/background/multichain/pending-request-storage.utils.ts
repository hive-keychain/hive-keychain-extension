const getStoredRequestEntries = <T extends object>(
  stored: { requestsData?: unknown } | null | undefined,
): T[] | undefined => {
  const entries = stored?.requestsData;
  // Older versions stored a single request under `data`.
  if (!Array.isArray(entries)) return undefined;

  return entries.filter(
    (entry) =>
      entry !== null && typeof entry === 'object' && !Array.isArray(entry),
  );
};

export const PendingRequestStorageUtils = { getStoredRequestEntries };
