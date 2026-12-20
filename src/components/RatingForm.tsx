import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import FlavorWheelSelector from './FlavorWheelSelector';
import PolishDatePicker from './PolishDatePicker';
import { toIsoDateInput } from '../utils/date';
import {
  SIMPLE_WEIGHTS,
  calculateRating,
  formatRowForExcel,
  getProCategoryConfig,
  getTierLabel,
  resolveProCategory,
  type Drink,
  type ProCategoryKey,
  type ProScoreResult,
  type RatingInput,
  type RatingScore,
  type SimpleField,
  type SimpleScoreResult,
  type Tier,
} from '../utils/scoring';
import '../styles/RatingForm.css';

/* -------------------------------------------------------------------------- */
/* Typy                                                                       */
/* -------------------------------------------------------------------------- */

export type FormMode = 'simple' | 'pro';
export type WouldBuyAgain = 'yes' | 'no' | 'maybe';
type SimpleVariant = 'detailed' | 'overall';
type CopyStatus = 'idle' | 'copied' | 'error';

export interface RatingFormValue {
  /** `null`, gdy wymagane pola nie są jeszcze uzupełnione. */
  rating: RatingInput | null;
  score: RatingScore | null;
  /** Nuty smakowe (w trybie Pro, w trybie prostym zawsze `[]`). */
  notes: string[];
  /** Sposób podania wybrany przy ocenie (`details.serving_style`). */
  servingStyle: string | null;
  /** Szkło wybrane przy ocenie whisky (`details.glassware`). */
  glassware: string | null;
  /** Czy użytkownik kupiłby trunek ponownie (`details.would_buy_again`). */
  wouldBuyAgain: WouldBuyAgain | null;
  /** Data oceny w formacie YYYY-MM-DD (ustawiana w trybie edycji). */
  tastedAt: string | null;
  comment: string;
}

export interface RatingFormInitialData {
  mode: FormMode;
  normalizedScore?: number;
  details?: Record<string, unknown>;
  comment?: string | null;
  tastingDate?: string | null;
  tasting_date?: string | null;
  createdAt?: string;
  created_at?: string;
}

export interface RatingFormProps {
  /** Dane trunku – potrzebne do kategorii Trybu Pro, ceny (jakość/cena) i wiersza Excela. */
  drink: Drink;
  initialMode?: FormMode;
  /** Gdy ustawiono (np. zasady grupy), blokuje tryb oceny i ukrywa przełącznik Tryb Prosty / Pro. */
  forcedMode?: FormMode | null;
  /** Dane istniejącej oceny do trybu edycji. */
  initialData?: RatingFormInitialData;
  onChange?: (value: RatingFormValue) => void;
  /** Wywoływane po kliknięciu „Zapisz ocenę”. */
  onSubmit?: (value: RatingFormValue) => void | Promise<void>;
  submitting?: boolean;
  submitError?: string | null;
  submitLabel?: string;
  className?: string;
}

type SimpleState = Record<SimpleField, string>;

const SERVING_STYLES_BY_CATEGORY: Readonly<Record<ProCategoryKey, readonly string[]>> = {
  whisky: ['Czysta (neat)', 'Z kroplą wody', 'Z lodem', 'W drinku'],
  beer: ['Butelka', 'Puszka', 'Lane (z kranu)'],
  wine: ['Schłodzone', 'Temperatura pokojowa'],
  generic: ['Czyste', 'Z lodem', 'Schłodzone', 'W drinku'],
};

const WHISKY_GLASSWARE_OPTIONS: readonly string[] = [
  'Glencairn',
  'Szklanka (Tumbler)',
  'Kieliszek degustacyjny',
  'Inne',
];

const normalizeServingStyle = (
  raw: unknown,
  category: ProCategoryKey,
): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (category === 'beer' && (trimmed === 'Kran/Lane' || trimmed === 'Lane')) {
    return 'Lane (z kranu)';
  }
  return trimmed;
};

const BUY_AGAIN_OPTIONS: ReadonlyArray<{ value: WouldBuyAgain; label: string }> = [
  { value: 'yes', label: 'Tak' },
  { value: 'maybe', label: 'Może' },
  { value: 'no', label: 'Nie' },
];

/* -------------------------------------------------------------------------- */
/* Helpery                                                                    */
/* -------------------------------------------------------------------------- */

/** Parsuje pole tekstowe ('' → null), akceptuje przecinek, przycina do zakresu. */
const parseScore = (raw: string, min: number, max: number): number | null => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
};

const fmt = (n: number, digits = 2): string =>
  n.toLocaleString('pl-PL', { maximumFractionDigits: digits });

const pct = (n: number): string => `${Math.round(n * 1000) / 10}%`.replace('.', ',');

const FIELD_LABELS: Record<SimpleField, string> = {
  taste: 'Smak',
  power: 'Moc',
  smell: 'Zapach',
  design: 'Design',
};

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* przechodzimy do fallbacku */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'rf-clipboard-proxy';
    area.setAttribute('readonly', '');
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

/* -------------------------------------------------------------------------- */
/* ScoreField – suwak + pole liczbowe (równy układ Grid)                      */
/* -------------------------------------------------------------------------- */

interface ScoreFieldProps {
  label: string;
  hint?: string;
  value: string;
  min: number;
  max: number;
  step: number;
  required?: boolean;
  /** Rezerwuje kolumnę na przycisk ×, by wszystkie wiersze w karcie były równo wyrównane. */
  reserveClearSlot?: boolean;
  badge?: string;
  onChange: (value: string) => void;
}

const ScoreField = ({
  label,
  hint,
  value,
  min,
  max,
  step,
  required = false,
  reserveClearSlot = false,
  badge,
  onChange,
}: ScoreFieldProps) => {
  const id = useId();
  const numeric = parseScore(value, min, max);
  const hasClearColumn = !required || reserveClearSlot;
  const isAlignedToStep =
    numeric === null ||
    Math.abs(Math.round((numeric - min) / step) * step + min - numeric) < 1e-6;

  const handleBlur = () => {
    if (numeric !== null && String(numeric) !== value) onChange(String(numeric));
  };

  return (
    <div className={`rf-field${numeric === null ? ' is-empty' : ''}`}>
      <div className="rf-field__head">
        <label htmlFor={`${id}-number`} className="rf-field__label">
          {label}
          {required && (
            <span className="rf-field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {badge && <span className="rf-field__badge">{badge}</span>}
      </div>
      {hint && <p className="rf-field__hint">{hint}</p>}
      <div
        className={`rf-field__controls${hasClearColumn ? ' has-clear' : ''}`}
      >
        <input
          type="range"
          className="rf-range"
          min={min}
          max={max}
          step={step}
          value={numeric ?? min}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          aria-label={`${label} – suwak`}
        />
        <input
          id={`${id}-number`}
          type="number"
          className="rf-number"
          inputMode="decimal"
          min={min}
          max={max}
          step={isAlignedToStep ? step : 'any'}
          value={value}
          placeholder="–"
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          onBlur={handleBlur}
        />
        {hasClearColumn &&
          (!required ? (
            <button
              type="button"
              className="rf-field__clear"
              onClick={() => onChange('')}
              disabled={value === ''}
              aria-label={`Wyczyść pole: ${label}`}
            >
              ×
            </button>
          ) : (
            <span className="rf-field__clear-spacer" aria-hidden="true" />
          ))}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Lekkie tagi nut smakowych (Piwo, Wino, inne kategorie)                     */
/* -------------------------------------------------------------------------- */

interface QuickFlavorTagsProps {
  tags: readonly string[];
  value: string[];
  onChange: (next: string[]) => void;
}

const QuickFlavorTags = ({ tags, value, onChange }: QuickFlavorTagsProps) => {
  const selectedSet = useMemo(() => new Set(value), [value]);

  const toggle = (tag: string) => {
    if (selectedSet.has(tag)) {
      onChange(value.filter((item) => item !== tag));
    } else {
      onChange([...value, tag]);
    }
  };

  return (
    <div className="rf-notes">
      <p className="rf-card__lead">
        Opcjonalnie zaznacz nuty, które wyczuwasz w zapachu i smaku.
      </p>
      <ul className="rf-notes__list" role="group" aria-label="Nuty smakowe">
        {tags.map((tag) => {
          const isSelected = selectedSet.has(tag);
          return (
            <li key={tag}>
              <button
                type="button"
                className={`rf-note-chip${isSelected ? ' is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => toggle(tag)}
              >
                {tag}
              </button>
            </li>
          );
        })}
      </ul>
      {value.length > 0 && (
        <button
          type="button"
          className="rf-notes__clear"
          onClick={() => onChange([])}
        >
          Wyczyść wybrane nuty ({value.length})
        </button>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Podgląd wyniku                                                             */
/* -------------------------------------------------------------------------- */

const ValueForMoney = ({ value, hasPrice }: { value: number | null; hasPrice: boolean }) => (
  <div className="rf-stat">
    <span className="rf-stat__label">Jakość / cena</span>
    <span className="rf-stat__value">{value !== null ? fmt(value) : '–'}</span>
    {!hasPrice && <span className="rf-stat__note">podaj cenę trunku</span>}
  </div>
);

const TierMeter = ({ tier }: { tier: Tier }) => (
  <div
    className="rf-tier"
    role="img"
    aria-label={`${getTierLabel(tier)} (${tier} z 6)`}
  >
    {[1, 2, 3, 4, 5, 6].map((n) => (
      <span key={n} className={`rf-tier__seg${n <= tier ? ' is-on' : ''}`} />
    ))}
  </div>
);

const SimplePreview = ({ score, hasPrice }: { score: SimpleScoreResult; hasPrice: boolean }) => {
  const skipped =
    score.weightsUsed !== null && Object.keys(score.weightsUsed).length < 4
      ? (Object.keys(score.weightsUsed) as SimpleField[])
      : null;

  return (
    <>
      <div className="rf-preview__main">
        <p className="rf-score">
          <span className="rf-score__num">{fmt(score.points10)}</span>
          <span className="rf-score__max">/ 10</span>
        </p>
        <span className={`rf-badge rf-badge--tier-${score.tier}`}>
          {getTierLabel(score.tier)}
        </span>
      </div>
      <TierMeter tier={score.tier} />
      <div className="rf-preview__stats">
        <div className="rf-stat">
          <span className="rf-stat__label">Skala 0–100</span>
          <span className="rf-stat__value">{fmt(score.normalizedScore, 1)}</span>
        </div>
        <ValueForMoney value={score.valueForMoney} hasPrice={hasPrice} />
      </div>
      {skipped && (
        <p className="rf-preview__more">
          Wagi przeliczone proporcjonalnie:{' '}
          {skipped
            .map((f) => `${FIELD_LABELS[f].toLowerCase()} ${pct(score.weightsUsed?.[f] ?? 0)}`)
            .join(', ')}
          .
        </p>
      )}
    </>
  );
};

const ProPreview = ({ score, hasPrice }: { score: ProScoreResult; hasPrice: boolean }) => (
  <>
    <div className="rf-preview__main">
      <p className="rf-score">
        <span className="rf-score__num">{fmt(score.total)}</span>
        <span className="rf-score__max">/ 100</span>
      </p>
      <span className={`rf-badge rf-badge--${score.interpretation.key}`}>
        {score.interpretation.label}
      </span>
    </div>
    <p className="rf-preview__more">{score.interpretation.description}</p>
    <div className="rf-preview__stats">
      <div className="rf-stat">
        <span className="rf-stat__label">Butelka</span>
        <span className="rf-stat__value">
          {score.bottleDesign !== null ? `${fmt(score.bottleDesign, 1)} / 10` : '–'}
        </span>
      </div>
      <ValueForMoney value={score.valueForMoney} hasPrice={hasPrice} />
    </div>
  </>
);

/* -------------------------------------------------------------------------- */
/* Formularz                                                                  */
/* -------------------------------------------------------------------------- */

const EMPTY_NOTES: string[] = [];
const EMPTY_SIMPLE: SimpleState = { taste: '', power: '', smell: '', design: '' };

const numToStr = (val: unknown): string => {
  if (val === null || val === undefined || val === '') return '';
  const normalized = typeof val === 'string' ? val.trim().replace(',', '.') : val;
  if (normalized === '') return '';
  const n = Number(normalized);
  return Number.isFinite(n) ? String(n) : '';
};

const readSimpleDetail = (
  details: Record<string, unknown> | undefined,
  field: SimpleField,
): string => {
  if (!details) return '';
  const direct = numToStr(details[field]);
  if (direct !== '') return direct;

  for (const containerKey of ['values', 'scores', 'simple'] as const) {
    const nested = details[containerKey];
    if (nested && typeof nested === 'object') {
      const nestedVal = numToStr((nested as Record<string, unknown>)[field]);
      if (nestedVal !== '') return nestedVal;
    }
  }
  return '';
};

const readInitialSimpleState = (
  details: Record<string, unknown> | undefined,
): SimpleState => ({
  taste: readSimpleDetail(details, 'taste'),
  power: readSimpleDetail(details, 'power'),
  smell: readSimpleDetail(details, 'smell'),
  design: readSimpleDetail(details, 'design'),
});

const hasAnySimpleField = (state: SimpleState): boolean =>
  state.taste !== '' ||
  state.power !== '' ||
  state.smell !== '' ||
  state.design !== '';

const resolveInitialTastingDate = (initialData?: RatingFormInitialData): string => {
  if (!initialData) return '';
  const detailsTastingDate =
    typeof initialData.details?.tasting_date === 'string'
      ? initialData.details.tasting_date
      : null;

  return toIsoDateInput(
    initialData.tastingDate ||
      initialData.tasting_date ||
      detailsTastingDate ||
      initialData.createdAt ||
      initialData.created_at,
  );
};

const RatingForm = ({
  drink,
  initialMode = 'simple',
  forcedMode = null,
  initialData,
  onChange,
  onSubmit,
  submitting = false,
  submitError = null,
  submitLabel = 'Zapisz ocenę',
  className,
}: RatingFormProps) => {
  const commentId = useId();
  const dateId = useId();
  const isEditing = initialData !== undefined;

  const proCategory = resolveProCategory(drink.category, drink.type);
  const proConfig = getProCategoryConfig(proCategory);
  const servingOptions = SERVING_STYLES_BY_CATEGORY[proCategory];

  const [mode, setMode] = useState<FormMode>(
    () => forcedMode ?? initialData?.mode ?? initialMode,
  );
  const activeMode: FormMode = forcedMode ?? mode;
  const [variant, setVariant] = useState<SimpleVariant>(() => {
    const details = initialData?.details;
    if (initialData?.mode !== 'simple' || !details) return 'detailed';
    if (details.variant === 'overall') return 'overall';
    const parsedSimple = readInitialSimpleState(details);
    if (!hasAnySimpleField(parsedSimple) && numToStr(details.overall) !== '') {
      return 'overall';
    }
    return 'detailed';
  });
  const [simple, setSimple] = useState<SimpleState>(() => {
    const details = initialData?.details;
    if (initialData?.mode !== 'simple' || !details || details.variant === 'overall') {
      return EMPTY_SIMPLE;
    }
    return readInitialSimpleState(details);
  });
  const [overall, setOverall] = useState<string>(() => {
    const details = initialData?.details;
    if (initialData?.mode !== 'simple') return '';
    const isOverall =
      details?.variant === 'overall' ||
      (!hasAnySimpleField(readInitialSimpleState(details)) &&
        numToStr(details?.overall) !== '');
    if (isOverall) {
      return (
        numToStr(details?.overall) ||
        numToStr(details?.points_10) ||
        numToStr(details?.points10) ||
        (initialData.normalizedScore !== undefined
          ? String(Math.round(initialData.normalizedScore) / 10)
          : '')
      );
    }
    return '';
  });
  const [proScores, setProScores] = useState<Record<string, string>>(() => {
    const details = initialData?.details;
    if (initialData?.mode !== 'pro' || !details) return {};
    const initial: Record<string, string> = {};
    for (const criterion of proConfig.criteria) {
      const val = numToStr(details[criterion.key]);
      if (val !== '') initial[criterion.key] = val;
    }
    return initial;
  });
  const [bottleDesign, setBottleDesign] = useState<string>(() =>
    numToStr(initialData?.details?.bottle_design),
  );
  const [notes, setNotes] = useState<string[]>(() => {
    const rawNotes = initialData?.details?.notes;
    return Array.isArray(rawNotes)
      ? rawNotes.filter((n): n is string => typeof n === 'string')
      : [];
  });
  const [servingStyle, setServingStyle] = useState<string | null>(() =>
    normalizeServingStyle(initialData?.details?.serving_style, proCategory),
  );
  const [glassware, setGlassware] = useState<string | null>(() => {
    const raw = initialData?.details?.glassware;
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
  });
  const [wouldBuyAgain, setWouldBuyAgain] = useState<WouldBuyAgain | null>(() => {
    const raw = initialData?.details?.would_buy_again;
    return raw === 'yes' || raw === 'no' || raw === 'maybe' ? raw : null;
  });
  const [tastedAt, setTastedAt] = useState<string>(() =>
    resolveInitialTastingDate(initialData),
  );
  const [comment, setComment] = useState<string>(() => initialData?.comment ?? '');
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const copyTimer = useRef<number | undefined>(undefined);

  const updateSimple = (field: SimpleField) => (v: string) =>
    setSimple((prev) => ({ ...prev, [field]: v }));

  const updateProScore = (criterionKey: string) => (v: string) =>
    setProScores((prev) => ({ ...prev, [criterionKey]: v }));

  /* --- Wejście do przeliczeń -------------------------------------------- */
  const rating = useMemo<RatingInput | null>(() => {
    if (activeMode === 'simple') {
      if (variant === 'overall') {
        const value = parseScore(overall, 0, 10);
        return value === null ? null : { mode: 'overall', overall: value };
      }
      const taste = parseScore(simple.taste, 0, 10);
      if (taste === null) return null;
      return {
        mode: 'simple',
        values: {
          taste,
          power: parseScore(simple.power, 0, 10),
          smell: parseScore(simple.smell, 0, 10),
          design: parseScore(simple.design, 0, 10),
        },
      };
    }

    const parsedCriteria: Record<string, number> = {};
    for (const criterion of proConfig.criteria) {
      const parsed = parseScore(proScores[criterion.key] ?? '', 0, criterion.max);
      if (parsed === null) return null;
      parsedCriteria[criterion.key] = parsed;
    }

    return {
      mode: 'pro',
      values: {
        category: proConfig.key,
        scores: parsedCriteria,
        bottleDesign: parseScore(bottleDesign, 0, 10),
      },
    };
  }, [activeMode, variant, simple, overall, proConfig, proScores, bottleDesign]);

  const score = useMemo<RatingScore | null>(
    () => (rating ? calculateRating(rating, drink.price) : null),
    [rating, drink.price],
  );

  const hasPrice = typeof drink.price === 'number' && drink.price > 0;
  const activeNotes = activeMode === 'pro' ? notes : EMPTY_NOTES;

  /* --- Powiadamianie rodzica (przez ref, by nie wpadać w pętlę) ----------- */
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onChangeRef.current?.({
      rating,
      score,
      notes: activeNotes,
      servingStyle,
      glassware: proCategory === 'whisky' ? glassware : null,
      wouldBuyAgain,
      tastedAt: tastedAt || null,
      comment,
    });
  }, [
    rating,
    score,
    activeNotes,
    servingStyle,
    glassware,
    proCategory,
    wouldBuyAgain,
    tastedAt,
    comment,
  ]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  /* --- Kopiowanie do Excela ----------------------------------------------- */
  const handleCopy = useCallback(async () => {
    if (!rating) return;
    const drinkForExcel = {
      ...drink,
      serving: servingStyle ?? drink.serving,
      ...(tastedAt ? { date: tastedAt } : {}),
    };
    const ok = await copyToClipboard(formatRowForExcel(rating, drinkForExcel));
    setCopyStatus(ok ? 'copied' : 'error');
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyStatus('idle'), 2500);
  }, [rating, drink, servingStyle, tastedAt]);

  /* --- Zapis oceny -------------------------------------------------------- */
  const handleSubmit = useCallback(() => {
    if (!onSubmit || !rating || !score || submitting) return;
    void onSubmit({
      rating,
      score,
      notes: activeNotes,
      servingStyle,
      glassware: proCategory === 'whisky' ? glassware : null,
      wouldBuyAgain,
      tastedAt: tastedAt || null,
      comment,
    });
  }, [
    onSubmit,
    rating,
    score,
    submitting,
    activeNotes,
    servingStyle,
    glassware,
    proCategory,
    wouldBuyAgain,
    tastedAt,
    comment,
  ]);

  /* --- Render ------------------------------------------------------------- */
  const missingHint =
    activeMode === 'pro'
      ? `Uzupełnij wszystkie kryteria (${proConfig.criteria.map((c) => c.label.toLowerCase()).join(', ')}), aby zobaczyć wynik.`
      : variant === 'overall'
        ? 'Podaj ocenę ogólną, aby zobaczyć wynik.'
        : 'Podaj ocenę smaku, aby zobaczyć wynik.';

  return (
    <div className={className ? `rf ${className}` : 'rf'}>
      {!forcedMode && (
        <div className="rf-modes" role="group" aria-label="Tryb oceny">
          <button
            type="button"
            className={`rf-modes__btn${activeMode === 'simple' ? ' is-active' : ''}`}
            aria-pressed={activeMode === 'simple'}
            onClick={() => setMode('simple')}
          >
            Tryb Prosty
          </button>
          <button
            type="button"
            className={`rf-modes__btn${activeMode === 'pro' ? ' is-active' : ''}`}
            aria-pressed={activeMode === 'pro'}
            onClick={() => setMode('pro')}
          >
            Tryb Pro ({proConfig.label})
          </button>
        </div>
      )}

      <div className="rf-layout">
        {/* ---------------- Podgląd na żywo ---------------- */}
        <aside className="rf-preview" aria-live="polite" aria-label="Podgląd wyniku">
          {score === null ? (
            <p className="rf-preview__placeholder">{missingHint}</p>
          ) : score.mode === 'pro' ? (
            <ProPreview score={score} hasPrice={hasPrice} />
          ) : (
            <SimplePreview score={score} hasPrice={hasPrice} />
          )}
        </aside>

        {/* ---------------- Pola oceny ---------------- */}
        <div className="rf-body">
          {activeMode === 'simple' ? (
            <section className="rf-card">
              <div className="rf-card__head">
                <h3 className="rf-card__title">Ocena 0–10</h3>
                <div className="rf-variants" role="group" aria-label="Sposób oceniania">
                  <button
                    type="button"
                    className={`rf-variants__btn${variant === 'detailed' ? ' is-active' : ''}`}
                    aria-pressed={variant === 'detailed'}
                    onClick={() => setVariant('detailed')}
                  >
                    Szczegółowa
                  </button>
                  <button
                    type="button"
                    className={`rf-variants__btn${variant === 'overall' ? ' is-active' : ''}`}
                    aria-pressed={variant === 'overall'}
                    onClick={() => setVariant('overall')}
                  >
                    Tylko ogólna
                  </button>
                </div>
              </div>

              {variant === 'overall' ? (
                <ScoreField
                  label="Ocena ogólna"
                  value={overall}
                  min={0}
                  max={10}
                  step={0.1}
                  required
                  onChange={setOverall}
                />
              ) : (
                <>
                  <p className="rf-card__lead">
                    Tylko smak jest wymagany. Pominięte pola nie obniżają wyniku – pozostałe wagi
                    przeliczą się proporcjonalnie.
                  </p>
                  <div className="rf-fields-list">
                    {(['taste', 'power', 'smell', 'design'] as const).map((field) => (
                      <ScoreField
                        key={field}
                        label={FIELD_LABELS[field]}
                        badge={`waga ${pct(SIMPLE_WEIGHTS[field])}`}
                        value={simple[field]}
                        min={0}
                        max={10}
                        step={0.1}
                        required={field === 'taste'}
                        reserveClearSlot
                        onChange={updateSimple(field)}
                      />
                    ))}
                  </div>
                </>
              )}
            </section>
          ) : (
            <>
              <section className="rf-card">
                <h3 className="rf-card__title">{proConfig.title}</h3>
                <p className="rf-card__lead">{proConfig.lead}</p>
                <div className="rf-fields-list">
                  {proConfig.criteria.map((criterion) => (
                    <ScoreField
                      key={criterion.key}
                      label={criterion.label}
                      hint={criterion.hint}
                      badge={`0–${criterion.max} pkt`}
                      value={proScores[criterion.key] ?? ''}
                      min={0}
                      max={criterion.max}
                      step={criterion.step}
                      required
                      onChange={updateProScore(criterion.key)}
                    />
                  ))}
                </div>
              </section>

              <section className="rf-card">
                <h3 className="rf-card__title">Dodatkowe</h3>
                <ScoreField
                  label={proConfig.bottleDesignLabel}
                  hint="Oceniany osobno – nie wchodzi do sumy."
                  value={bottleDesign}
                  min={0}
                  max={10}
                  step={0.5}
                  onChange={setBottleDesign}
                />
              </section>

              <section className="rf-card">
                <h3 className="rf-card__title">Nuty smakowe</h3>
                {proConfig.hasFlavorWheel ? (
                  <FlavorWheelSelector value={notes} onChange={setNotes} />
                ) : (
                  <QuickFlavorTags
                    tags={proConfig.flavorTags}
                    value={notes}
                    onChange={setNotes}
                  />
                )}
              </section>
            </>
          )}

          {/* --- Sposób podania, Czy kupisz ponownie? i Data (w trybie edycji) --- */}
          <section className="rf-card">
            <h3 className="rf-card__title">Szczegóły degustacji</h3>

            {isEditing && (
              <div className="rf-choice-group">
                <label htmlFor={dateId} className="rf-choice-group__label">
                  Data oceny
                </label>
                <PolishDatePicker
                  id={dateId}
                  value={tastedAt}
                  onChange={setTastedAt}
                  disabled={submitting}
                />
              </div>
            )}

            {proCategory === 'whisky' && (
              <div className="rf-choice-group">
                <span className="rf-choice-group__label">Szkło</span>
                <div className="rf-pills" role="group" aria-label="Szkło">
                  {WHISKY_GLASSWARE_OPTIONS.map((option) => {
                    const active = glassware === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        className={`rf-pill-btn${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => setGlassware(active ? null : option)}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rf-choice-group">
              <span className="rf-choice-group__label">
                {proCategory === 'beer' ? 'Podanie' : 'Sposób podania'}
              </span>
              <div
                className="rf-pills"
                role="group"
                aria-label={proCategory === 'beer' ? 'Podanie' : 'Sposób podania'}
              >
                {servingOptions.map((option) => {
                  const active = servingStyle === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      className={`rf-pill-btn${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setServingStyle(active ? null : option)}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rf-choice-group">
              <span className="rf-choice-group__label">Czy kupisz ponownie?</span>
              <div className="rf-pills" role="group" aria-label="Czy kupisz ponownie?">
                {BUY_AGAIN_OPTIONS.map((option) => {
                  const active = wouldBuyAgain === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`rf-pill-btn rf-pill-btn--buy-${option.value}${
                        active ? ' is-active' : ''
                      }`}
                      aria-pressed={active}
                      onClick={() =>
                        setWouldBuyAgain(active ? null : option.value)
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="rf-card">
            <label htmlFor={commentId} className="rf-card__title rf-card__title--label">
              Komentarz
            </label>
            <textarea
              id={commentId}
              className="rf-textarea"
              rows={4}
              maxLength={1000}
              placeholder="Pierwsze wrażenia, z czym podawane, czy kupisz ponownie…"
              value={comment}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setComment(e.target.value)}
            />
            <p className="rf-counter">{comment.length} / 1000</p>
          </section>

          <div className="rf-actions">
            {submitError && (
              <p className="rf-actions__error" role="alert">
                {submitError}
              </p>
            )}
            <div className="rf-actions__buttons">
              {onSubmit && (
                <button
                  type="button"
                  className="rf-btn rf-btn--primary"
                  onClick={handleSubmit}
                  disabled={rating === null || submitting}
                >
                  {submitting ? 'Zapisywanie…' : submitLabel}
                </button>
              )}
              <button
                type="button"
                className={`rf-btn ${onSubmit ? 'rf-btn--secondary' : 'rf-btn--primary'}`}
                onClick={handleCopy}
                disabled={rating === null || submitting}
              >
                Kopiuj wiersz do Excela
              </button>
            </div>
            {copyStatus !== 'idle' && (
              <p
                className={`rf-actions__status${copyStatus === 'error' ? ' is-error' : ''}`}
                role="status"
              >
                {copyStatus === 'copied' && 'Skopiowano – wklej w Excelu (Ctrl+V).'}
                {copyStatus === 'error' &&
                  'Nie udało się skopiować. Sprawdź uprawnienia schowka.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default RatingForm;
