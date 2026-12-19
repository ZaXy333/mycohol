import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import '../styles/PolishDatePicker.css';

const MONTHS_PL = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
] as const;

const WEEKDAYS_PL = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

const parseIsoDate = (iso: string): { year: number; month: number; day: number } | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const check = new Date(year, month, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

const toIsoDate = (year: number, month: number, day: number): string =>
  `${year}-${pad2(month + 1)}-${pad2(day)}`;

const isoToDisplay = (iso: string): string => {
  const parsed = parseIsoDate(iso);
  if (!parsed) return '';
  return `${pad2(parsed.day)}-${pad2(parsed.month + 1)}-${parsed.year}`;
};

const parseDisplayToIso = (raw: string): string | null => {
  const match = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/.exec(raw.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const year = Number(match[3]);
  const check = new Date(year, month, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month ||
    check.getDate() !== day
  ) {
    return null;
  }
  return toIsoDate(year, month, day);
};

interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

const buildMonthGrid = (year: number, month: number): CalendarCell[] => {
  const firstOfMonth = new Date(year, month, 1);
  // Poniedziałek = 0 ... Niedziela = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - startOffset);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i,
    );
    cells.push({
      iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
      day: d.getDate(),
      inCurrentMonth: d.getMonth() === month && d.getFullYear() === year,
    });
  }
  return cells;
};

export interface PolishDatePickerProps {
  id?: string;
  /** Data w formacie ISO `YYYY-MM-DD`. */
  value: string;
  onChange: (nextIso: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Otwiera kalendarz od razu po zamontowaniu (przydatne przy edycji inline). */
  defaultOpen?: boolean;
  /** Wywoływane przy zamknięciu kalendarza (Escape / klik poza / przycisk Zamknij). */
  onClose?: () => void;
}

const getTodayInfo = () => {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
    iso: toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
  };
};

const PolishDatePicker = ({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = 'DD-MM-RRRR',
  defaultOpen = false,
  onClose,
}: PolishDatePickerProps) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [today] = useState(getTodayInfo);

  const parsedValue = useMemo(() => parseIsoDate(value), [value]);

  const [open, setOpen] = useState(defaultOpen);
  const [textValue, setTextValue] = useState<string>(() => isoToDisplay(value));
  const [prevPropValue, setPrevPropValue] = useState(value);
  const [viewYear, setViewYear] = useState<number>(
    () => parsedValue?.year ?? today.year,
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => parsedValue?.month ?? today.month,
  );

  // Synchronizacja gdy rodzic zmieni `value` z zewnątrz (bez useEffect)
  if (value !== prevPropValue) {
    setPrevPropValue(value);
    setTextValue(isoToDisplay(value));
    const parsed = parseIsoDate(value);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        onClose?.();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        onClose?.();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const cells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const yearOptions = useMemo(() => {
    const minYear = Math.min(2015, viewYear - 5);
    const maxYear = Math.max(today.year + 1, viewYear + 2);
    const list: number[] = [];
    for (let y = maxYear; y >= minYear; y -= 1) {
      list.push(y);
    }
    return list;
  }, [today.year, viewYear]);

  const openCalendar = () => {
    if (disabled) return;
    if (parsedValue) {
      setViewYear(parsedValue.year);
      setViewMonth(parsedValue.month);
    }
    setOpen(true);
  };

  const handleTextChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setTextValue(raw);
    const iso = parseDisplayToIso(raw);
    if (iso) {
      const parsed = parseIsoDate(iso);
      if (parsed) {
        setViewYear(parsed.year);
        setViewMonth(parsed.month);
      }
      onChange(iso);
    }
  };

  const handleTextBlur = () => {
    const iso = parseDisplayToIso(textValue);
    if (iso) {
      setTextValue(isoToDisplay(iso));
      onChange(iso);
    } else {
      setTextValue(isoToDisplay(value));
    }
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectDate = (iso: string) => {
    setTextValue(isoToDisplay(iso));
    onChange(iso);
    setOpen(false);
    onClose?.();
  };

  const selectToday = () => {
    setViewYear(today.year);
    setViewMonth(today.month);
    selectDate(today.iso);
  };

  return (
    <div className="pdp" ref={rootRef}>
      <div className="pdp-input-wrap">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          className="pdp-input"
          placeholder={placeholder}
          value={textValue}
          disabled={disabled}
          onChange={handleTextChange}
          onBlur={handleTextBlur}
          onFocus={openCalendar}
          aria-haspopup="dialog"
          aria-expanded={open}
        />
        <button
          type="button"
          className="pdp-toggle"
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openCalendar())}
          aria-label="Otwórz kalendarz"
        >
          <Calendar size={16} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div
          className="pdp-popover"
          role="dialog"
          aria-label="Wybierz datę"
        >
          <div className="pdp-nav">
            <button
              type="button"
              className="pdp-nav__btn"
              onClick={goPrevMonth}
              aria-label="Poprzedni miesiąc"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>

            <div className="pdp-nav__selects">
              <select
                className="pdp-select"
                aria-label="Miesiąc"
                value={viewMonth}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setViewMonth(Number(e.target.value))
                }
              >
                {MONTHS_PL.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                className="pdp-select pdp-select--year"
                aria-label="Rok"
                value={viewYear}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setViewYear(Number(e.target.value))
                }
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="pdp-nav__btn"
              onClick={goNextMonth}
              aria-label="Następny miesiąc"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="pdp-weekdays" aria-hidden="true">
            {WEEKDAYS_PL.map((wd) => (
              <span key={wd} className="pdp-weekday">
                {wd}
              </span>
            ))}
          </div>

          <div className="pdp-days">
            {cells.map((cell) => {
              const isSelected = cell.iso === value;
              const isToday = cell.iso === today.iso;
              const classes = [
                'pdp-day',
                !cell.inCurrentMonth ? 'is-outside' : '',
                isToday ? 'is-today' : '',
                isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={cell.iso}
                  type="button"
                  className={classes}
                  aria-pressed={isSelected}
                  onClick={() => selectDate(cell.iso)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="pdp-footer">
            <button
              type="button"
              className="pdp-footer__btn pdp-footer__btn--today"
              onClick={selectToday}
            >
              Dziś
            </button>
            <button
              type="button"
              className="pdp-footer__btn"
              onClick={() => {
                setOpen(false);
                onClose?.();
              }}
            >
              Zamknij
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PolishDatePicker;
