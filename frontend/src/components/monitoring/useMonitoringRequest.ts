import { useCallback, useEffect, useState } from 'react';

export function useMonitoringRequest<T>(request: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>();

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await request();
      setData(result);
      setLastUpdated(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tải dữ liệu giám sát.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { void refresh(); }, [refresh]);
  return { data, loading, error, lastUpdated, refresh, setData };
}
