import { useCallback, useId, useMemo, useState } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts';
import '../styles/FlavorWheelSelector.css';

export type FlavorGroupId =
  | 'fruity'
  | 'dessert'
  | 'woody'
  | 'earthy'
  | 'smoky'
  | 'chemical'
  | 'chemesthesis'
  | 'organic';

export interface FlavorGroup {
  id: FlavorGroupId;
  name: string;
  hint: string;
  notes: readonly string[];
}

export const FLAVOR_GROUPS: readonly FlavorGroup[] = [
  {
    id: 'fruity',
    name: 'Owocowe',
    hint: 'świeże i suszone owoce',
    notes: [
      'wiśnie',
      'jabłko',
      'gruszki',
      'cytryna',
      'pomarańcza',
      'grejpfrut',
      'brzoskwinia',
      'morela',
      'banan',
      'ananas',
      'rodzynki',
      'śliwki',
      'figi',
      'daktyle',
    ],
  },
  {
    id: 'dessert',
    name: 'Deserowe',
    hint: 'słodycze i wypieki',
    notes: [
      'wanilia',
      'miód',
      'karmel',
      'toffi',
      'gorzka czekolada',
      'mleczna czekolada',
      'masło',
      'marcepan',
      'syrop klonowy',
      'cukier trzcinowy',
      'ciasto owocowe',
    ],
  },
  {
    id: 'woody',
    name: 'Drzewne',
    hint: 'drewno, orzechy, przyprawy korzenne',
    notes: [
      'dąb',
      'cedr',
      'sosna',
      'orzechy włoskie',
      'orzechy laskowe',
      'migdały',
      'żywica',
      'wiórki drzewne',
      'cynamon',
      'goździki',
    ],
  },
  {
    id: 'earthy',
    name: 'Ziemiste',
    hint: 'trawa, mech, ziemia',
    notes: [
      'skoszona trawa',
      'siano',
      'wrzos',
      'mech',
      'grzyby',
      'wilgotna ziemia',
      'mokry kamień',
      'herbata',
    ],
  },
  {
    id: 'smoky',
    name: 'Dymne',
    hint: 'torf, ognisko, wędzenie',
    notes: [
      'dym z ogniska',
      'wędzarnia',
      'torf',
      'popiół',
      'węgiel drzewny',
      'wędzone mięso',
      'smoła',
    ],
  },
  {
    id: 'chemical',
    name: 'Chemiczne',
    hint: 'rozpuszczalniki, siarka, guma',
    notes: [
      'rozpuszczalnik',
      'lakier do paznokci',
      'farba',
      'benzyna',
      'siarka',
      'guma',
      'plastik',
      'mydło',
      'środek dezynfekujący',
    ],
  },
  {
    id: 'chemesthesis',
    name: 'Chemestezja',
    hint: 'wrażenia dotykowe: pieczenie, ściąganie, chłód',
    notes: [
      'sól',
      'pieprz/pikantność',
      'imbir',
      'chili',
      'mięta',
      'ściągające',
      'rozgrzewające',
      'szczypiące',
    ],
  },
  {
    id: 'organic',
    name: 'Organiczne',
    hint: 'skóra, kawa, morze',
    notes: [
      'skóra',
      'tytoń',
      'kawa',
      'wodorosty',
      'jod',
      'morska bryza',
      'mokra wełna',
      'mleko',
    ],
  },
];

/** Szybkie mapowanie nuta → grupa (do kolorowania wybranych tagów). */
const NOTE_TO_GROUP: ReadonlyMap<string, FlavorGroupId> = new Map(
  FLAVOR_GROUPS.flatMap((group) =>
    group.notes.map((note): [string, FlavorGroupId] => [note, group.id]),
  ),
);

export interface FlavorWheelSelectorProps {
  /** Tryb kontrolowany. Jeśli pominięte – komponent trzyma stan wewnętrznie. */
  value?: string[];
  /** Wartość początkowa w trybie niekontrolowanym. */
  defaultValue?: string[];
  /** Wywoływane przy każdej zmianie wyboru. */
  onChange: (selectedNotes: string[]) => void;
  /** Opcjonalny limit liczby nut. */
  maxNotes?: number;
  /** Grupy rozwinięte na starcie. */
  defaultOpenGroups?: FlavorGroupId[];
  className?: string;
}

const FlavorWheelSelector = ({
  value,
  defaultValue = [],
  onChange,
  maxNotes,
  defaultOpenGroups = ['fruity'],
  className,
}: FlavorWheelSelectorProps) => {
  const baseId = useId();
  const [internal, setInternal] = useState<string[]>(defaultValue);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<FlavorGroupId>>(
    () => new Set(defaultOpenGroups),
  );

  const selected = value ?? internal;
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const limitReached = maxNotes !== undefined && selected.length >= maxNotes;

  const commit = useCallback(
    (next: string[]) => {
      if (value === undefined) setInternal(next);
      onChange(next);
    },
    [value, onChange],
  );

  const toggleNote = useCallback(
    (note: string) => {
      if (selectedSet.has(note)) {
        commit(selected.filter((n) => n !== note));
      } else if (!limitReached) {
        commit([...selected, note]);
      }
    },
    [commit, limitReached, selected, selectedSet],
  );

  const toggleGroup = useCallback((id: FlavorGroupId) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const countsByGroup = useMemo(() => {
    const map = new Map<FlavorGroupId, number>();
    for (const group of FLAVOR_GROUPS) {
      let count = 0;
      for (const note of group.notes) {
        if (selectedSet.has(note)) count += 1;
      }
      map.set(group.id, count);
    }
    return map;
  }, [selectedSet]);

  const { radarData, axisMax } = useMemo(() => {
    let maxCount = 0;
    for (const group of FLAVOR_GROUPS) {
      const c = countsByGroup.get(group.id) ?? 0;
      if (c > maxCount) maxCount = c;
    }
    const max = Math.max(4, maxCount + 1);
    const data = FLAVOR_GROUPS.map((group) => {
      const count = countsByGroup.get(group.id) ?? 0;
      return {
        category: group.name,
        score: count === 0 ? 0.35 : 0.35 + count,
        count,
      };
    });
    return { radarData: data, axisMax: max };
  }, [countsByGroup]);

  const rootClass = className ? `fw ${className}` : 'fw';

  return (
    <div className={rootClass}>
      <div className="fw-radar-wrap" aria-label="Wykres radarowy profilu smakowego">
        <div className="fw-radar-box">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
              <PolarGrid stroke="#33291d" />
              <PolarAngleAxis
                dataKey="category"
                tick={{ fill: '#d6cbb8', fontSize: 11 }}
              />
              <PolarRadiusAxis
                angle={90}
                domain={[0, axisMax]}
                tick={false}
                axisLine={false}
              />
              <Radar
                name="Profil smakowy"
                dataKey="score"
                stroke="#f59e0b"
                strokeWidth={2}
                fill="#f59e0b"
                fillOpacity={0.45}
                dot={{ r: 3.5, fill: '#f59e0b', stroke: '#1c1813', strokeWidth: 1.5 }}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <p className="fw-radar-hint">
          Zaznaczaj nuty poniżej, aby zbudować profil smakowy trunku na wykresie.
        </p>
      </div>

      <div className="fw-summary" aria-live="polite">
        {selected.length === 0 ? (
          <p className="fw-summary__empty">
            Wybierz nuty, które wyczuwasz w zapachu i smaku.
          </p>
        ) : (
          <>
            <ul className="fw-summary__list">
              {selected.map((note) => {
                const groupId = NOTE_TO_GROUP.get(note);
                return (
                  <li key={note}>
                    <button
                      type="button"
                      className={`fw-tag fw-tag--selected${groupId ? ` fw-group--${groupId}` : ''}`}
                      onClick={() => toggleNote(note)}
                      aria-label={`Usuń nutę: ${note}`}
                    >
                      {note}
                      <span className="fw-tag__remove" aria-hidden="true">
                        ×
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="fw-clear" onClick={() => commit([])}>
              Wyczyść wybór ({selected.length})
            </button>
          </>
        )}
        {limitReached && (
          <p className="fw-summary__limit">Osiągnięto limit {maxNotes} nut.</p>
        )}
      </div>

      <div className="fw-groups">
        {FLAVOR_GROUPS.map((group) => {
          const isOpen = openGroups.has(group.id);
          const count = countsByGroup.get(group.id) ?? 0;
          const headerId = `${baseId}-${group.id}-header`;
          const panelId = `${baseId}-${group.id}-panel`;

          return (
            <section
              key={group.id}
              className={`fw-group fw-group--${group.id}${isOpen ? ' is-open' : ''}`}
            >
              <h4 className="fw-group__heading">
                <button
                  type="button"
                  id={headerId}
                  className="fw-group__toggle"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span className="fw-group__swatch" aria-hidden="true" />
                  <span className="fw-group__text">
                    <span className="fw-group__name">{group.name}</span>
                    <span className="fw-group__hint">{group.hint}</span>
                  </span>
                  {count > 0 && (
                    <span className="fw-group__count" aria-label={`Wybrano: ${count}`}>
                      {count}
                    </span>
                  )}
                  <span className="fw-group__chevron" aria-hidden="true" />
                </button>
              </h4>

              <div
                id={panelId}
                role="region"
                aria-labelledby={headerId}
                className="fw-group__panel"
                hidden={!isOpen}
              >
                <ul className="fw-tags">
                  {group.notes.map((note) => {
                    const isSelected = selectedSet.has(note);
                    const disabled = !isSelected && limitReached;
                    return (
                      <li key={note}>
                        <button
                          type="button"
                          className={`fw-tag${isSelected ? ' is-selected' : ''}`}
                          aria-pressed={isSelected}
                          disabled={disabled}
                          onClick={() => toggleNote(note)}
                        >
                          {note}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default FlavorWheelSelector;
