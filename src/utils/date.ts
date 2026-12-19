/**
 * Pomocniki do parsowania i formatowania dat ocen.
 * Obsługują m.in. `YYYY-MM-DD`, ISO 8601 oraz format PostgreSQL `YYYY-MM-DD HH:mm:ss+00`.
 */

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Parsuje string daty (np. `"2026-11-24"`, `"2026-11-24 18:00:00+00"`, ISO 8601)
 * do obiektu `Date`. Dla samych dat `YYYY-MM-DD` tworzy datę w lokalnej strefie
 * czasowej, unikając przesunięcia o dzień.
 */
export const parseDateValue = (raw?: string | null): Date | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const local = new Date(year, month, day);
    if (
      local.getFullYear() === year &&
      local.getMonth() === month &&
      local.getDate() === day
    ) {
      return local;
    }
    return null;
  }

  // Normalizacja formatu Postgres timestamptz (`2026-11-24 18:00:00+00` -> `2026-11-24T18:00:00+00:00`)
  const normalized = trimmed
    .replace(/^(\d{4}-\d{2}-\d{2})\s+/, '$1T')
    .replace(/([+-]\d{2})$/, '$1:00');

  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;

  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
};

/** Zwraca lokalną datę w formacie `YYYY-MM-DD` (np. do inputów i kluczy heatmapy). */
export const toIsoDateInput = (raw?: string | Date | null): string => {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (DATE_ONLY_RE.test(trimmed)) return trimmed;
  }
  const date = raw instanceof Date ? raw : parseDateValue(raw);
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

/** Formatuje datę po polsku (`pl-PL`, np. `24.11.2026`). */
export const formatDatePl = (raw?: string | Date | null): string => {
  if (!raw) return '';
  const date = raw instanceof Date ? raw : parseDateValue(raw);
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

/** Zwraca datę degustacji oceny (`tasting_date` z fallbackiem na `created_at`). */
export const getRatingDateSource = (rating: {
  tasting_date?: string | null;
  created_at?: string | null;
}): string => rating.tasting_date || rating.created_at || '';
