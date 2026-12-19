import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import FlavorWheelSelector from './FlavorWheelSelector';
import {
  SIMPLE_WEIGHTS,
  calculateRating,
  formatRowForExcel,
  type Drink,
  type ProScoreResult,
  type RatingInput,
  type RatingScore,
  type SimpleField,
  type SimpleScoreResult,
} from '../utils/scoring';
import './RatingForm.css';

/* -------------------------------------------------------------------------- */
/* Typy                                                                       */
/* -------------------------------------------------------------------------- */

export type FormMode = 'simple' | 'pro';
type SimpleVariant = 'detailed' | 'overall';
type CopyStatus = 'idle' | 'copied' | 'error';

export interface RatingFormValue {
  /** `null`, gdy wymagane pola nie są jeszcze uzupełnione. */
  rating: RatingInput | null;
  score: RatingScore | null;
  /** Nuty smakowe (tylko w trybie Pro, w trybie prostym zawsze `[]`). */
  notes: string[];
  comment: string;
}

export interface RatingFormProps {
  /** Dane trunku – potrzebne do ceny (jakość/cena) i do wiersza Excela. */
  drink: Drink;
  initialMode?: FormMode;
  onChange?: (value: RatingFormValue) => void;
  /** Wywoływane po kliknięciu „Zapisz ocenę”. */
  onSubmit?: (value: RatingFormValue) => void | Promise<void>;
  submitting?: boolean;
  submitError?: string | null;
  submitLabel?: string;
  className?: string;
}

type SimpleState = Record<SimpleField, string>;

interface ProState {
  nose: string;
  taste: string;
  finish: string;
  balance: string;
  bottleDesign: string;
  whiskybaseScore: string;
}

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
/* ScoreField – suwak + pole liczbowe                                         */
/* -------------------------------------------------------------------------- */

interface ScoreFieldProps {
  label: string;
  hint?: string;
  value: string;
  min: number;
  max: number;
  step: number;
  required?: boolean;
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
  badge,
  onChange,
}: ScoreFieldProps) => {
  const id = useId();
  const numeric = parseScore(value, min, max);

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
      <div className="rf-field__controls">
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
          step={step}
          value={value}
          placeholder="–"
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          onBlur={handleBlur}
        />
        {!required && (
          <button
            type="button"
            className="rf-field__clear"
            onClick={() => onChange('')}
            disabled={value === ''}
            aria-label={`Wyczyść pole: ${label}`}
          >
            ×
          </button>
        )}
      </div>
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

const TierMeter = ({ tier }: { tier: number }) => (
  <div className="rf-tier" role="img" aria-label={`Tier ${tier} z 6`}>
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
        <span className="rf-badge rf-badge--tier">Tier {score.tier}</span>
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
      <div className="rf-stat">
        <span className="rf-stat__label">Whiskybase</span>
        <span className="rf-stat__value">
          {score.whiskybaseScore !== null ? fmt(score.whiskybaseScore, 1) : '–'}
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
const EMPTY_PRO: ProState = {
  nose: '',
  taste: '',
  finish: '',
  balance: '',
  bottleDesign: '',
  whiskybaseScore: '',
};

const RatingForm = ({
  drink,
  initialMode = 'simple',
  onChange,
  onSubmit,
  submitting = false,
  submitError = null,
  submitLabel = 'Zapisz ocenę',
  className,
}: RatingFormProps) => {
  const commentId = useId();

  const [mode, setMode] = useState<FormMode>(initialMode);
  const [variant, setVariant] = useState<SimpleVariant>('detailed');
  const [simple, setSimple] = useState<SimpleState>(EMPTY_SIMPLE);
  const [overall, setOverall] = useState('');
  const [pro, setPro] = useState<ProState>(EMPTY_PRO);
  const [notes, setNotes] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const copyTimer = useRef<number | undefined>(undefined);

  const updateSimple = (field: SimpleField) => (v: string) =>
    setSimple((prev) => ({ ...prev, [field]: v }));
  const updatePro = (field: keyof ProState) => (v: string) =>
    setPro((prev) => ({ ...prev, [field]: v }));

  /* --- Wejście do przeliczeń -------------------------------------------- */
  const rating = useMemo<RatingInput | null>(() => {
    if (mode === 'simple') {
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

    const nose = parseScore(pro.nose, 0, 25);
    const taste = parseScore(pro.taste, 0, 25);
    const finish = parseScore(pro.finish, 0, 25);
    const balance = parseScore(pro.balance, 0, 25);
    if (nose === null || taste === null || finish === null || balance === null) return null;
    return {
      mode: 'pro',
      values: {
        nose,
        taste,
        finish,
        balance,
        bottleDesign: parseScore(pro.bottleDesign, 0, 10),
        whiskybaseScore: parseScore(pro.whiskybaseScore, 0, 100),
      },
    };
  }, [mode, variant, simple, overall, pro]);

  const score = useMemo<RatingScore | null>(
    () => (rating ? calculateRating(rating, drink.price) : null),
    [rating, drink.price],
  );

  const hasPrice = typeof drink.price === 'number' && drink.price > 0;
  const activeNotes = mode === 'pro' ? notes : EMPTY_NOTES;

  /* --- Powiadamianie rodzica (przez ref, by nie wpadać w pętlę) ----------- */
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onChangeRef.current?.({ rating, score, notes: activeNotes, comment });
  }, [rating, score, activeNotes, comment]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  /* --- Kopiowanie do Excela ----------------------------------------------- */
  const handleCopy = useCallback(async () => {
    if (!rating) return;
    const ok = await copyToClipboard(formatRowForExcel(rating, drink));
    setCopyStatus(ok ? 'copied' : 'error');
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyStatus('idle'), 2500);
  }, [rating, drink]);

  /* --- Zapis oceny -------------------------------------------------------- */
  const handleSubmit = useCallback(() => {
    if (!onSubmit || !rating || !score || submitting) return;
    void onSubmit({ rating, score, notes: activeNotes, comment });
  }, [onSubmit, rating, score, submitting, activeNotes, comment]);

  /* --- Render ------------------------------------------------------------- */
  const missingHint =
    mode === 'pro'
      ? 'Uzupełnij nos, smak, finisz i balans, aby zobaczyć wynik.'
      : variant === 'overall'
        ? 'Podaj ocenę ogólną, aby zobaczyć wynik.'
        : 'Podaj ocenę smaku, aby zobaczyć wynik.';

  return (
    <div className={className ? `rf ${className}` : 'rf'}>
      <div className="rf-modes" role="group" aria-label="Tryb oceny">
        <button
          type="button"
          className={`rf-modes__btn${mode === 'simple' ? ' is-active' : ''}`}
          aria-pressed={mode === 'simple'}
          onClick={() => setMode('simple')}
        >
          Tryb Prosty
        </button>
        <button
          type="button"
          className={`rf-modes__btn${mode === 'pro' ? ' is-active' : ''}`}
          aria-pressed={mode === 'pro'}
          onClick={() => setMode('pro')}
        >
          Tryb Pro (Whisky)
        </button>
      </div>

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
          {mode === 'simple' ? (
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
                      onChange={updateSimple(field)}
                    />
                  ))}
                </>
              )}
            </section>
          ) : (
            <>
              <section className="rf-card">
                <h3 className="rf-card__title">Ocena whisky 0–100</h3>
                <p className="rf-card__lead">Każda kategoria: 0–25 punktów.</p>
                <ScoreField label="Nos" value={pro.nose} min={0} max={25} step={0.5} required onChange={updatePro('nose')} />
                <ScoreField label="Smak" value={pro.taste} min={0} max={25} step={0.5} required onChange={updatePro('taste')} />
                <ScoreField label="Finisz" value={pro.finish} min={0} max={25} step={0.5} required onChange={updatePro('finish')} />
                <ScoreField label="Balans" value={pro.balance} min={0} max={25} step={0.5} required onChange={updatePro('balance')} />
              </section>

              <section className="rf-card">
                <h3 className="rf-card__title">Dodatkowe</h3>
                <ScoreField
                  label="Design butelki"
                  hint="Oceniany osobno – nie wchodzi do sumy."
                  value={pro.bottleDesign}
                  min={0}
                  max={10}
                  step={0.5}
                  onChange={updatePro('bottleDesign')}
                />
                <ScoreField
                  label="Ocena Whiskybase"
                  value={pro.whiskybaseScore}
                  min={0}
                  max={100}
                  step={0.1}
                  onChange={updatePro('whiskybaseScore')}
                />
              </section>

              <section className="rf-card">
                <h3 className="rf-card__title">Nuty smakowe</h3>
                <FlavorWheelSelector value={notes} onChange={setNotes} />
              </section>
            </>
          )}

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
