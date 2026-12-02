import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PAGE_SIZES } from '@/components/Pagination';

export const DEFAULT_PAGE_SIZE = 25;

const positiveInt = (raw: string | null, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

type Patch = Record<string, string | number | null | undefined>;

/**
 * List state kept in the URL (?q= &page= &size= &sort= &dir= + one param per filter), so Back, refresh and
 * shared links keep the same view. Any change other than the page itself returns to page 1.
 */
export function useListState(filterParams: string[], defaultPageSize = DEFAULT_PAGE_SIZE) {
  const [params, setParams] = useSearchParams();
  const size = positiveInt(params.get('size'), defaultPageSize);
  const state = {
    q: params.get('q') ?? '',
    page: positiveInt(params.get('page'), 1),
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? size : defaultPageSize,
    sort: params.get('sort') ?? '',
    dir: params.get('dir') === 'desc' ? ('desc' as const) : ('asc' as const),
    filters: Object.fromEntries(filterParams.map((p) => [p, params.get(p) ?? ''])) as Record<string, string>,
  };

  const patch = useCallback(
    (changes: Patch) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v == null || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          if (!('page' in changes)) next.delete('page');
          if (next.get('page') === '1') next.delete('page');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { ...state, patch };
}
