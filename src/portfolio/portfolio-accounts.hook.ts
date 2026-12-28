import { useEffect, useState } from 'react';

export type AccountsPortfolioState<Data> =
  | { status: 'loading'; progress?: { index: number; label: string } }
  | { status: 'ready'; data: Data }
  | { status: 'empty' | 'error' };

export interface AccountsPortfolioLoadOptions {
  shouldContinue: () => boolean;
  onProgress: (index: number, label: string) => void;
}

export const useAccountsPortfolio = <Data>(
  accountIds: string[],
  isActive: boolean,
  load: (ids: string[], options: AccountsPortfolioLoadOptions) => Promise<Data>,
) => {
  const accountKey = accountIds.join(',');
  const [requestedKey, setRequestedKey] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    refreshCount: number;
    state: AccountsPortfolioState<Data>;
  }>();
  const loadKey = isActive || requestedKey === accountKey ? accountKey : '';

  useEffect(() => {
    setRequestedKey(loadKey);
    if (!loadKey) {
      setResult(undefined);
      return;
    }

    let isLoading = true;
    let cancelled = false;
    const updateState = (state: AccountsPortfolioState<Data>) => {
      if (!cancelled) setResult({ key: loadKey, refreshCount, state });
    };

    const loadPortfolio = async () => {
      updateState({ status: 'loading' });
      try {
        const data = await load(loadKey.split(','), {
          shouldContinue: () => !cancelled,
          onProgress: (index, label) => {
            if (isLoading)
              updateState({ status: 'loading', progress: { index, label } });
          },
        });
        updateState({ status: 'ready', data });
      } catch {
        updateState({ status: 'error' });
      } finally {
        isLoading = false;
      }
    };

    void loadPortfolio();
    return () => {
      cancelled = true;
    };
  }, [loadKey, load, refreshCount]);

  const state: AccountsPortfolioState<Data> = !accountKey
    ? { status: 'empty' }
    : result?.key === accountKey && result.refreshCount === refreshCount
    ? result.state
    : { status: 'loading' };

  return {
    state,
    refresh: () => setRefreshCount((current) => current + 1),
  };
};
