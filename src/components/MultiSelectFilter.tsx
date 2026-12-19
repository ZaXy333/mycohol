import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import '../styles/MultiSelectFilter.css';

export interface MultiSelectOption {
  value: string;
  label: string;
}

export interface MultiSelectFilterProps {
  label: string;
  emptyLabel: string;
  options: readonly MultiSelectOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
}

const MultiSelectFilter = ({
  label,
  emptyLabel,
  options,
  selected,
  onChange,
}: MultiSelectFilterProps) => {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const toggleValue = (val: string) => {
    if (selected.includes(val)) {
      onChange(selected.filter((item) => item !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  const selectedLabels = options
    .filter((opt) => selected.includes(opt.value))
    .map((opt) => opt.label);

  const buttonText =
    selectedLabels.length === 0
      ? emptyLabel
      : selectedLabels.length === 1
        ? `${label}: ${selectedLabels[0]}`
        : `${label} (${selectedLabels.length})`;

  return (
    <div className={`msf${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className={`msf-trigger${selected.length > 0 ? ' is-active' : ''}`}
        aria-expanded={open}
        aria-controls={menuId}
        aria-haspopup="listbox"
        title={
          selectedLabels.length > 0
            ? `${label}: ${selectedLabels.join(', ')}`
            : emptyLabel
        }
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="msf-trigger__text">{buttonText}</span>
        <ChevronDown size={15} className="msf-trigger__chevron" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          className="msf-menu"
          role="listbox"
          aria-multiselectable="true"
          aria-label={label}
        >
          <ul className="msf-list">
            {options.map((opt) => {
              const checked = selected.includes(opt.value);
              return (
                <li key={opt.value} role="option" aria-selected={checked}>
                  <button
                    type="button"
                    className={`msf-option${checked ? ' is-checked' : ''}`}
                    aria-pressed={checked}
                    onClick={() => toggleValue(opt.value)}
                  >
                    <span className="msf-box" aria-hidden="true">
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="msf-option__label">{opt.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          {selected.length > 0 && (
            <div className="msf-footer">
              <button
                type="button"
                className="msf-clear"
                onClick={() => onChange([])}
              >
                Wyczyść ({selected.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MultiSelectFilter;
