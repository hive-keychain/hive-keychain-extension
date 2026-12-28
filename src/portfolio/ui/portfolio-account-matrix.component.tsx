import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import React, { useEffect, useRef, useState } from 'react';
import { I18nUtils } from 'src/utils/i18n.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';

import './portfolio-account-matrix.component.scss';

interface PortfolioMatrixAccount {
  key: string;
  label: string;
  detail?: string;
}

interface Props {
  accounts: PortfolioMatrixAccount[];
  filterKey: LocalStorageKeyEnum;
  title: string;
  totalUsd: string;
  totalTestId: string;
  description?: string;
  children: (selectedKeys: ReadonlySet<string>) => React.ReactNode;
}

export const PortfolioAccountMatrix = ({
  accounts,
  filterKey,
  title,
  totalUsd,
  totalTestId,
  description,
  children,
}: Props) => {
  const [savedAccounts, setSavedAccounts] = useState<string[]>();
  const [query, setQuery] = useState('');
  const filterInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const loadFilter = async () => {
      try {
        const saved: unknown = await LocalStorageUtils.getValueFromLocalStorage(
          filterKey,
        );
        if (!cancelled) {
          const entries: unknown[] = Array.isArray(saved) ? saved : [];
          const keys = entries.filter(
            (key): key is string => typeof key === 'string',
          );
          setSavedAccounts([...new Set(keys)]);
        }
      } catch (error) {
        if (cancelled) return;
        Logger.error('Unable to load portfolio account filter', error);
        setSavedAccounts([]);
      }
    };
    void loadFilter();
    return () => {
      cancelled = true;
    };
  }, [filterKey]);

  const selected = accounts.filter(({ key }) => savedAccounts?.includes(key));
  const selectedKeys = new Set(selected.map(({ key }) => key));
  const normalizeQuery = (value: string) =>
    value.trim().toLowerCase().replace(/^@/, '');
  const normalizedQuery = normalizeQuery(query);
  const suggestions = normalizedQuery
    ? accounts.filter(
        ({ key, label, detail }) =>
          !selectedKeys.has(key) &&
          [key, label, detail].some(
            (value) => value && normalizeQuery(value).includes(normalizedQuery),
          ),
      )
    : [];

  const saveFilter = (keys: string[]) => {
    setSavedAccounts(keys);
    void LocalStorageUtils.saveValueInLocalStorage(
      filterKey,
      keys,
    ).catch((error) =>
      Logger.error('Unable to save portfolio account filter', error),
    );
  };

  const addAccount = (key: string) => {
    saveFilter([...selectedKeys, key]);
    setQuery('');
  };

  return (
    <div className="portfolio-card-body portfolio-account-matrix">
      <div className="portfolio-account-matrix__toolbar">
        <div className="portfolio-account-matrix__summary">
          <div className="portfolio-summary__value">
            <span>{I18nUtils.getMessage('portfolio_total_value_usd')}</span>
            <strong data-testid={totalTestId}>{totalUsd}</strong>
          </div>
          {description && <p>{description}</p>}
        </div>
        {accounts.length > 1 && (
          <div className="portfolio-account-matrix__filters">
            <div className="portfolio-token-filter portfolio-account-matrix__search">
              <label htmlFor="portfolio-matrix-account-filter">
                {I18nUtils.getMessage('portfolio_filter_placeholder')}
              </label>
              <input
                id="portfolio-matrix-account-filter"
                ref={filterInputRef}
                disabled={!savedAccounts}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    const matches = suggestions.filter(({ key, label }) =>
                      [key, label].some(
                        (value) => normalizeQuery(value) === normalizedQuery,
                      ),
                    );
                    if (matches.length === 1) addAccount(matches[0].key);
                  }
                  if (event.key === 'Escape') setQuery('');
                }}
              />
              {suggestions.length > 0 && (
                <div className="portfolio-account-matrix__suggestions">
                  {suggestions.map(({ key, label, detail }) => (
                    <button
                      key={key}
                      type="button"
                      title={detail ? key : undefined}
                      onClick={() => {
                        addAccount(key);
                        filterInputRef.current?.focus();
                      }}>
                      {label}
                      {detail && (
                        <span className="portfolio-account-matrix__suggestion-detail">
                          {detail}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selected.length > 0 && (
              <div className="portfolio-account-matrix__chips">
                {selected.map(({ key, label, detail }) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={I18nUtils.getMessage(
                      'portfolio_remove_account_filter',
                      [detail ? `${label} · ${detail}` : label],
                    )}
                    onClick={() =>
                      saveFilter(
                        [...selectedKeys].filter((account) => account !== key),
                      )
                    }>
                    {label} <span aria-hidden="true">×</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    saveFilter([]);
                    setQuery('');
                  }}>
                  {I18nUtils.getMessage('portfolio_clear_filter_link')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div
        className="portfolio-account-matrix__scroll"
        role="region"
        aria-label={title}
        tabIndex={0}>
        {children(selectedKeys)}
      </div>
    </div>
  );
};
