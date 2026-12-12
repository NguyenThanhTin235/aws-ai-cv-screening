import React, { useEffect, useId, useRef } from 'react';
import { lockDocumentScroll } from '../../utils/scrollLock';

interface AdminActionModalProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  busy?: boolean;
  disabled?: boolean;
  onCancel: () => void;
  onConfirm: (event: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
}

export const AdminActionModal: React.FC<AdminActionModalProps> = ({ open, title, description, confirmLabel, busy = false, disabled = false, onCancel, onConfirm, children }) => {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  onCancelRef.current = onCancel;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlockScroll = lockDocumentScroll();
    cancelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) onCancelRef.current();
      if (event.key === 'Tab') {
        const dialog = document.querySelector<HTMLElement>('.ad-action-modal[aria-modal="true"]');
        if (!dialog) return;
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      unlockScroll();
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="ad-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
      <form className="ad-modal ad-action-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} onSubmit={onConfirm}>
        <header className="ad-action-modal-header"><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</header>
        <div className="ad-action-modal-body">{children}</div>
        <footer className="ad-action-modal-footer">
          <button ref={cancelRef} className="ad-btn" type="button" onClick={onCancel} disabled={busy}>Hủy</button>
          <button className="ad-btn ad-btn-primary" type="submit" disabled={busy || disabled}>{busy ? 'Đang xử lý' : confirmLabel}</button>
        </footer>
      </form>
    </div>
  );
};
