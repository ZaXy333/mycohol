import { useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { X } from 'lucide-react';
import {
  DRINK_CATEGORIES,
  DRINK_SERVINGS,
  createDrink,
  updateDrink,
  type DrinkCategory,
  type DrinkRecord,
} from '../lib/drinks';
import {
  WHISKY_REGIONS,
  WHISKY_TYPES,
  formatWhiskyStyle,
  parseWhiskyClassification,
} from '../utils/whisky';
import '../styles/AddDrinkModal.css';

export interface AddDrinkModalProps {
  user: User;
  /** Jeśli podano – modal działa w trybie edycji tego trunku. */
  editingDrink?: DrinkRecord | null;
  /** Domyślna kategoria przy dodawaniu nowego trunku (np. z zasad grupy). */
  defaultCategory?: DrinkCategory;
  onClose: () => void;
  onCreated?: (drink: DrinkRecord) => void;
  onUpdated?: (drink: DrinkRecord) => void;
}

const parseOptionalNumber = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return 'invalid';
  return parsed;
};

const toDrinkCategory = (raw: string | undefined): DrinkCategory => {
  const lower = (raw ?? '').toLowerCase();
  if (lower === 'beer' || lower === 'whisky' || lower === 'wine' || lower === 'other') {
    return lower;
  }
  return 'beer';
};

const AddDrinkModal = ({
  user,
  editingDrink = null,
  defaultCategory,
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
  const [whiskyRegion, setWhiskyRegion] = useState(() => initialWhisky?.region ?? '');
  const [serving, setServing] = useState(() => editingDrink?.serving ?? '');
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

  // Jeśli edytowana whisky ma niestandardowy typ/region spoza domyślnej listy, zachowaj go w opcjach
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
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

    setSaving(true);
    try {
      const resolvedStyle =
        category === 'whisky'
          ? formatWhiskyStyle(whiskyType, whiskyRegion)
          : style;

      const payload = {
        category,
        style: resolvedStyle,
        serving,
        country,
        brand,
        name,
        price: parsedPrice,
        abv: parsedAbv,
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
              <label htmlFor={`${baseId}-serving`} className="adm-label">
                Podanie
              </label>
              <select
                id={`${baseId}-serving`}
                className="adm-input"
                value={serving}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setServing(e.target.value)
                }
                disabled={saving}
              >
                <option value="">— wybierz —</option>
                {DRINK_SERVINGS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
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
                placeholder="np. 16 YO Single Malt, Atak Chmielu"
                value={name}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
                required
                disabled={saving}
                autoFocus
              />
            </div>

            <div className="adm-field">
              <label htmlFor={`${baseId}-brand`} className="adm-label">
                Marka / Browar / Destylarnia
              </label>
              <input
                id={`${baseId}-brand`}
                type="text"
                className="adm-input"
                placeholder="np. Lagavulin, Pinta"
                value={brand}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setBrand(e.target.value)}
                disabled={saving}
              />
            </div>

            {category === 'whisky' ? (
              <>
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

                <div className="adm-field">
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
              </>
            ) : (
              <div className="adm-field">
                <label htmlFor={`${baseId}-style`} className="adm-label">
                  Styl
                </label>
                <input
                  id={`${baseId}-style`}
                  type="text"
                  className="adm-input"
                  placeholder="np. Jasny Lager, IPA, Cabernet Sauvignon"
                  value={style}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setStyle(e.target.value)
                  }
                  disabled={saving}
                />
              </div>
            )}

            <div className="adm-field">
              <label htmlFor={`${baseId}-country`} className="adm-label">
                Pochodzenie (Kraj)
              </label>
              <input
                id={`${baseId}-country`}
                type="text"
                className="adm-input"
                placeholder="np. Polska, Szkocja, Włochy"
                value={country}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setCountry(e.target.value)
                }
                disabled={saving}
              />
            </div>

            <div className="adm-field adm-field--pair">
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
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setAbv(e.target.value)}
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
          </footer>
        </form>
      </div>
    </div>
  );
};

export default AddDrinkModal;
