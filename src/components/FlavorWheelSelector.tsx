import { useCallback, useId, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import './FlavorWheelSelector.css';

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

/* --- Geometria koła SVG (8 równych wycinków po 45°) ----------------------- */
const WHEEL_CX = 170;
const WHEEL_CY = 170;
const WHEEL_R_OUTER = 148;
const WHEEL_R_INNER = 48;
const WHEEL_R_LABEL = 100;

const polarToCartesian = (cx: number, cy: number, radius: number, angleDeg: number) => {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
};

const describeRingSlice = (
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
): string => {
  const outerStart = polarToCartesian(cx, cy, outerRadius, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerRadius, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerRadius, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerRadius, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
};

interface WheelSliceGeometry {
  group: FlavorGroup;
  path: string;
  labelX: number;
  labelY: number;
}

const WHEEL_SLICES: readonly WheelSliceGeometry[] = FLAVOR_GROUPS.map((group, index) => {
  const step = 360 / FLAVOR_GROUPS.length;
  const startAngle = -90 + index * step + 1.2;
  const endAngle = -90 + (index + 1) * step - 1.2;
  const midAngle = -90 + (index + 0.5) * step;
  const labelPos = polarToCartesian(WHEEL_CX, WHEEL_CY, WHEEL_R_LABEL, midAngle);

  return {
    group,
    path: describeRingSlice(
      WHEEL_CX,
      WHEEL_CY,
      WHEEL_R_INNER,
      WHEEL_R_OUTER,
      startAngle,
      endAngle,
    ),
    labelX: labelPos.x,
    labelY: labelPos.y,
  };
});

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

  const handleSliceKeyDown = useCallback(
    (id: FlavorGroupId) => (event: KeyboardEvent<SVGGElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleGroup(id);
      }
    },
    [toggleGroup],
  );

  const rootClass = className ? `fw ${className}` : 'fw';

  return (
    <div className={rootClass}>
      <div className="fw-wheel-wrap">
        <svg
          className="fw-wheel"
          viewBox="0 0 340 340"
          role="img"
          aria-label="Interaktywne koło aromatyczno-smakowe – kliknij kategorię, aby rozwinąć nuty"
        >
          {WHEEL_SLICES.map(({ group, path, labelX, labelY }) => {
            const count = countsByGroup.get(group.id) ?? 0;
            const isOpen = openGroups.has(group.id);
            const sliceClasses = [
              'fw-wheel__slice',
              `fw-group--${group.id}`,
              count > 0 ? 'is-has-notes' : '',
              isOpen ? 'is-open' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <g
                key={group.id}
                className={sliceClasses}
                role="button"
                tabIndex={0}
                aria-pressed={isOpen}
                aria-label={`${group.name} – wybranych nut: ${count}. Kliknij, aby rozwinąć kategorię.`}
                onClick={() => toggleGroup(group.id)}
                onKeyDown={handleSliceKeyDown(group.id)}
              >
                <path className="fw-wheel__path" d={path} />
                <text
                  className="fw-wheel__label"
                  x={labelX}
                  y={count > 0 ? labelY - 5 : labelY + 3}
                >
                  {group.name}
                </text>
                {count > 0 && (
                  <text className="fw-wheel__count" x={labelX} y={labelY + 11}>
                    {count}
                  </text>
                )}
              </g>
            );
          })}

          <circle
            className="fw-wheel__hub"
            cx={WHEEL_CX}
            cy={WHEEL_CY}
            r={WHEEL_R_INNER - 5}
          />
          <text className="fw-wheel__hub-num" x={WHEEL_CX} y={WHEEL_CY - 2}>
            {selected.length}
          </text>
          <text className="fw-wheel__hub-sub" x={WHEEL_CX} y={WHEEL_CY + 14}>
            {selected.length === 1 ? 'nuta' : 'nut'}
          </text>
        </svg>
        <p className="fw-wheel-hint">
          Kliknij wycinek koła, aby otworzyć lub zwinąć kategorię nut.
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
