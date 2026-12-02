import React, { useEffect, useState } from 'react';

export interface AppDialogModalProps {
  isOpen: boolean;
  mode?: 'alert' | 'confirm' | 'prompt';
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  inputLabel?: string;
  defaultValue?: string;
  placeholder?: string;
  onConfirm: (value?: string) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Shared accessible modal replacing native browser alert/confirm/prompt dialogs.
 */
export const AppDialogModal: React.FC<AppDialogModalProps> = ({
  isOpen,
  mode = 'confirm',
  title,
  message,
  confirmLabel,
  cancelLabel = 'Hủy',
  danger = false,
  loading = false,
  inputLabel,
  defaultValue = '',
  placeholder,
  onConfirm,
  onCancel
}) => {
  const [inputValue, setInputValue] = useState(defaultValue);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setInputValue(defaultValue);
      setValidationError(null);
    }
  }, [isOpen, defaultValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onCancel]);

  if (!isOpen) return null;

  const resolvedConfirmLabel =
    confirmLabel || (mode === 'alert' ? 'Đã hiểu' : 'Xác nhận');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'prompt') {
      const trimmed = inputValue.trim();
      if (!trimmed) {
        setValidationError('Vui lòng nhập nội dung trước khi xác nhận.');
        return;
      }
      void onConfirm(trimmed);
      return;
    }
    void onConfirm();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-dialog-title"
      onClick={() => {
        if (!loading) onCancel();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.56)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 1200
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 40px rgba(15, 23, 42, 0.2)',
          overflow: 'hidden'
        }}
      >
        <div style={{ padding: '20px 22px 14px', borderBottom: '1px solid #f1f5f9' }}>
          <h2
            id="app-dialog-title"
            style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}
          >
            {title}
          </h2>
        </div>

        <div style={{ padding: '16px 22px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#334155' }}>
            {message}
          </p>

          {mode === 'prompt' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {inputLabel && (
                <label style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                  {inputLabel}
                </label>
              )}
              <textarea
                rows={3}
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={placeholder}
                autoFocus
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13.5px',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                  boxSizing: 'border-box'
                }}
              />
              {validationError && (
                <span style={{ fontSize: '12.5px', color: '#dc2626' }}>{validationError}</span>
              )}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '14px 22px',
            backgroundColor: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px'
          }}
        >
          {mode !== 'alert' && (
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer'
              }}
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="submit"
            disabled={loading}
            style={{
              padding: '9px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: danger ? '#dc2626' : 'var(--color-primary, #095744)',
              color: '#ffffff',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1
            }}
          >
            {loading ? 'Đang xử lý...' : resolvedConfirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
