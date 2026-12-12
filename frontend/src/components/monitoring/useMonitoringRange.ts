import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { MonitoringRange } from '../../types';

const VALID_RANGES: MonitoringRange[] = ['1h', '6h', '24h', '7d', '30d'];

export function useMonitoringRange() {
  const [searchParams] = useSearchParams();
  const [range, setRangeState] = useState<MonitoringRange>(() => {
    const requested = new URLSearchParams(window.location.search).get('range');
    return VALID_RANGES.includes(requested as MonitoringRange) ? requested as MonitoringRange : '24h';
  });
  const setRange = useCallback((next: MonitoringRange) => setRangeState(next), []);
  return { range, setRange, searchParams };
}
