import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ArrowDown, ArrowUp, Download, Trophy, Users } from 'lucide-react';
import {
  formatDrinkTitle,
  getCategoryLabel,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import { fetchMyGroups, type GroupRecord } from '../lib/groups';
import {
  fetchAllRatings,
  fetchSessionIdsByGroups,
  getRatingValueForMoney,
  type RatingRecord,
} from '../lib/ratings';
import {
  formatDatePl,
  getRatingDateSource,
  parseDateValue,
} from '../utils/date';
import {
  calculateValueForMoney,
  getTier,
  getTierInfo,
  getTierLabel,
  round,
  type Tier,
} from '../utils/scoring';
import '../styles/Leaderboard.css';

type RankingScope = 'global' | 'group';
type SortKey = 'score' | 'value_for_money' | 'price' | 'date';
type ViewMode = 'all' | 'top10' | 'down10';

interface LeaderboardEntry {
  drink: DrinkRecord;
  avgScore: number;
  points10: number;
  tier: Tier;
  ratingsCount: number;
  valueForMoney: number | null;
  latestDate: string;
}

const CATEGORY_FILTERS: ReadonlyArray<{ value: DrinkCategoryFilter; label: string }> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
];

const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'score', label: 'Średnia punktów' },
  { value: 'value_for_money', label: 'Jakość do ceny' },
  { value: 'price', label: 'Cena' },
  { value: 'date', label: 'Data ostatniej oceny' },
];

const fmtNumber = (value: number, digits = 2): string =>
  value.toLocaleString('pl-PL', { maximumFractionDigits: digits });

const fmtDate = (iso: string): string => formatDatePl(iso);

const formatDateCardParts = (
  iso: string,
): { dayMonth: string; year: string } => {
  const date = parseDateValue(iso);
  if (!date) return { dayMonth: '–', year: '' };
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return {
    dayMonth: `${dd}.${mm}`,
    year: String(date.getFullYear()),
  };
};

const pluralizeRatings = (count: number): string => {
  if (count === 1) return '1 ocena';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} oceny`;
  }
  return `${count} ocen`;
};

const escapeCsvCell = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[;"\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
};

const fmtCsvNum = (value: number | null | undefined, digits = 2): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(round(value, digits)).replace('.', ',');
};

const exportEntriesToCsv = (entries: LeaderboardEntry[], scope: RankingScope): void => {
  const headers = [
    'Pozycja',
    'Kategoria',
    'Styl',
    'Marka',
    'Nazwa',
    'Kraj',
    'Podanie',
    'ABV (%)',
    'Cena (PLN)',
    'Średnia (0-100)',
    'Średnia (0-10)',
    'Poziom',
    'Jakość/cena',
    'Liczba ocen',
    'Ostatnia ocena',
  ];

  const rows = entries.map((entry, index) => [
    index + 1,
    getCategoryLabel(entry.drink.category),
    entry.drink.style ?? '',
    entry.drink.brand ?? '',
    entry.drink.name,
    entry.drink.country ?? '',
    entry.drink.serving ?? '',
    fmtCsvNum(entry.drink.abv, 2),
    fmtCsvNum(entry.drink.price, 2),
    fmtCsvNum(entry.avgScore, 1),
    fmtCsvNum(entry.points10, 2),
    getTierLabel(entry.tier),
    fmtCsvNum(entry.valueForMoney, 2),
    entry.ratingsCount,
    fmtDate(entry.latestDate),
  ]);

  const csvBody = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(';'))
    .join('\r\n');

  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `mycohol-ranking-${scope}-${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export interface LeaderboardProps {
  refreshKey: number;
  onSelectDrink: (drink: DrinkRecord) => void;
}

const Leaderboard = ({ refreshKey, onSelectDrink }: LeaderboardProps) => {
  const sortSelectId = useId();
  const groupSelectId = useId();

  const [ratings, setRatings] = useState<RatingRecord[]>([]);
  const [myGroups, setMyGroups] = useState<GroupRecord[]>([]);
  const [sessionIdsByGroup, setSessionIdsByGroup] = useState<
    Map<string, Set<string>>
  >(() => new Map());
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [scope, setScope] = useState<RankingScope>('global');
  const [category, setCategory] = useState<DrinkCategoryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('score');
  const [viewMode, setViewMode] = useState<ViewMode>('all');

  useEffect(() => {
    let active = true;

    Promise.all([fetchAllRatings(), fetchMyGroups()])
      .then(async ([rows, groups]) => {
        if (!active) return;
        const sessionsMap = await fetchSessionIdsByGroups(groups.map((g) => g.id));
        if (!active) return;
        setRatings(rows);
        setMyGroups(groups);
        setSessionIdsByGroup(sessionsMap);
        setSelectedGroupId((prev) =>
          prev && groups.some((g) => g.id === prev) ? prev : (groups[0]?.id ?? ''),
        );
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Nie udało się pobrać rankingu.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, retryTick]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError(null);
    setRetryTick((prev) => prev + 1);
  }, []);

  const activeGroup = useMemo(
    () => myGroups.find((g) => g.id === selectedGroupId) ?? myGroups[0] ?? null,
    [myGroups, selectedGroupId],
  );

  const activeGroupSessionIds = useMemo(() => {
    if (!activeGroup) return new Set<string>();
    return sessionIdsByGroup.get(activeGroup.id) ?? new Set<string>();
  }, [activeGroup, sessionIdsByGroup]);

  /** Oceny odfiltrowane po zakresie (Globalny / Grupowy) i z podpiętym trunkiem. */
  const scopedEntries = useMemo<LeaderboardEntry[]>(() => {
    if (scope === 'group' && !activeGroup) return [];

    const grouped = new Map<
      string,
      {
        drink: DrinkRecord;
        scoreSum: number;
        count: number;
        vfmSum: number;
        vfmCount: number;
        latestDate: string;
      }
    >();

    for (const row of ratings) {
      if (!row.drink) continue;
      if (
        scope === 'group' &&
        (!row.session_id || !activeGroupSessionIds.has(row.session_id))
      ) {
        continue;
      }

      const existing = grouped.get(row.drink.id);
      const vfm = getRatingValueForMoney(row);
      const ratingDate = getRatingDateSource(row);

      if (!existing) {
        grouped.set(row.drink.id, {
          drink: row.drink,
          scoreSum: row.normalized_score,
          count: 1,
          vfmSum: vfm ?? 0,
          vfmCount: vfm !== null ? 1 : 0,
          latestDate: ratingDate,
        });
      } else {
        existing.scoreSum += row.normalized_score;
        existing.count += 1;
        if (vfm !== null) {
          existing.vfmSum += vfm;
          existing.vfmCount += 1;
        }
        const rowTs = parseDateValue(ratingDate)?.getTime() ?? 0;
        const latestTs = parseDateValue(existing.latestDate)?.getTime() ?? 0;
        if (rowTs > latestTs) {
          existing.latestDate = ratingDate;
        }
      }
    }

    const list: LeaderboardEntry[] = [];
    for (const item of grouped.values()) {
      const avgScore = round(item.scoreSum / item.count, 1);
      const points10 = round(avgScore / 10, 2);
      const avgVfm =
        item.vfmCount > 0
          ? round(item.vfmSum / item.vfmCount, 2)
          : calculateValueForMoney(points10, item.drink.price);

      list.push({
        drink: item.drink,
        avgScore,
        points10,
        tier: getTier(points10),
        ratingsCount: item.count,
        valueForMoney: avgVfm,
        latestDate: item.latestDate,
      });
    }

    return list;
  }, [ratings, scope, activeGroup, activeGroupSessionIds]);

  const categoryCounts = useMemo(() => {
    const counts: Record<DrinkCategoryFilter, number> = {
      all: scopedEntries.length,
      beer: 0,
      whisky: 0,
      wine: 0,
    };
    for (const entry of scopedEntries) {
      const cat = entry.drink.category.toLowerCase();
      if (cat === 'beer' || cat === 'whisky' || cat === 'wine') {
        counts[cat] += 1;
      }
    }
    return counts;
  }, [scopedEntries]);

  const visibleEntries = useMemo(() => {
    const filtered =
      category === 'all'
        ? scopedEntries
        : scopedEntries.filter((e) => e.drink.category.toLowerCase() === category);

    const isBottom = viewMode === 'down10';

    const getNumericMetric = (entry: LeaderboardEntry): number | null => {
      switch (sortBy) {
        case 'score':
          return entry.avgScore;
        case 'value_for_money':
          return entry.valueForMoney;
        case 'price':
          return entry.drink.price;
        case 'date': {
          const parsed = parseDateValue(entry.latestDate);
          return parsed ? parsed.getTime() : null;
        }
      }
    };

    const sorted = [...filtered].sort((a, b) => {
      const va = getNumericMetric(a);
      const vb = getNumericMetric(b);

      if (va === null && vb === null) return b.avgScore - a.avgScore;
      if (va === null) return 1;
      if (vb === null) return -1;

      const diff = isBottom ? va - vb : vb - va;
      if (diff !== 0) return diff;
      return b.avgScore - a.avgScore;
    });

    if (viewMode === 'top10' || viewMode === 'down10') {
      const withMetric =
        sortBy === 'value_for_money' || sortBy === 'price'
          ? sorted.filter((entry) => getNumericMetric(entry) !== null)
          : sorted;
      return withMetric.slice(0, 10);
    }

    return sorted;
  }, [scopedEntries, category, sortBy, viewMode]);

  return (
    <section className="lb" aria-labelledby="lb-heading">
      <div className="lb-top">
        <div className="lb-heading-group">
          <h1 id="lb-heading" className="lb-title">
            Ranking trunków
          </h1>
          <p className="lb-subtitle">
            Zestawienie według znormalizowanej skali 0–100 (Tryb Prosty i Pro).
          </p>
        </div>

        <button
          type="button"
          className="lb-export-btn"
          onClick={() => exportEntriesToCsv(visibleEntries, scope)}
          disabled={loading || visibleEntries.length === 0}
        >
          <Download size={16} aria-hidden="true" />
          <span>Eksportuj CSV</span>
        </button>
      </div>

      {/* --- Zakres (Globalny / Grupowy) i widok (Pełna / TOP 10 / DOWN 10) --- */}
      <div className="lb-bar">
        <div className="lb-segment" role="group" aria-label="Zakres rankingu">
          <button
            type="button"
            className={`lb-segment__btn${scope === 'global' ? ' is-active' : ''}`}
            aria-pressed={scope === 'global'}
            onClick={() => setScope('global')}
          >
            Globalny
          </button>
          <button
            type="button"
            className={`lb-segment__btn${scope === 'group' ? ' is-active' : ''}`}
            aria-pressed={scope === 'group'}
            onClick={() => setScope('group')}
          >
            <Users size={14} aria-hidden="true" />
            <span>Grupowy</span>
          </button>
        </div>

        <div className="lb-segment" role="group" aria-label="Zakres listy">
          <button
            type="button"
            className={`lb-segment__btn${viewMode === 'all' ? ' is-active' : ''}`}
            aria-pressed={viewMode === 'all'}
            onClick={() => setViewMode('all')}
          >
            Pełna lista
          </button>
          <button
            type="button"
            className={`lb-segment__btn${viewMode === 'top10' ? ' is-active' : ''}`}
            aria-pressed={viewMode === 'top10'}
            onClick={() => setViewMode('top10')}
          >
            <ArrowUp size={14} aria-hidden="true" />
            <span>TOP 10</span>
          </button>
          <button
            type="button"
            className={`lb-segment__btn${viewMode === 'down10' ? ' is-active' : ''}`}
            aria-pressed={viewMode === 'down10'}
            onClick={() => setViewMode('down10')}
          >
            <ArrowDown size={14} aria-hidden="true" />
            <span>DOWN 10</span>
          </button>
        </div>
      </div>

      {scope === 'group' && (
        <div className="lb-group-bar">
          {myGroups.length === 0 ? (
            <p className="lb-group-bar__empty">
              Nie należysz jeszcze do żadnej grupy. Przejdź do zakładki{' '}
              <strong>Grupy</strong>, aby utworzyć grupę lub dołączyć kodem.
            </p>
          ) : (
            <div className="lb-group-bar__picker">
              <label htmlFor={groupSelectId} className="lb-sort__label">
                Wybierz grupę:
              </label>
              <select
                id={groupSelectId}
                className="lb-sort__select"
                value={activeGroup?.id ?? ''}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setSelectedGroupId(e.target.value)
                }
              >
                {myGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name} ({group.memberCount})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* --- Kategorie i sortowanie ------------------------------------------ */}
      <div className="lb-controls">
        <div className="lb-filters" role="group" aria-label="Filtruj po kategorii">
          {CATEGORY_FILTERS.map((filter) => {
            const active = category === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                className={`lb-filter-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setCategory(filter.value)}
              >
                <span>{filter.label}</span>
                <span className="lb-filter-btn__count">
                  {categoryCounts[filter.value]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="lb-sort">
          <label htmlFor={sortSelectId} className="lb-sort__label">
            Sortuj:
          </label>
          <select
            id={sortSelectId}
            className="lb-sort__select"
            value={sortBy}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              setSortBy(e.target.value as SortKey)
            }
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* --- Zawartość rankingu ---------------------------------------------- */}
      {loading ? (
        <div className="lb-state" role="status" aria-live="polite">
          Ładowanie rankingu…
        </div>
      ) : error ? (
        <div className="lb-state lb-state--error" role="alert">
          <p className="lb-state__text">{error}</p>
          <button type="button" className="lb-retry-btn" onClick={handleRetry}>
            Spróbuj ponownie
          </button>
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className="lb-state">
          <Trophy size={28} className="lb-state__icon" aria-hidden="true" />
          <p className="lb-state__text">
            {scope === 'group'
              ? myGroups.length === 0
                ? 'Dołącz do grupy w zakładce Grupy, aby zobaczyć ranking grupowy.'
                : 'Wybrana grupa nie ma jeszcze ocen z sesji degustacyjnych pasujących do tego filtra.'
              : 'Brak ocen pasujących do wybranego filtra.'}
          </p>
        </div>
      ) : (
        <ol className="lb-list">
          {visibleEntries.map((entry, idx) => {
            const rank = idx + 1;
            const isRankedSort =
              sortBy === 'score' || sortBy === 'value_for_money';
            const rankVariant =
              viewMode === 'down10'
                ? 'down'
                : rank === 1
                  ? 'gold'
                  : rank === 2
                    ? 'silver'
                    : rank === 3
                      ? 'bronze'
                      : 'default';
            const dateParts =
              sortBy === 'date' ? formatDateCardParts(entry.latestDate) : null;

            return (
              <li key={entry.drink.id} className="lb-item">
                <button
                  type="button"
                  className="lb-row"
                  onClick={() => onSelectDrink(entry.drink)}
                >
                  {isRankedSort ? (
                    <span
                      className={`lb-rank lb-rank--${rankVariant}`}
                      aria-label={`Pozycja ${rank}`}
                    >
                      #{rank}
                    </span>
                  ) : sortBy === 'date' && dateParts ? (
                    <span
                      className="lb-date-card"
                      aria-label={`Data oceny: ${fmtDate(entry.latestDate)}`}
                    >
                      <span className="lb-date-card__dm">
                        {dateParts.dayMonth}
                      </span>
                      <span className="lb-date-card__year">
                        {dateParts.year}
                      </span>
                    </span>
                  ) : (
                    <span
                      className="lb-rank lb-rank--neutral"
                      aria-label="Cena"
                    >
                      zł
                    </span>
                  )}

                  <div className="lb-info">
                    <div className="lb-info__tags">
                      <span
                        className={`lb-cat lb-cat--${entry.drink.category.toLowerCase()}`}
                      >
                        {getCategoryLabel(entry.drink.category)}
                      </span>
                      {entry.drink.style && (
                        <span className="lb-pill">{entry.drink.style}</span>
                      )}
                      <span
                        className={`lb-tier lb-tier--${entry.tier}`}
                        title={`Skala ${getTierInfo(entry.tier).range}/10`}
                      >
                        {getTierLabel(entry.tier)}
                      </span>
                    </div>

                    <div className="lb-info__title-group">
                      <h2 className="lb-info__name">
                        {formatDrinkTitle(entry.drink)}
                      </h2>
                    </div>

                    <div className="lb-meta">
                      <span>{pluralizeRatings(entry.ratingsCount)}</span>
                      {entry.drink.price !== null && (
                        <span>{fmtNumber(entry.drink.price)} zł</span>
                      )}
                      {entry.valueForMoney !== null && (
                        <span>
                          Jakość/cena: <strong>{fmtNumber(entry.valueForMoney)}</strong>
                        </span>
                      )}
                      <span>Ost. {fmtDate(entry.latestDate)}</span>
                    </div>
                  </div>

                  <div className="lb-score">
                    <span className="lb-score__num">
                      {fmtNumber(entry.avgScore, 1)}
                    </span>
                    <span className="lb-score__sub">
                      / 100 ({fmtNumber(entry.points10, 2)}/10)
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

export default Leaderboard;
