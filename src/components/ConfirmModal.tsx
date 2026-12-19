import { useEffect, useId } from 'react';
import type { MouseEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import '../styles/ConfirmModal.css';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmModal = ({
  open,
  title,
  message,
  confirmLabel = 'Usuń',
  cancelLabel = 'Anuluj',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) => {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !loading) {
      onCancel();
    }
  };

  return (
    <div className="cm-backdrop" onClick={handleBackdropClick}>
      <div
        className="cm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="cm-head">
          <div className={`cm-icon cm-icon--${variant}`} aria-hidden="true">
            <AlertTriangle size={20} />
          </div>

          <div className="cm-head__text">
            <h2 id={titleId} className="cm-title">
              {title}
            </h2>
            <p id={descId} className="cm-message">
              {message}
            </p>
          </div>

          <button
            type="button"
            className="cm-close"
            onClick={onCancel}
            disabled={loading}
            aria-label="Zamknij okno"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <footer className="cm-footer">
          <button
            type="button"
            className="cm-btn cm-btn--secondary"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`cm-btn cm-btn--${variant}`}
            onClick={onConfirm}
            disabled={loading}
            autoFocus
          >
            {loading ? 'Przetwarzanie…' : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
};

export default ConfirmModal;
