import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ProcessedSubstitution,
  SubstitutionApiResponse,
  SubstitutionApiMetaResponse,
} from '@/types';
import type { SubstitutionSnapshot } from '@/types/dashboard';
import { processApiResponse } from '@/lib/data-processing';
import { formatDateForApi } from '@/lib/utils';
import { getDeviceId } from '@/lib/analytics/device-id';
import { ANALYTICS_EVENTS } from '@/lib/analytics/events';
import { captureClientEvent } from '@/lib/analytics/posthog-client';

interface UseSubstitutionsResult {
  substitutions: ProcessedSubstitution[];
  isLoading: boolean;
  error: string | null;
  metaResponse: SubstitutionApiMetaResponse | null;
  resolvedDateKey: string | null;
  lastUpdate: string | null;
  isStale: boolean;
  fetchedAt: string | null;
  refetch: () => void;
}

const cache = new Map<
  string,
  {
    data: ProcessedSubstitution[];
    timestamp: number;
    lastUpdate: string | null;
    isStale: boolean;
    fetchedAt: string;
  }
>();
const CACHE_DURATION = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

const getCacheKey = (date: Date): string => formatDateForApi(date);

const pruneCache = () => {
  if (cache.size <= MAX_CACHE_ENTRIES) {
    return;
  }

  const entries = [...cache.entries()].sort(
    (a, b) => a[1].timestamp - b[1].timestamp
  );
  const overflow = cache.size - MAX_CACHE_ENTRIES;

  for (let index = 0; index < overflow; index += 1) {
    cache.delete(entries[index][0]);
  }
};

export function useSubstitutions(
  selectedDate: Date,
  initial?: SubstitutionSnapshot
): UseSubstitutionsResult {
  const selectedDateKey = getCacheKey(selectedDate);
  const seed = initial?.dateKey === selectedDateKey ? initial : undefined;
  const skipInitialFetch = useRef(Boolean(seed));
  const [substitutions, setSubstitutions] = useState<ProcessedSubstitution[]>(
    () =>
      seed?.data?.type === 'substitution'
        ? processApiResponse(seed.data.rows)
        : []
  );
  const [isLoading, setIsLoading] = useState(!seed);
  const [error, setError] = useState<string | null>(seed?.error ?? null);
  const [metaResponse, setMetaResponse] =
    useState<SubstitutionApiMetaResponse | null>(
      seed?.data?.type === 'meta' ? seed.data : null
    );
  const [resolvedDateKey, setResolvedDateKey] = useState<string | null>(
    seed?.dateKey ?? null
  );
  const [lastUpdate, setLastUpdate] = useState<string | null>(
    seed?.data?.type === 'substitution' ? (seed.data.lastUpdate ?? null) : null
  );
  const [isStale, setIsStale] = useState(seed?.isStale ?? false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(
    seed?.fetchedAt ?? null
  );
  const abortControllerRef = useRef<AbortController | null>(null);

  const buildErrorMessage = useCallback(async (response: Response) => {
    const defaultMessage = `Request failed with status ${response.status}`;

    try {
      const text = await response.text();
      if (!text.trim()) {
        return defaultMessage;
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          const data = JSON.parse(text) as {
            error?: unknown;
            message?: unknown;
          };
          if (typeof data.error === 'string' && data.error.trim()) {
            return data.error.trim();
          }
          if (typeof data.message === 'string' && data.message.trim()) {
            return data.message.trim();
          }
        } catch {
          return text.trim();
        }
      }

      return text.trim();
    } catch {
      return defaultMessage;
    }
  }, []);

  const fetchSubstitutions = useCallback(async () => {
    const cacheKey = selectedDateKey;
    const start = Date.now();

    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
      setSubstitutions(cached.data);
      setLastUpdate(cached.lastUpdate);
      setIsStale(cached.isStale);
      setFetchedAt(cached.fetchedAt);
      setIsLoading(false);
      setError(null);
      setMetaResponse(null);
      setResolvedDateKey(cacheKey);
      captureClientEvent(ANALYTICS_EVENTS.SUBSTITUTIONS_FETCH_SUCCESS, {
        source: 'cache',
        result_count: cached.data.length,
        duration_ms: Date.now() - start,
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);
    setMetaResponse(null);
    setLastUpdate(null);
    setIsStale(false);

    const dateString = selectedDateKey;

    captureClientEvent(ANALYTICS_EVENTS.SUBSTITUTIONS_FETCH_STARTED, {
      date: dateString,
      source: 'network',
    });

    try {
      const deviceId = getDeviceId();
      const response = await fetch(`/api/substitutions?date=${dateString}`, {
        signal: controller.signal,
        headers: deviceId ? { 'x-device-id': deviceId } : undefined,
      });

      if (!response.ok) {
        const message = await buildErrorMessage(response);
        throw new Error(message);
      }

      const data: SubstitutionApiResponse = await response.json();
      if (controller.signal.aborted) return;
      if (String(data.date) !== dateString && data.type === 'substitution' && data.schoolDays?.includes(data.date)) {
        // The calendar changed since SSR. Refresh the selection and plan together.
        window.location.reload();
        return;
      }
      if (String(data.date) !== dateString)
        throw new Error(
          'Die gelieferten Vertretungsdaten gehören zu einem anderen Datum.'
        );
      const receivedAt = new Date().toISOString();
      const stale = response.headers.get('X-Data-Source') === 'stale-cache';
      setFetchedAt(receivedAt);
      setIsStale(stale);

      if (data.type === 'meta') {
        setSubstitutions([]);
        setMetaResponse(data);
        setResolvedDateKey(dateString);
        captureClientEvent(ANALYTICS_EVENTS.SUBSTITUTIONS_FETCH_META, {
          date: data.date,
          duration_ms: Date.now() - start,
        });
        return;
      }

      const processed = processApiResponse(data.rows);
      const updated = data.lastUpdate ?? null;
      setLastUpdate(updated);
      cache.set(cacheKey, {
        data: processed,
        timestamp: Date.now(),
        lastUpdate: updated,
        isStale: stale,
        fetchedAt: receivedAt,
      });
      pruneCache();

      setSubstitutions(processed);
      setMetaResponse(null);
      setResolvedDateKey(dateString);

      captureClientEvent(ANALYTICS_EVENTS.SUBSTITUTIONS_FETCH_SUCCESS, {
        source: 'network',
        date: data.date,
        result_count: processed.length,
        duration_ms: Date.now() - start,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }

      console.error('Failed to fetch substitutions:', err);

      const message =
        err instanceof Error
          ? err.message
          : 'Fehler beim Laden der Vertretungen. Bitte versuchen Sie es später erneut.';

      setError(message);
      setSubstitutions([]);
      setMetaResponse(null);
      setResolvedDateKey(dateString);

      captureClientEvent(ANALYTICS_EVENTS.SUBSTITUTIONS_FETCH_ERROR, {
        date: dateString,
        duration_ms: Date.now() - start,
        message_length: message.length,
      });
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [selectedDateKey, buildErrorMessage]);

  const refetch = useCallback(() => {
    const cacheKey = selectedDateKey;
    cache.delete(cacheKey);
    fetchSubstitutions();
  }, [selectedDateKey, fetchSubstitutions]);

  useEffect(() => {
    if (skipInitialFetch.current) {
      skipInitialFetch.current = false;
      return;
    }
    fetchSubstitutions();

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchSubstitutions]);

  return {
    substitutions: resolvedDateKey === selectedDateKey ? substitutions : [],
    isLoading,
    error,
    metaResponse,
    resolvedDateKey,
    lastUpdate,
    isStale,
    fetchedAt,
    refetch,
  };
}
