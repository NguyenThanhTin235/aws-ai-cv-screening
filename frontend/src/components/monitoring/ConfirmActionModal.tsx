import React, { useState } from 'react';

interface Props {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  requiredText?: string;
  requireReason?: boolean;
  busy?: boolean;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: (values: { reason: string }) => void;
}

export const ConfirmActionModal: React.FC<Props> = ({ open, title, description, confirmLabel, requiredText, requireReason = true, busy, destructive, onCancel, onConfirm }) => {
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  if (!open) return null;
  const valid = (!requireReason || reason.trim().length >= 8) && (!requiredText || confirmation === requiredText);
  const cancel = () => {
    setReason('');
    setConfirmation('');
    onCancel();
  };
  const confirm = () => {
    if (!valid || busy) return;
    onConfirm({ reason: reason.trim() });
  };

  return (
    <div className="mon-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel(); }}>
      <section className="mon-modal" role="dialog" aria-modal="true" aria-labelledby="mon-confirm-title">
        <h2 id="mon-confirm-title">{title}</h2>
        <p>{description}</p>
        {requiredText && <label className="mon-field"><span>Nhập chính xác: <strong>{requiredText}</strong></span><input autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>}
        {requireReason && <label className="mon-field"><span>Lý do xử lý</span><textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Nhập lý do, tối thiểu 8 ký tự" /></label>}
        <div className="mon-modal-actions">
          <button type="button" className="mon-button" onClick={cancel} disabled={busy}>Hủy</button>
          <button type="button" className={`mon-button ${destructive ? 'is-danger' : 'is-primary'}`} onClick={confirm} disabled={!valid || busy}>
            {busy ? 'Đang xử lý' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
};
