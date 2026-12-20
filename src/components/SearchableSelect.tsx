import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import '../styles/SearchableSelect.css';

export interface SearchableOption {
  value: string;
  label: string;
  /** Opcjonalny prefix, np. flaga kraju (🇵🇱). */
  icon?: string;
  /** Dodatkowe słowa kluczowe do wyszukiwania (np. "stany", "scotland"). */
  keywords?: readonly string[];
  /** Nazwa sekcji wyświetlana przy pustym filtrze (np. "Najczęstsze"). */
  group?: string;
}

export interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  options: readonly SearchableOption[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Pozwala wpisać własną wartość spoza listy. */
  allowCustom?: boolean;
  ariaLabel?: string;
}

const normalizeSearch = (raw: string): string =>
  raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .trim();

const SearchableSelect = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Wybierz lub wpisz…',
  emptyText = 'Brak pasujących wyników',
  disabled = false,
  allowCustom = true,
  ariaLabel,
}: SearchableSelectProps) => {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const selectedOption = useMemo(() => {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return null;
    return (
      options.find(
        (opt) =>
          opt.value.toLowerCase() === trimmed ||
          opt.label.toLowerCase() === trimmed,
      ) ?? null
    );
  }, [options, value]);

  const filteredOptions = useMemo(() => {
    const normQuery = normalizeSearch(query);
    if (!normQuery) return [...options];

    const startsWithMatches: SearchableOption[] = [];
    const containsMatches: SearchableOption[] = [];

    for (const opt of options) {
      const labelNorm = normalizeSearch(opt.label);
      const valueNorm = normalizeSearch(opt.value);
      const keywordsNorm = (opt.keywords ?? []).map(normalizeSearch);

      const startsWith =
        labelNorm.startsWith(normQuery) ||
        valueNorm.startsWith(normQuery) ||
        keywordsNorm.some((kw) => kw.startsWith(normQuery));

      if (startsWith) {
        startsWithMatches.push(opt);
        continue;
      }

      const contains =
        labelNorm.includes(normQuery) ||
        valueNorm.includes(normQuery) ||
        keywordsNorm.some((kw) => kw.includes(normQuery));

      if (contains) {
        containsMatches.push(opt);
      }
    }

    return [...startsWithMatches, ...containsMatches];
  }, [options, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const norm = normalizeSearch(trimmedQuery);
    return options.some(
      (opt) =>
        normalizeSearch(opt.label) === norm || normalizeSearch(opt.value) === norm,
    );
  }, [options, trimmedQuery]);

  const showCustomRow = allowCustom && trimmedQuery.length > 0 && !hasExactMatch;
  const totalSelectable = filteredOptions.length + (showCustomRow ? 1 : 0);
  const safeHighlighted =
    totalSelectable > 0
      ? Math.min(highlightedIndex, totalSelectable - 1)
      : -1;

  // Zamknięcie przy kliknięciu poza komponentem
  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        if (allowCustom && query.trim()) {
          onChange(query.trim());
        }
        setOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open, allowCustom, query, onChange]);

  const openDropdown = () => {
    if (disabled) return;
    setOpen(true);
    setHighlightedIndex(0);
  };

  const selectValue = (nextVal: string) => {
    onChange(nextVal);
    setQuery('');
    setOpen(false);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setQuery(raw);
    setHighlightedIndex(0);
    if (!open) setOpen(true);
    if (raw === '') {
      onChange('');
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setQuery('');
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        openDropdown();
      } else if (totalSelectable > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalSelectable);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (open && totalSelectable > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + totalSelectable) % totalSelectable,
        );
      }
      return;
    }

    if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (safeHighlighted >= 0 && safeHighlighted < filteredOptions.length) {
        selectValue(filteredOptions[safeHighlighted].value);
      } else if (showCustomRow) {
        selectValue(trimmedQuery);
      }
    }
  };

  const displayValue = open ? query : value;
  const showPrefixIcon = !open && Boolean(selectedOption?.icon);
  const showGroupHeaders = !query.trim();

  return (
    <div className={`ss${open ? ' is-open' : ''}`} ref={rootRef}>
      <div className="ss-control">
        {showPrefixIcon && (
          <span className="ss-prefix-icon" aria-hidden="true">
            {selectedOption?.icon}
          </span>
        )}

        <input
          ref={inputRef}
          id={id}
          type="text"
          className={`ss-input${showPrefixIcon ? ' has-prefix' : ''}`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          autoComplete="off"
          placeholder={open && value ? value : placeholder}
          value={displayValue}
          disabled={disabled}
          onFocus={openDropdown}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
        />

        {value && !disabled && (
          <button
            type="button"
            className="ss-clear"
            aria-label="Wyczyść wybór"
            onClick={() => {
              onChange('');
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="ss-toggle"
          tabIndex={-1}
          disabled={disabled}
          aria-label={open ? 'Zamknij listę' : 'Otwórz listę'}
          onClick={() => {
            if (open) {
              setOpen(false);
              setQuery('');
            } else {
              openDropdown();
              inputRef.current?.focus();
            }
          }}
        >
          <ChevronDown
            size={16}
            className={`ss-chevron${open ? ' is-rotated' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && (
        <div className="ss-popover">
          <ul id={listboxId} role="listbox" className="ss-list">
            {filteredOptions.length === 0 && !showCustomRow ? (
              <li className="ss-empty">{emptyText}</li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const prevGroup = idx > 0 ? filteredOptions[idx - 1].group : undefined;
                const renderGroupHeader =
                  showGroupHeaders && opt.group && opt.group !== prevGroup;
                const isSelected =
                  selectedOption?.value.toLowerCase() === opt.value.toLowerCase();
                const isHighlighted = idx === safeHighlighted;

                return (
                  <li key={`${opt.group ?? 'all'}-${opt.value}`} role="none">
                    {renderGroupHeader && (
                      <div className="ss-group-label" aria-hidden="true">
                        {opt.group}
                      </div>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`ss-option${isSelected ? ' is-selected' : ''}${
                        isHighlighted ? ' is-highlighted' : ''
                      }`}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectValue(opt.value);
                      }}
                    >
                      {opt.icon && (
                        <span className="ss-option__icon" aria-hidden="true">
                          {opt.icon}
                        </span>
                      )}
                      <span className="ss-option__label">{opt.label}</span>
                      {isSelected && (
                        <Check
                          size={14}
                          className="ss-option__check"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })
            )}

            {showCustomRow && (
              <li role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className={`ss-option ss-option--custom${
                    safeHighlighted === filteredOptions.length
                      ? ' is-highlighted'
                      : ''
                  }`}
                  onMouseEnter={() => setHighlightedIndex(filteredOptions.length)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectValue(trimmedQuery);
                  }}
                >
                  <span className="ss-option__label">
                    Użyj własnej wartości: <strong>„{trimmedQuery}”</strong>
                  </span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};

export default SearchableSelect;
