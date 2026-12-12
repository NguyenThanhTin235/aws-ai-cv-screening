import React, { useId, useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { MonitoringSeries } from '../../types';

interface Props {
  series: MonitoringSeries[];
  title: string;
  loading?: boolean;
  height?: number;
  selectedId?: string;
  onSelect?: (id: string) => void;
  unit?: string;
  className?: string;
}

export const MetricTimeSeriesChart: React.FC<Props> = ({ series, title, loading, height = 280, selectedId, onSelect, unit = '', className = '' }) => {
  const selected = series.find((item) => item.id === selectedId) || series[0];
  const gradientId = `metric-fill-${useId().replace(/:/g, '')}`;
  const data = useMemo(() => (selected?.values || []).map((point) => ({
    time: point.timestamp,
    value: point.value
  })), [selected]);

  return (
    <section className={`mon-panel mon-chart-panel ${className}`}>
      <header className="mon-panel-header">
        <div>
          <h2>{title}</h2>
          {selected && <p>{selected.label}</p>}
        </div>
        {onSelect && series.length > 1 && (
          <label className="mon-control-label">
            <span>Chỉ số</span>
            <select value={selected?.id || ''} onChange={(event) => onSelect(event.target.value)}>
              {series.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        )}
      </header>
      {loading ? <div className="mon-chart-skeleton" style={{ height }} aria-label="Đang tải biểu đồ" /> : !selected || data.length === 0 ? (
        <div className="mon-empty">Chưa có điểm dữ liệu trong khoảng thời gian này.</div>
      ) : (
        <div className="mon-chart-frame" style={{ width: '100%', minWidth: 0, height }}>
          <ResponsiveContainer width="100%" height={height} minWidth={0}>
            <AreaChart data={data} margin={{ top: 12, right: 12, left: 2, bottom: 2 }}>
              <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--mon-accent)" stopOpacity={0.18} /><stop offset="95%" stopColor="var(--mon-accent)" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--mon-rule)" />
              <XAxis dataKey="time" tickFormatter={(value) => new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} minTickGap={36} tick={{ fontSize: 11, fill: 'var(--mon-muted)' }} axisLine={false} tickLine={false} />
              <YAxis width={48} tick={{ fontSize: 11, fill: 'var(--mon-muted)' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip labelFormatter={(value) => new Date(String(value)).toLocaleString('vi-VN')} formatter={(value) => [`${value ?? '—'}${unit ? ` ${unit}` : ''}`, selected.label]} contentStyle={{ borderRadius: 8, borderColor: 'var(--mon-rule)', background: 'var(--mon-panel)', color: 'var(--mon-ink)', boxShadow: '0 8px 24px rgba(15, 35, 25, .12)' }} labelStyle={{ color: 'var(--mon-muted)', marginBottom: 4 }} />
              <Area type="linear" dataKey="value" stroke="var(--mon-accent)" strokeWidth={2} fill={`url(#${gradientId})`} activeDot={{ r: 4 }} connectNulls={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
};
