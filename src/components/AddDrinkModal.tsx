import { useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { GitMerge, X } from 'lucide-react';
import {
  DRINK_CATEGORIES,
  createDrink,
  updateDrink,
  type DrinkCategory,
  type DrinkRecord,
} from '../lib/drinks';
import {
  getCountriesForCategory,
  getStylesForCategory,
} from '../utils/drinkCatalog';
import {
  WHISKY_REGIONS,
  WHISKY_TYPES,
  formatWhiskyStyle,
  isScotlandCountry,
  parseWhiskyClassification,
} from '../utils/whisky';
import SearchableSelect, { type SearchableOption } from './SearchableSelect';
import '../styles/AddDrinkModal.css';

export interface AddDrinkModalProps {
  user: User;
  /** Jeśli podano – modal działa w trybie edycji tego trunku. */
  editingDrink?: DrinkRecord | null;
  /** Domyślna kategoria przy dodawaniu nowego trunku (np. z zasad grupy). */
  defaultCategory?: DrinkCategory;
  /** Czy dostępna jest opcja ręcznego scalenia z innym trunkiem. */
  canMerge?: boolean;
  onRequestMerge?: (drink: DrinkRecord) => void;
  onClose: () => void;
  onCreated?: (drink: DrinkRecord) => void;
  onUpdated?: (drink: DrinkRecord) => void;
}

const BRAND_META_BY_CATEGORY: Readonly<
  Record<DrinkCategory, { label: string; placeholder: string }>
> = {
  beer: { label: 'Browar', placeholder: 'np. Browar Amber' },
  whisky: { label: 'Destylarnia / Marka', placeholder: 'np. Dalmore' },
  wine: { label: 'Winnica / Producent', placeholder: 'np. Antinori' },
  other: { label: 'Marka / Producent', placeholder: 'np. Havana Club' },
};

const parseOptionalNumber = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return 'invalid';
  return parsed;
};

const parseOptionalAge = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) return 'invalid';
  return parsed;
};

const toDrinkCategory = (raw: string | undefined): DrinkCategory => {
  const lower = (raw ?? '').toLowerCase();
  if (
    lower === 'beer' ||
    lower === 'whisky' ||
    lower === 'wine' ||
    lower === 'other'
  ) {
    return lower;
  }
  return 'beer';
};

const AddDrinkModal = ({
  user,
  editingDrink = null,
  defaultCategory,
  canMerge = false,
  onRequestMerge,
  onClose,
  onCreated,
  onUpdated,
}: AddDrinkModalProps) => {
  const titleId = useId();
  const baseId = useId();
  const isEditing = editingDrink !== null;

  const initialWhisky = useMemo(
    () =>
      editingDrink && editingDrink.category.toLowerCase() === 'whisky'
        ? parseWhiskyClassification(editingDrink)
        : null,
    [editingDrink],
  );

  const [category, setCategory] = useState<DrinkCategory>(() =>
    editingDrink
      ? toDrinkCategory(editingDrink.category)
      : (defaultCategory ?? 'beer'),
  );
  const [style, setStyle] = useState(() =>
    editingDrink && editingDrink.category.toLowerCase() !== 'whisky'
      ? (editingDrink.style ?? '')
      : '',
  );
  const [whiskyType, setWhiskyType] = useState(() => initialWhisky?.type ?? '');
  const [whiskyRegion, setWhiskyRegion] = useState(() =>
    isScotlandCountry(editingDrink?.country)
      ? (initialWhisky?.region ?? '')
      : '',
  );
  const [age, setAge] = useState(() =>
    editingDrink?.age !== null && editingDrink?.age !== undefined
      ? String(editingDrink.age)
      : '',
  );
  const [country, setCountry] = useState(() => editingDrink?.country ?? '');
  const [brand, setBrand] = useState(() => editingDrink?.brand ?? '');
  const [name, setName] = useState(() => editingDrink?.name ?? '');
  const [price, setPrice] = useState(() =>
    editingDrink?.price !== null && editingDrink?.price !== undefined
      ? String(editingDrink.price)
      : '',
  );
  const [abv, setAbv] = useState(() =>
    editingDrink?.abv !== null && editingDrink?.abv !== undefined
      ? String(editingDrink.abv)
      : '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const brandMeta = BRAND_META_BY_CATEGORY[category];
  const isNas = age.trim() === '';
  const isScotland = isScotlandCountry(country);

  const handleCountryChange = (nextCountry: string) => {
    setCountry(nextCountry);
    if (!isScotlandCountry(nextCountry)) {
      setWhiskyRegion('');
    }
  };

  const whiskyTypeOptions = useMemo(() => {
    const list: string[] = [...WHISKY_TYPES];
    if (whiskyType && !list.includes(whiskyType)) {
      list.unshift(whiskyType);
    }
    return list;
  }, [whiskyType]);

  const whiskyRegionOptions = useMemo(() => {
    const list: string[] = [...WHISKY_REGIONS];
    if (whiskyRegion && !list.includes(whiskyRegion)) {
      list.unshift(whiskyRegion);
    }
    return list;
  }, [whiskyRegion]);

  const styleOptions = useMemo<SearchableOption[]>(() => {
    const base = getStylesForCategory(category);
    const list: SearchableOption[] = base.map((label) => ({
      value: label,
      label,
    }));
    const current = style.trim();
    if (
      current &&
      !list.some((item) => item.value.toLowerCase() === current.toLowerCase())
    ) {
      list.unshift({ value: current, label: current });
    }
    return list;
  }, [category, style]);

  const countryOptions = useMemo<SearchableOption[]>(() => {
    const { popular, rest } = getCountriesForCategory(category);
    const popularGroupLabel =
      category === 'whisky'
        ? 'Najczęstsze dla whisky'
        : category === 'beer'
          ? 'Najczęstsze dla piwa'
          : category === 'wine'
            ? 'Najczęstsze dla wina'
            : 'Najczęstsze';

    const items: SearchableOption[] = [
      ...popular.map((c) => ({
        value: c.name,
        label: c.name,
        icon: c.flag,
        keywords: c.aliases,
        group: popularGroupLabel,
      })),
      ...rest.map((c) => ({
        value: c.name,
        label: c.name,
        icon: c.flag,
        keywords: c.aliases,
        group: 'Pozostałe kraje',
      })),
    ];

    const current = country.trim();
    if (
      current &&
      !items.some((item) => item.value.toLowerCase() === current.toLowerCase())
    ) {
      items.unshift({ value: current, label: current, group: 'Wybrany' });
    }
    return items;
  }, [category, country]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !saving) {
      onClose();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Podaj nazwę trunku.');
      return;
    }

    const parsedPrice = parseOptionalNumber(price);
    if (parsedPrice === 'invalid' || (parsedPrice !== null && parsedPrice < 0)) {
      setError('Cena musi być poprawną liczbą większą lub równą 0.');
      return;
    }

    const parsedAbv = parseOptionalNumber(abv);
    if (
      parsedAbv === 'invalid' ||
      (parsedAbv !== null && (parsedAbv < 0 || parsedAbv > 100))
    ) {
      setError('Zawartość alkoholu (ABV%) musi mieścić się w przedziale 0–100.');
      return;
    }

    const parsedAge = category === 'whisky' ? parseOptionalAge(age) : null;
    if (parsedAge === 'invalid') {
      setError('Wiek whisky musi być liczbą całkowitą w przedziale 1–100.');
      return;
    }

    setSaving(true);
    try {
      const resolvedStyle =
        category === 'whisky'
          ? formatWhiskyStyle(whiskyType, isScotland ? whiskyRegion : '')
          : style;

      const payload = {
        category,
        style: resolvedStyle,
        serving: editingDrink?.serving ?? null,
        country,
        brand,
        name,
        price: parsedPrice,
        abv: parsedAbv,
        age: parsedAge,
      };

      if (isEditing && editingDrink) {
        const updated = await updateDrink(editingDrink.id, payload, user);
        onUpdated?.(updated);
      } else {
        const created = await createDrink(payload, user);
        onCreated?.(created);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEditing
            ? 'Nie udało się zaktualizować trunku. Spróbuj ponownie.'
            : 'Nie udało się dodać trunku. Spróbuj ponownie.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="adm-backdrop" onClick={handleBackdropClick}>
      <div
        className="adm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="adm-header">
          <div>
            <h2 id={titleId} className="adm-title">
              {isEditing ? 'Edytuj trunek' : 'Dodaj nowy trunek'}
            </h2>
            <p className="adm-subtitle">
              {isEditing
                ? 'Zaktualizuj dane wybranego trunku w katalogu.'
                : 'Uzupełnij dane trunku, aby pojawił się w katalogu do oceniania.'}
            </p>
          </div>
          <button
            type="button"
            className="adm-close"
            onClick={onClose}
            disabled={saving}
            aria-label="Zamknij okno"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <form className="adm-form" onSubmit={handleSubmit} noValidate>
          <div className="adm-grid">
            <div className="adm-field">
              <label htmlFor={`${baseId}-category`} className="adm-label">
                Kategoria
                <span className="adm-req" aria-hidden="true">
                  *
                </span>
              </label>
              <select
                id={`${baseId}-category`}
                className="adm-input"
                value={category}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setCategory(e.target.value as DrinkCategory)
                }
                disabled={saving}
              >
                {DRINK_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="adm-field">
              <label htmlFor={`${baseId}-brand`} className="adm-label">
                {brandMeta.label}
              </label>
              <input
                id={`${baseId}-brand`}
                type="text"
                className="adm-input"
                placeholder={brandMeta.placeholder}
                value={brand}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setBrand(e.target.value)
                }
                disabled={saving}
              />
            </div>

            <div className="adm-field adm-field--full">
              <label htmlFor={`${baseId}-name`} className="adm-label">
                Nazwa
                <span className="adm-req" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={`${baseId}-name`}
                type="text"
                className="adm-input"
                placeholder={
                  category === 'whisky'
                    ? 'np. 18 Sherry Cask Matured'
                    : category === 'beer'
                      ? 'np. Atak Chmielu'
                      : 'np. Chianti Classico Riserva'
                }
                value={name}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setName(e.target.value)
                }
                required
                disabled={saving}
                autoFocus
              />
              <p className="adm-hint">
                Sama nazwa edycji/produktu — bez powtarzania marki (np. 18 Sherry
                Cask Matured).
              </p>
            </div>

            {category === 'whisky' ? (
              <div className="adm-field">
                <label htmlFor={`${baseId}-wtype`} className="adm-label">
                  Typ whisky
                </label>
                <select
                  id={`${baseId}-wtype`}
                  className="adm-input"
                  value={whiskyType}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                    setWhiskyType(e.target.value)
                  }
                  disabled={saving}
                >
                  <option value="">— wybierz typ —</option>
                  {whiskyTypeOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="adm-field">
                <label htmlFor={`${baseId}-style`} className="adm-label">
                  Styl
                </label>
                <SearchableSelect
                  id={`${baseId}-style`}
                  value={style}
                  onChange={setStyle}
                  options={styleOptions}
                  placeholder={
                    category === 'beer'
                      ? 'Wybierz lub wpisz styl (np. IPA, Pils)…'
                      : category === 'wine'
                        ? 'Wybierz lub wpisz styl (np. Czerwone wytrawne)…'
                        : 'Wybierz lub wpisz styl…'
                  }
                  disabled={saving}
                />
              </div>
            )}

            <div className="adm-field">
              <label htmlFor={`${baseId}-country`} className="adm-label">
                Pochodzenie (Kraj)
              </label>
              <SearchableSelect
                id={`${baseId}-country`}
                value={country}
                onChange={handleCountryChange}
                options={countryOptions}
                placeholder={
                  category === 'whisky'
                    ? 'Wybierz lub wpisz (np. Szkocja, Irlandia, USA)…'
                    : category === 'beer'
                      ? 'Wybierz lub wpisz (np. Polska, Czechy, Niemcy)…'
                      : 'Wybierz lub wpisz kraj…'
                }
                disabled={saving}
              />
            </div>

            {category === 'whisky' && isScotland && (
              <div className="adm-field adm-field--full">
                <label htmlFor={`${baseId}-wregion`} className="adm-label">
                  Region
                </label>
                <select
                  id={`${baseId}-wregion`}
                  className="adm-input"
                  value={whiskyRegion}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                    setWhiskyRegion(e.target.value)
                  }
                  disabled={saving}
                >
                  <option value="">— brak / inny —</option>
                  {whiskyRegionOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {category === 'whisky' && (
              <div className="adm-field adm-field--full">
                <label htmlFor={`${baseId}-age`} className="adm-label">
                  Wiek (lata)
                </label>
                <div className="adm-age-row">
                  <input
                    id={`${baseId}-age`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    step={1}
                    className="adm-input adm-age-input"
                    placeholder="np. 12"
                    value={age}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      setAge(e.target.value)
                    }
                    disabled={saving}
                  />
                  <button
                    type="button"
                    className={`adm-nas-btn${isNas ? ' is-active' : ''}`}
                    aria-pressed={isNas}
                    onClick={() => setAge('')}
                    disabled={saving}
                  >
                    Nie podano / NAS
                  </button>
                </div>
              </div>
            )}

            <div className="adm-field adm-field--pair adm-field--full">
              <div className="adm-field">
                <label htmlFor={`${baseId}-price`} className="adm-label">
                  Cena (PLN)
                </label>
                <input
                  id={`${baseId}-price`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  className="adm-input"
                  placeholder="np. 12.99"
                  value={price}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setPrice(e.target.value)
                  }
                  disabled={saving}
                />
              </div>

              <div className="adm-field">
                <label htmlFor={`${baseId}-abv`} className="adm-label">
                  ABV (%)
                </label>
                <input
                  id={`${baseId}-abv`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.1"
                  className="adm-input"
                  placeholder="np. 5.5"
                  value={abv}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setAbv(e.target.value)
                  }
                  disabled={saving}
                />
              </div>
            </div>
          </div>

          {error && (
            <p className="adm-error" role="alert">
              {error}
            </p>
          )}

          <footer className="adm-footer">
            {isEditing && editingDrink && canMerge && onRequestMerge && (
              <button
                type="button"
                className="adm-merge-btn"
                onClick={() => onRequestMerge(editingDrink)}
                disabled={saving}
              >
                <GitMerge size={15} aria-hidden="true" />
                <span>Scal z innym trunkiem</span>
              </button>
            )}

            <div className="adm-footer__actions">
              <button
                type="button"
                className="adm-btn adm-btn--secondary"
                onClick={onClose}
                disabled={saving}
              >
                Anuluj
              </button>
              <button
                type="submit"
                className="adm-btn adm-btn--primary"
                disabled={saving}
              >
                {saving
                  ? isEditing
                    ? 'Zapisywanie…'
                    : 'Dodawanie…'
                  : isEditing
                    ? 'Zapisz zmiany'
                    : 'Dodaj trunek'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
};

export default AddDrinkModal;
