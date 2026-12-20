import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { MonitoringRange } from '../../types';

const RANGES: Array<{ value: MonitoringRange; label: string }> = [
  { value: '1h', label: '1 giờ' },
  { value: '6h', label: '6 giờ' },
  { value: '24h', label: '24 giờ' },
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' }
];

interface Props {
  range: MonitoringRange;
  onRangeChange: (range: MonitoringRange) => void;
  onRefresh: () => void;
  lastUpdated?: string;
  loading?: boolean;
  refreshMs?: number;
  hideRefresh?: boolean;}

export const MonitoringToolbar: React.FC<Props> = ({ range, onRangeChange, onRefresh, lastUpdated, loading, refreshMs = 180_000, hideRefresh = false }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [refreshInterval, setRefreshInterval] = useState(refreshMs);
  const loadingRef = useRef(Boolean(loading));
  loadingRef.current = Boolean(loading);
  const rangeOptions = useMemo(() => RANGES, []);

  useEffect(() => {
    if (refreshInterval <= 0) return;
    const timer = window.setInterval(() => {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (document.visibilityState === 'visible' && online && !loadingRef.current) {
        onRefresh();
      }
    }, refreshInterval);
    return () => window.clearInterval(timer);
  }, [onRefresh, refreshInterval]);

  const selectRange = (next: MonitoringRange) => {
    onRangeChange(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('range', next);
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="mon-toolbar" aria-label="Bộ lọc dữ liệu giám sát">
      <div className="mon-range-group" role="group" aria-label="Khoảng thời gian">
        {rangeOptions.map((item) => (
          <button key={item.value} type="button" aria-pressed={range === item.value} onClick={() => selectRange(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="mon-toolbar-actions">
        <label className="mon-refresh-select">
          <span>Tự động làm mới</span>
          <select value={String(refreshInterval)} onChange={(event) => setRefreshInterval(Number(event.target.value))}>
            <option value="60000">Mỗi phút</option>
            <option value="180000">Mỗi 3 phút</option>
            <option value="300000">Mỗi 5 phút</option>
            <option value="0">Tắt</option>
          </select>
        </label>
        {!hideRefresh && <span className="mon-last-updated">{lastUpdated ? `Cập nhật ${new Date(lastUpdated).toLocaleTimeString('vi-VN')}` : 'Chưa có dữ liệu mới'}</span>}
        {!hideRefresh && <button type="button" className="mon-button" onClick={onRefresh} disabled={Boolean(loading)}>
          {loading ? 'Đang tải' : 'Làm mới'}
        </button>}
      </div>
    </div>
  );
};
