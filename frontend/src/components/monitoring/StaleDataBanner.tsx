import React from 'react';

interface Props {
  stale?: boolean;
  warnings?: string[];
  cachedAt?: string;
}

export const StaleDataBanner: React.FC<Props> = ({ stale, warnings = [], cachedAt }) => {
  if (!stale && warnings.length === 0) return null;
  return (
    <div className={`mon-data-notice ${stale ? 'is-stale' : 'is-warning'}`} role="status">
      <strong>{stale ? 'Dữ liệu đang dùng bản lưu đệm cũ' : 'Một phần dữ liệu chưa sẵn sàng'}</strong>
      {cachedAt && <span>Lần cập nhật thành công gần nhất: {new Date(cachedAt).toLocaleString('vi-VN')}</span>}
      {warnings.map((warning) => <span key={warning}>{warning}</span>)}
    </div>
  );
};
