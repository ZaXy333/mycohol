import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Link2,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  deleteRating,
  formatDrinkDisplayName,
  getCategoryLabel,
  type DrinkCategory,
  type DrinkRecord,
} from '../lib/drinks';
import { fetchFriendships } from '../lib/friends';
import {
  buildInviteLink,
  createGroup,
  createTastingSession,
  deleteTastingSession,
  fetchGroupDetails,
  fetchMyGroups,
  joinGroupByCode,
  updateGroupSettings,
  updateTastingSession,
  type GroupDefaultCategory,
  type GroupDefaultMode,
  type GroupDetails,
  type GroupRecord,
  type SessionDrinkInput,
  type SessionRatingRecord,
  type TastingSessionRecord,
} from '../lib/groups';
import { formatDatePl } from '../utils/date';
import type { GroupsSubTab } from '../utils/router';
import { round } from '../utils/scoring';
import ConfirmModal from './ConfirmModal';
import FriendsSection from './FriendsSection';
import PolishDatePicker from './PolishDatePicker';
import '../styles/GroupsView.css';

type ActiveModal =
  | 'none'
  | 'create'
  | 'join'
  | 'group-settings'
  | 'new-session'
  | 'edit-session';

type DrinkSearchCategory = 'all' | DrinkCategory;

interface SessionDrinkDraft {
  drinkId: string;
  price: string;
}

export interface OpenAddDrinkOptions {
  defaultCategory?: DrinkCategory;
  onCreated?: (drink: DrinkRecord) => void;
}

const SEARCH_CATEGORIES: ReadonlyArray<{
  value: DrinkSearchCategory;
  label: string;
}> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
  { value: 'other', label: 'Inne' },
];

const GROUP_CATEGORY_OPTIONS: ReadonlyArray<{
  value: GroupDefaultCategory;
  label: string;
}> = [
  { value: null, label: 'Dowolne trunki' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
  { value: 'other', label: 'Inne' },
];

const GROUP_MODE_OPTIONS: ReadonlyArray<{
  value: GroupDefaultMode;
  label: string;
}> = [
  { value: null, label: 'Dowolny (Prosty i Pro)' },
  { value: 'simple', label: 'Tryb prosty (szybkie 0–10)' },
  { value: 'pro', label: 'Tryb Pro (degustacja 0–100)' },
];

const getGroupModeLabel = (mode: GroupDefaultMode): string => {
  if (mode === 'simple') return 'Tylko tryb prosty';
  if (mode === 'pro') return 'Tylko tryb Pro';
  return 'Dowolny tryb';
};

const shuffleList = <T,>(items: T[]): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

const parseOptionalPrice = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return round(parsed, 2);
};

type PendingDelete =
  | { type: 'session'; session: TastingSessionRecord }
  | { type: 'rating'; sessionId: string; rating: SessionRatingRecord };

const todayIsoDate = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatPolishDate = (raw: string): string => formatDatePl(raw) || raw;

const pluralizeMembers = (count: number): string => {
  if (count === 1) return '1 członek';
  return `${count} członków`;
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

const copyText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback poniżej */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'gv-clipboard-proxy';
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

export interface GroupsViewProps {
  user: User;
  drinks: DrinkRecord[];
  subTab: GroupsSubTab;
  selectedGroupId: string | null;
  selectedFriendId: string | null;
  initialJoinCode?: string | null;
  refreshKey: number;
  isAddDrinkModalOpen?: boolean;
  onChangeSubTab: (next: GroupsSubTab) => void;
  onSelectGroup: (groupId: string | null) => void;
  onSelectFriend: (friendId: string | null) => void;
  onOpenSession: (session: TastingSessionRecord, groupName: string) => void;
  onGroupsChanged: () => void;
  onRatingsChanged: () => void;
  onClearInitialJoinCode?: () => void;
  onRateSession: (session: TastingSessionRecord, groupName: string) => void;
  onEditSessionRating: (
    rating: SessionRatingRecord,
    session: TastingSessionRecord,
    groupName: string,
    forcedMode?: GroupDefaultMode,
  ) => void;
  onSelectDrink?: (drink: DrinkRecord) => void;
  onOpenAddDrink: (options?: OpenAddDrinkOptions) => void;
}

const GroupsView = ({
  user,
  drinks,
  subTab,
  selectedGroupId,
  selectedFriendId,
  initialJoinCode = null,
  refreshKey,
  isAddDrinkModalOpen = false,
  onChangeSubTab,
  onSelectGroup,
  onSelectFriend,
  onOpenSession,
  onGroupsChanged,
  onRatingsChanged,
  onClearInitialJoinCode,
  onRateSession,
  onEditSessionRating,
  onSelectDrink,
  onOpenAddDrink,
}: GroupsViewProps) => {
  const formId = useId();

  const [incomingFriendsCount, setIncomingFriendsCount] = useState(0);

  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupsReloadTick, setGroupsReloadTick] = useState(0);

  const [details, setDetails] = useState<GroupDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsReloadTick, setDetailsReloadTick] = useState(0);

  const [activeModal, setActiveModal] = useState<ActiveModal>(
    initialJoinCode ? 'join' : 'none',
  );
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupDefaultCategory, setGroupDefaultCategory] =
    useState<GroupDefaultCategory>(null);
  const [groupDefaultMode, setGroupDefaultMode] =
    useState<GroupDefaultMode>(null);
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSaving, setModalSaving] = useState(false);

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionDrinkDrafts, setSessionDrinkDrafts] = useState<
    SessionDrinkDraft[]
  >([]);
  const [drinkSearchQuery, setDrinkSearchQuery] = useState('');
  const [drinkSearchCategory, setDrinkSearchCategory] =
    useState<DrinkSearchCategory>('all');
  const [sessionDate, setSessionDate] = useState(todayIsoDate);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  // Pobieranie liczby oczekujących zaproszeń do znajomych (dla plakietki na zakładce)
  useEffect(() => {
    let active = true;
    fetchFriendships(user)
      .then((bundle) => {
        if (active) setIncomingFriendsCount(bundle.incoming.length);
      })
      .catch(() => {
        /* nie blokujemy widoku grup, jeśli tabela friendships nie jest jeszcze gotowa */
      });
    return () => {
      active = false;
    };
  }, [user, refreshKey]);

  // Pobieranie listy moich grup
  useEffect(() => {
    let active = true;

    fetchMyGroups(user)
      .then((list) => {
        if (!active) return;
        setGroups(list);
        setGroupsError(null);
        setGroupsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setGroupsError(
          err instanceof Error ? err.message : 'Nie udało się pobrać listy grup.',
        );
        setGroupsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, refreshKey, groupsReloadTick]);

  // Pobieranie szczegółów wybranej grupy
  useEffect(() => {
    if (!selectedGroupId) return;
    let active = true;

    fetchGroupDetails(selectedGroupId)
      .then((data) => {
        if (!active) return;
        setDetails(data);
        setDetailsError(null);
        setDetailsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setDetailsError(
          err instanceof Error ? err.message : 'Nie udało się pobrać szczegółów grupy.',
        );
        setDetailsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedGroupId, refreshKey, detailsReloadTick]);

  // Zamknięcie modala klawiszem Escape (ignoruj gdy na wierzchu otwarty jest AddDrinkModal)
  useEffect(() => {
    if (activeModal === 'none' || isAddDrinkModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !modalSaving) {
        setActiveModal('none');
        setModalError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, modalSaving, isAddDrinkModalOpen]);

  const sortedDrinks = useMemo(
    () =>
      [...drinks].sort((a, b) =>
        formatDrinkDisplayName(a).localeCompare(
          formatDrinkDisplayName(b),
          'pl-PL',
        ),
      ),
    [drinks],
  );

  const drinksById = useMemo(() => {
    const map = new Map<string, DrinkRecord>();
    for (const d of drinks) map.set(d.id, d);
    return map;
  }, [drinks]);

  const selectedDrinkIdSet = useMemo(
    () => new Set(sessionDrinkDrafts.map((item) => item.drinkId)),
    [sessionDrinkDrafts],
  );

  const filteredSearchDrinks = useMemo(() => {
    const query = drinkSearchQuery.trim().toLowerCase();
    return sortedDrinks.filter((drink) => {
      if (
        drinkSearchCategory !== 'all' &&
        drink.category.toLowerCase() !== drinkSearchCategory
      ) {
        return false;
      }
      if (!query) return true;
      const hay = [
        drink.name,
        drink.brand ?? '',
        drink.style ?? '',
        drink.country ?? '',
        formatDrinkDisplayName(drink),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    });
  }, [sortedDrinks, drinkSearchQuery, drinkSearchCategory]);

  const openGroup = useCallback(
    (groupId: string) => {
      setDetails(null);
      setDetailsError(null);
      setDetailsLoading(true);
      onSelectGroup(groupId);
    },
    [onSelectGroup],
  );

  const closeGroup = useCallback(() => {
    setDetails(null);
    setDetailsError(null);
    setDetailsLoading(false);
    onSelectGroup(null);
  }, [onSelectGroup]);

  const openEditGroupModal = (group: GroupRecord) => {
    setModalError(null);
    setActionError(null);
    setEditingGroupId(group.id);
    setNewGroupName(group.name);
    setGroupDefaultCategory(group.default_category);
    setGroupDefaultMode(group.default_mode);
    setActiveModal('group-settings');
  };

  const openModal = (modal: ActiveModal) => {
    setModalError(null);
    setActionError(null);
    if (modal === 'create') {
      setEditingGroupId(null);
      setNewGroupName('');
      setGroupDefaultCategory(null);
      setGroupDefaultMode(null);
    } else if (modal === 'group-settings' && details) {
      openEditGroupModal(details.group);
      return;
    } else if (modal === 'new-session') {
      setEditingSessionId(null);
      setSessionDrinkDrafts([]);
      setDrinkSearchQuery('');
      setDrinkSearchCategory(details?.group.default_category ?? 'all');
      setSessionDate(todayIsoDate());
    }
    setActiveModal(modal);
  };

  const openEditSessionModal = (session: TastingSessionRecord) => {
    setModalError(null);
    setActionError(null);
    setEditingSessionId(session.id);
    const drafts: SessionDrinkDraft[] =
      session.drinks.length > 0
        ? session.drinks.map((item) => {
            const p = item.price ?? item.drink?.price ?? null;
            return {
              drinkId: item.drink_id,
              price: p !== null ? String(p) : '',
            };
          })
        : session.drink_id
          ? [
              {
                drinkId: session.drink_id,
                price:
                  session.drink?.price !== null &&
                  session.drink?.price !== undefined
                    ? String(session.drink.price)
                    : '',
              },
            ]
          : [];
    setSessionDrinkDrafts(drafts);
    setDrinkSearchQuery('');
    setDrinkSearchCategory(details?.group.default_category ?? 'all');
    setSessionDate(session.tasted_at.slice(0, 10));
    setActiveModal('edit-session');
  };

  const addDrinkToSessionDraft = useCallback((drink: DrinkRecord) => {
    setSessionDrinkDrafts((prev) => {
      if (prev.some((item) => item.drinkId === drink.id)) return prev;
      return [
        ...prev,
        {
          drinkId: drink.id,
          price:
            drink.price !== null && drink.price !== undefined
              ? String(drink.price)
              : '',
        },
      ];
    });
  }, []);

  const handleRemoveSessionDrink = (drinkId: string) => {
    setSessionDrinkDrafts((prev) =>
      prev.filter((item) => item.drinkId !== drinkId),
    );
  };

  const handleUpdateDraftPrice = (drinkId: string, price: string) => {
    setSessionDrinkDrafts((prev) =>
      prev.map((item) =>
        item.drinkId === drinkId ? { ...item, price } : item,
      ),
    );
  };

  const handleMoveSessionDrink = (index: number, direction: -1 | 1) => {
    setSessionDrinkDrafts((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[index];
      copy[index] = copy[target];
      copy[target] = tmp;
      return copy;
    });
  };

  const handleShuffleSessionDrinks = () => {
    setSessionDrinkDrafts((prev) => {
      if (prev.length < 2) return prev;
      const shuffled = shuffleList(prev);
      if (shuffled.every((item, idx) => item.drinkId === prev[idx].drinkId)) {
        return [...prev.slice(1), prev[0]];
      }
      return shuffled;
    });
  };

  const handleOpenAddDrinkFromSession = () => {
    const preferredCategory: DrinkCategory | undefined =
      drinkSearchCategory !== 'all'
        ? drinkSearchCategory
        : (details?.group.default_category ?? undefined);

    onOpenAddDrink({
      defaultCategory: preferredCategory,
      onCreated: (createdDrink) => {
        addDrinkToSessionDraft(createdDrink);
      },
    });
  };

  const closeModal = () => {
    if (modalSaving) return;
    setActiveModal('none');
    setEditingSessionId(null);
    setEditingGroupId(null);
    setModalError(null);
    if (initialJoinCode) {
      onClearInitialJoinCode?.();
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      closeModal();
    }
  };

  const handleCopy = useCallback(async (key: string, value: string) => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedKey(key);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2200);
  }, []);

  const handleCreateGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModalError(null);
    if (!newGroupName.trim()) {
      setModalError('Podaj nazwę grupy.');
      return;
    }

    setModalSaving(true);
    try {
      const created = await createGroup(newGroupName, user, {
        defaultCategory: groupDefaultCategory,
        defaultMode: groupDefaultMode,
      });
      setGroups((prev) => [created, ...prev]);
      setNewGroupName('');
      setActiveModal('none');
      onGroupsChanged();
      openGroup(created.id);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Nie udało się utworzyć grupy.',
      );
    } finally {
      setModalSaving(false);
    }
  };

  const handleSaveGroupSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const targetGroupId = editingGroupId ?? details?.group.id ?? null;
    if (!targetGroupId) return;
    setModalError(null);
    if (!newGroupName.trim()) {
      setModalError('Podaj nazwę grupy.');
      return;
    }

    setModalSaving(true);
    try {
      const updated = await updateGroupSettings(
        targetGroupId,
        {
          name: newGroupName,
          defaultCategory: groupDefaultCategory,
          defaultMode: groupDefaultMode,
        },
        user,
      );
      setDetails((prev) =>
        prev && prev.group.id === updated.id ? { ...prev, group: updated } : prev,
      );
      setGroups((prev) =>
        prev.map((g) => (g.id === updated.id ? updated : g)),
      );
      setEditingGroupId(null);
      setActiveModal('none');
      onGroupsChanged();
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać ustawień grupy.',
      );
    } finally {
      setModalSaving(false);
    }
  };

  const handleJoinGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModalError(null);
    if (!joinCode.trim()) {
      setModalError('Wpisz kod zaproszenia.');
      return;
    }

    setModalSaving(true);
    try {
      const { group } = await joinGroupByCode(joinCode, user);
      setGroups((prev) => {
        const exists = prev.some((g) => g.id === group.id);
        return exists
          ? prev.map((g) => (g.id === group.id ? group : g))
          : [group, ...prev];
      });
      setJoinCode('');
      setActiveModal('none');
      onClearInitialJoinCode?.();
      onGroupsChanged();
      openGroup(group.id);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Nie udało się dołączyć do grupy.',
      );
    } finally {
      setModalSaving(false);
    }
  };

  const handleSubmitSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedGroupId) return;
    setModalError(null);

    if (sessionDrinkDrafts.length === 0) {
      setModalError('Dodaj co najmniej jeden trunek do sesji degustacyjnej.');
      return;
    }

    const parsedItems: SessionDrinkInput[] = [];
    for (const draft of sessionDrinkDrafts) {
      const parsedPrice = parseOptionalPrice(draft.price);
      if (parsedPrice === 'invalid') {
        setModalError(
          'Cena każdego trunku musi być poprawną liczbą większą lub równą 0.',
        );
        return;
      }
      parsedItems.push({ drinkId: draft.drinkId, price: parsedPrice });
    }

    setModalSaving(true);
    try {
      if (activeModal === 'edit-session' && editingSessionId) {
        const updated = await updateTastingSession(
          editingSessionId,
          {
            drinks: parsedItems,
            tastedAt: sessionDate,
          },
          user,
        );
        setDetails((prev) =>
          prev
            ? {
                ...prev,
                sessions: prev.sessions.map((s) =>
                  s.id === editingSessionId
                    ? { ...updated, ratings: s.ratings }
                    : s,
                ),
              }
            : prev,
        );
        setEditingSessionId(null);
        setActiveModal('none');
      } else {
        const autoTitle = `Degustacja ${formatPolishDate(sessionDate)}`;
        const created = await createTastingSession(
          {
            groupId: selectedGroupId,
            drinks: parsedItems,
            title: autoTitle,
            tastedAt: sessionDate,
          },
          user,
        );
        setDetails((prev) =>
          prev ? { ...prev, sessions: [created, ...prev.sessions] } : prev,
        );
        setEditingSessionId(null);
        setActiveModal('none');
        if (details) {
          onOpenSession(created, details.group.name);
        }
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Nie udało się zapisać degustacji.',
      );
    } finally {
      setModalSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setActionError(null);

    if (pendingDelete.type === 'session') {
      const { session } = pendingDelete;
      setBusyId(session.id);
      try {
        await deleteTastingSession(session.id, user);
        setDetails((prev) =>
          prev
            ? {
                ...prev,
                sessions: prev.sessions.filter((s) => s.id !== session.id),
              }
            : prev,
        );
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Nie udało się usunąć sesji.',
        );
      } finally {
        setBusyId(null);
        setPendingDelete(null);
      }
      return;
    }

    const { sessionId, rating } = pendingDelete;
    setBusyId(rating.id);
    try {
      await deleteRating(rating.id, user);
      setDetails((prev) =>
        prev
          ? {
              ...prev,
              sessions: prev.sessions.map((s) =>
                s.id === sessionId
                  ? { ...s, ratings: s.ratings.filter((r) => r.id !== rating.id) }
                  : s,
              ),
            }
          : prev,
      );
      onRatingsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nie udało się usunąć oceny.',
      );
    } finally {
      setBusyId(null);
      setPendingDelete(null);
    }
  };

  const retryGroups = () => {
    setGroupsLoading(true);
    setGroupsError(null);
    setGroupsReloadTick((prev) => prev + 1);
  };

  const retryDetails = () => {
    setDetailsLoading(true);
    setDetailsError(null);
    setDetailsReloadTick((prev) => prev + 1);
  };

  const renderGroupRulesFields = () => (
    <div className="gv-rules-box">
      <p className="gv-rules-box__title">Profil grupy (opcjonalne)</p>

      <div className="gv-field">
        <span className="gv-label">Co grupa degustuje? (domyślna kategoria)</span>
        <div className="gv-rule-pills" role="group" aria-label="Co grupa degustuje">
          {GROUP_CATEGORY_OPTIONS.map((opt) => {
            const active = groupDefaultCategory === opt.value;
            return (
              <button
                key={opt.value ?? 'any'}
                type="button"
                className={`gv-rule-pill${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setGroupDefaultCategory(opt.value)}
                disabled={modalSaving}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="gv-field">
        <span className="gv-label">Na co grupa jest zorientowana? (tryb oceny)</span>
        <div className="gv-rule-pills" role="group" aria-label="Tryb oceny w grupie">
          {GROUP_MODE_OPTIONS.map((opt) => {
            const active = groupDefaultMode === opt.value;
            return (
              <button
                key={opt.value ?? 'any'}
                type="button"
                className={`gv-rule-pill${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setGroupDefaultMode(opt.value)}
                disabled={modalSaving}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const renderEditGroupModal = () =>
    activeModal === 'group-settings' && (
      <div className="gv-backdrop" onClick={handleBackdropClick}>
        <div
          className="gv-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${formId}-settings-title`}
        >
          <header className="gv-dialog__head">
            <div>
              <h2 id={`${formId}-settings-title`} className="gv-dialog__title">
                Edytuj grupę
              </h2>
              <p className="gv-dialog__sub">
                Zmień nazwę grupy, degustowaną kategorię oraz tryb oceniania.
              </p>
            </div>
            <button
              type="button"
              className="gv-dialog__close"
              onClick={closeModal}
              disabled={modalSaving}
              aria-label="Zamknij okno"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <form
            className="gv-form"
            onSubmit={handleSaveGroupSettings}
            noValidate
          >
            <div className="gv-field">
              <label htmlFor={`${formId}-edit-gname`} className="gv-label">
                Nazwa grupy *
              </label>
              <input
                id={`${formId}-edit-gname`}
                type="text"
                className="gv-input"
                maxLength={60}
                value={newGroupName}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setNewGroupName(e.target.value)
                }
                disabled={modalSaving}
                autoFocus
                required
              />
            </div>

            {renderGroupRulesFields()}

            {modalError && (
              <p className="gv-error" role="alert">
                {modalError}
              </p>
            )}

            <footer className="gv-dialog__footer">
              <button
                type="button"
                className="gv-btn gv-btn--secondary"
                onClick={closeModal}
                disabled={modalSaving}
              >
                Anuluj
              </button>
              <button
                type="submit"
                className="gv-btn gv-btn--primary"
                disabled={modalSaving}
              >
                {modalSaving ? 'Zapisywanie…' : 'Zapisz zmiany'}
              </button>
            </footer>
          </form>
        </div>
      </div>
    );

  /* ------------------------------------------------------------------------ */
  /* Widok wybranej grupy                                                     */
  /* ------------------------------------------------------------------------ */
  if (selectedGroupId) {
    const activeGroup =
      details?.group ?? groups.find((g) => g.id === selectedGroupId) ?? null;

    return (
      <section className="gv" aria-labelledby="gv-detail-heading">
        <div className="gv-nav-row">
          <button
            type="button"
            className="gv-btn gv-btn--secondary"
            onClick={closeGroup}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Wróć do listy grup</span>
          </button>

          {details && (
            <button
              type="button"
              className="gv-btn gv-btn--secondary"
              onClick={() => openEditGroupModal(details.group)}
            >
              <Pencil size={15} aria-hidden="true" />
              <span>Edytuj grupę</span>
            </button>
          )}
        </div>

        {detailsLoading && !details ? (
          <div className="gv-state" role="status" aria-live="polite">
            Ładowanie grupy…
          </div>
        ) : detailsError ? (
          <div className="gv-state gv-state--error" role="alert">
            <p className="gv-state__text">{detailsError}</p>
            <button
              type="button"
              className="gv-btn gv-btn--secondary"
              onClick={retryDetails}
            >
              Spróbuj ponownie
            </button>
          </div>
        ) : details && activeGroup ? (
          <>
            <header className="gv-card gv-group-header">
              <div className="gv-group-header__top">
                <div>
                  <p className="gv-eyebrow">Grupa degustacyjna</p>
                  <h1 id="gv-detail-heading" className="gv-title">
                    {details.group.name}
                  </h1>
                  {(details.group.default_category || details.group.default_mode) && (
                    <div className="gv-group-rules-badges">
                      {details.group.default_category && (
                        <span className="gv-pill gv-pill--rule">
                          Kategoria: {getCategoryLabel(details.group.default_category)}
                        </span>
                      )}
                      {details.group.default_mode && (
                        <span className="gv-pill gv-pill--rule">
                          {getGroupModeLabel(details.group.default_mode)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="gv-invite-box">
                  <span className="gv-invite-box__label">Kod zaproszenia</span>
                  <div className="gv-invite-box__row">
                    <code className="gv-invite-code">
                      {details.group.invite_code}
                    </code>
                    <button
                      type="button"
                      className={`gv-copy-btn${copiedKey === 'code' ? ' is-copied' : ''}`}
                      onClick={() =>
                        void handleCopy('code', details.group.invite_code)
                      }
                    >
                      {copiedKey === 'code' ? (
                        <>
                          <Check size={14} aria-hidden="true" />
                          <span>Skopiowano</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} aria-hidden="true" />
                          <span>Kopiuj kod</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className={`gv-copy-btn${copiedKey === 'link' ? ' is-copied' : ''}`}
                      onClick={() =>
                        void handleCopy(
                          'link',
                          buildInviteLink(details.group.invite_code),
                        )
                      }
                    >
                      {copiedKey === 'link' ? (
                        <>
                          <Check size={14} aria-hidden="true" />
                          <span>Link skopiowany</span>
                        </>
                      ) : (
                        <>
                          <Link2 size={14} aria-hidden="true" />
                          <span>Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="gv-members">
                <span className="gv-members__label">
                  Członkowie ({details.members.length}):
                </span>
                <ul className="gv-members__list">
                  {details.members.map((member) => (
                    <li key={member.user_id} className="gv-member-chip">
                      <span className="gv-member-chip__avatar" aria-hidden="true">
                        {member.avatar_url ? (
                          <img
                            src={member.avatar_url}
                            alt=""
                            className="gv-member-chip__img"
                          />
                        ) : (
                          member.username.slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <span className="gv-member-chip__name">
                        {member.username}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </header>

            <div className="gv-sessions-head">
              <div>
                <h2 className="gv-section-title">Sesje degustacyjne</h2>
                <p className="gv-section-sub">
                  Wspólne degustacje i porównanie ocen członków grupy.
                </p>
              </div>
              <button
                type="button"
                className="gv-btn gv-btn--primary"
                onClick={() => openModal('new-session')}
              >
                <Plus size={18} aria-hidden="true" />
                <span>Nowa degustacja</span>
              </button>
            </div>

            {actionError && (
              <p className="gv-error" role="alert">
                {actionError}
              </p>
            )}

            {details.sessions.length === 0 ? (
              <div className="gv-state">
                <p className="gv-state__text">
                  Ta grupa nie ma jeszcze żadnych sesji degustacyjnych. Dodaj pierwszą
                  butelkę i zaproś znajomych do oceniania!
                </p>
                <button
                  type="button"
                  className="gv-btn gv-btn--primary"
                  onClick={() => openModal('new-session')}
                >
                  <Plus size={18} aria-hidden="true" />
                  <span>Nowa degustacja</span>
                </button>
              </div>
            ) : (
              <ul className="gv-sessions-list">
                {details.sessions.map((session) => {
                  const ratingsCount = session.ratings.length;
                  const avgScore =
                    ratingsCount > 0
                      ? round(
                          session.ratings.reduce(
                            (sum, r) => sum + r.normalized_score,
                            0,
                          ) / ratingsCount,
                          1,
                        )
                      : null;
                  const avgPoints10 =
                    avgScore !== null ? round(avgScore / 10, 2) : null;
                  const userAlreadyRated = session.ratings.some(
                    (r) => r.user_id === user.id,
                  );

                  return (
                    <li key={session.id} className="gv-card gv-session">
                      <div className="gv-session__top">
                        <div className="gv-session__info">
                          <div className="gv-session__badges">
                            {session.drink && (
                              <span
                                className={`gv-cat gv-cat--${session.drink.category.toLowerCase()}`}
                              >
                                {getCategoryLabel(session.drink.category)}
                              </span>
                            )}
                            {session.drink?.style && (
                              <span className="gv-pill">{session.drink.style}</span>
                            )}
                            <span className="gv-pill gv-pill--date">
                              <Calendar size={12} aria-hidden="true" />
                              <span>{formatPolishDate(session.tasted_at)}</span>
                            </span>
                          </div>

                          <h3 className="gv-session__drink">
                            {session.title ||
                              (session.drink
                                ? formatDrinkDisplayName(session.drink)
                                : 'Sesja degustacyjna')}
                          </h3>

                          {session.drinks.length > 1 ? (
                            <ol className="gv-session__drinks-list">
                              {session.drinks.map((item, idx) => (
                                <li key={item.id} className="gv-session__drink-chip">
                                  <span className="gv-session__drink-num">
                                    #{idx + 1}
                                  </span>
                                  <span>
                                    {item.drink
                                      ? formatDrinkDisplayName(item.drink)
                                      : 'Usunięty trunek'}
                                  </span>
                                  {item.price !== null && (
                                    <span className="gv-session__drink-price">
                                      {item.price.toLocaleString('pl-PL', {
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      zł
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ol>
                          ) : (
                            session.title &&
                            session.drink && (
                              <p className="gv-session__title">
                                {formatDrinkDisplayName(session.drink)}
                                {session.drinks[0]?.price !== null &&
                                session.drinks[0]?.price !== undefined
                                  ? ` · ${session.drinks[0].price.toLocaleString(
                                      'pl-PL',
                                      { maximumFractionDigits: 2 },
                                    )} zł`
                                  : ''}
                              </p>
                            )
                          )}

                          {session.author_username && (
                            <p className="gv-session__author">
                              Dodano przez: {session.author_username}
                            </p>
                          )}

                          <div className="gv-session__owner-actions">
                            <button
                              type="button"
                              className="gv-btn gv-btn--primary gv-btn--compact"
                              onClick={() =>
                                onOpenSession(session, details.group.name)
                              }
                            >
                              <Play size={14} aria-hidden="true" />
                              <span>Otwórz sesję</span>
                            </button>

                            {session.created_by === user.id && (
                              <>
                                <button
                                  type="button"
                                  className="gv-mini-btn"
                                  onClick={() => openEditSessionModal(session)}
                                  disabled={busyId === session.id}
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                  <span>Edytuj sesję</span>
                                </button>
                                <button
                                  type="button"
                                  className="gv-mini-btn gv-mini-btn--danger"
                                  onClick={() =>
                                    setPendingDelete({ type: 'session', session })
                                  }
                                  disabled={busyId === session.id}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                  <span>
                                    {busyId === session.id ? 'Usuwanie…' : 'Usuń'}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="gv-session__avg">
                          <span className="gv-session__avg-label">Średnia grupy</span>
                          {avgScore !== null && avgPoints10 !== null ? (
                            <>
                              <span className="gv-session__avg-num">
                                {avgScore.toLocaleString('pl-PL', {
                                  maximumFractionDigits: 1,
                                })}
                              </span>
                              <span className="gv-session__avg-sub">
                                / 100 (
                                {avgPoints10.toLocaleString('pl-PL', {
                                  maximumFractionDigits: 2,
                                })}
                                /10 · {pluralizeRatings(ratingsCount)})
                              </span>
                            </>
                          ) : (
                            <span className="gv-session__avg-empty">Brak ocen</span>
                          )}
                        </div>
                      </div>

                      {session.notes && (
                        <p className="gv-session__notes">{session.notes}</p>
                      )}

                      <div className="gv-session__ratings">
                        <div className="gv-session__ratings-head">
                          <span className="gv-session__ratings-title">
                            Oceny członków ({ratingsCount})
                          </span>
                          {session.drink && (
                            <button
                              type="button"
                              className="gv-btn gv-btn--primary gv-btn--compact"
                              onClick={() =>
                                onRateSession(session, details.group.name)
                              }
                            >
                              <Star size={15} aria-hidden="true" />
                              <span>
                                {userAlreadyRated
                                  ? 'Przejdź do oceniania'
                                  : 'Dodaj swoją ocenę'}
                              </span>
                            </button>
                          )}
                        </div>

                        {ratingsCount === 0 ? (
                          <p className="gv-session__no-ratings">
                            Nikt jeszcze nie ocenił tej degustacji. Bądź pierwszy!
                          </p>
                        ) : (
                          <ul className="gv-member-ratings">
                            {session.ratings.map((rating) => {
                              const pts10 = round(rating.normalized_score / 10, 2);
                              return (
                                <li
                                  key={rating.id}
                                  className={`gv-member-rating${
                                    rating.user_id === user.id ? ' is-mine' : ''
                                  }`}
                                >
                                  <div className="gv-member-rating__top">
                                    <span className="gv-member-rating__user">
                                      {rating.username}
                                    </span>
                                    <span className="gv-member-rating__mode">
                                      {rating.mode === 'pro' ? 'Pro' : 'Prosty'}
                                    </span>
                                  </div>
                                  <p className="gv-member-rating__score">
                                    <strong>
                                      {rating.normalized_score.toLocaleString(
                                        'pl-PL',
                                        {
                                          maximumFractionDigits: 1,
                                        },
                                      )}
                                    </strong>
                                    <span>
                                      {' '}
                                      / 100 (
                                      {pts10.toLocaleString('pl-PL', {
                                        maximumFractionDigits: 2,
                                      })}
                                      /10)
                                    </span>
                                  </p>
                                  {rating.comment && (
                                    <p className="gv-member-rating__comment">
                                      {rating.comment}
                                    </p>
                                  )}
                                  {rating.user_id === user.id && (
                                    <div className="gv-member-rating__actions">
                                      {session.drink && (
                                        <button
                                          type="button"
                                          className="gv-mini-btn"
                                          onClick={() =>
                                            onEditSessionRating(
                                              rating,
                                              session,
                                              details.group.name,
                                              details.group.default_mode,
                                            )
                                          }
                                          disabled={busyId === rating.id}
                                        >
                                          <Pencil size={12} aria-hidden="true" />
                                          <span>Edytuj</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="gv-mini-btn gv-mini-btn--danger"
                                        onClick={() =>
                                          setPendingDelete({
                                            type: 'rating',
                                            sessionId: session.id,
                                            rating,
                                          })
                                        }
                                        disabled={busyId === rating.id}
                                      >
                                        <Trash2 size={12} aria-hidden="true" />
                                        <span>
                                          {busyId === rating.id ? '…' : 'Usuń'}
                                        </span>
                                      </button>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}

        {/* --- Modal: Nowa / Edytuj degustację (720px, wyszukiwarka + ceny) --- */}
        {(activeModal === 'new-session' || activeModal === 'edit-session') && (
          <div className="gv-backdrop" onClick={handleBackdropClick}>
            <div
              className="gv-dialog gv-dialog--wide"
              role="dialog"
              aria-modal="true"
              aria-labelledby={`${formId}-session-title`}
            >
              <header className="gv-dialog__head">
                <div>
                  <h2 id={`${formId}-session-title`} className="gv-dialog__title">
                    {activeModal === 'edit-session'
                      ? 'Edytuj degustację'
                      : 'Nowa degustacja'}
                  </h2>
                  <p className="gv-dialog__sub">
                    Wybierz trunki z wyszukiwarki, ustaw kolejność i wspólną cenę.
                  </p>
                </div>
                <button
                  type="button"
                  className="gv-dialog__close"
                  onClick={closeModal}
                  disabled={modalSaving}
                  aria-label="Zamknij okno"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </header>

              <form className="gv-form" onSubmit={handleSubmitSession} noValidate>
                <div className="gv-session-date-row">
                  <div className="gv-field gv-field--date">
                    <label htmlFor={`${formId}-date`} className="gv-label">
                      Data degustacji
                    </label>
                    <PolishDatePicker
                      id={`${formId}-date`}
                      value={sessionDate}
                      onChange={setSessionDate}
                      disabled={modalSaving}
                    />
                  </div>

                  <button
                    type="button"
                    className="gv-btn gv-btn--secondary gv-btn--compact gv-add-new-drink-btn"
                    onClick={handleOpenAddDrinkFromSession}
                    disabled={modalSaving}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Dodaj nowy trunek do bazy</span>
                  </button>
                </div>

                {/* Wyszukiwarka trunków z filtrami kategorii */}
                <div className="gv-drink-finder">
                  <div className="gv-search-wrap">
                    <Search
                      size={16}
                      className="gv-search-icon"
                      aria-hidden="true"
                    />
                    <input
                      id={`${formId}-search`}
                      type="search"
                      className="gv-input gv-input--search"
                      placeholder="Szukaj trunku po nazwie, marce lub stylu…"
                      value={drinkSearchQuery}
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        setDrinkSearchQuery(e.target.value)
                      }
                      disabled={modalSaving}
                    />
                  </div>

                  <div
                    className="gv-finder-cats"
                    role="group"
                    aria-label="Filtruj kategorię trunków"
                  >
                    {SEARCH_CATEGORIES.map((cat) => {
                      const active = drinkSearchCategory === cat.value;
                      return (
                        <button
                          key={cat.value}
                          type="button"
                          className={`gv-finder-cat${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => setDrinkSearchCategory(cat.value)}
                          disabled={modalSaving}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="gv-finder-results" role="region" aria-label="Wyniki wyszukiwania trunków">
                    {filteredSearchDrinks.length === 0 ? (
                      <p className="gv-finder-empty">
                        Brak pasujących trunków. Zmień filtr albo dodaj nowy trunek
                        do bazy.
                      </p>
                    ) : (
                      <ul className="gv-finder-list">
                        {filteredSearchDrinks.slice(0, 60).map((drink) => {
                          const alreadyAdded = selectedDrinkIdSet.has(drink.id);
                          const title = formatDrinkDisplayName(drink);
                          return (
                            <li
                              key={drink.id}
                              className={`gv-finder-row${
                                alreadyAdded ? ' is-added' : ''
                              }`}
                            >
                              <div className="gv-finder-row__info">
                                <span className="gv-finder-row__title">
                                  {title}
                                </span>
                                <span className="gv-finder-row__meta">
                                  <span
                                    className={`gv-cat gv-cat--${drink.category.toLowerCase()}`}
                                  >
                                    {getCategoryLabel(drink.category)}
                                  </span>
                                  {drink.style && <span>{drink.style}</span>}
                                  {drink.abv !== null && (
                                    <span>
                                      {drink.abv.toLocaleString('pl-PL', {
                                        maximumFractionDigits: 1,
                                      })}
                                      %
                                    </span>
                                  )}
                                  {drink.price !== null && (
                                    <span>
                                      {drink.price.toLocaleString('pl-PL', {
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      zł
                                    </span>
                                  )}
                                </span>
                              </div>
                              <button
                                type="button"
                                className={`gv-finder-add-btn${
                                  alreadyAdded ? ' is-added' : ''
                                }`}
                                onClick={() => addDrinkToSessionDraft(drink)}
                                disabled={modalSaving || alreadyAdded}
                              >
                                {alreadyAdded ? (
                                  <>
                                    <Check size={14} aria-hidden="true" />
                                    <span>Dodano</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus size={14} aria-hidden="true" />
                                    <span>Dodaj</span>
                                  </>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Wybrane trunki w kolejności + cena w sesji */}
                <div className="gv-selected-drinks">
                  <div className="gv-selected-drinks__head">
                    <span className="gv-selected-drinks__label">
                      Wybrane trunki w sesji ({sessionDrinkDrafts.length})
                    </span>
                    {sessionDrinkDrafts.length >= 2 && (
                      <button
                        type="button"
                        className="gv-mini-btn"
                        onClick={handleShuffleSessionDrinks}
                        disabled={modalSaving}
                      >
                        <Shuffle size={13} aria-hidden="true" />
                        <span>Losuj kolejność</span>
                      </button>
                    )}
                  </div>

                  {sessionDrinkDrafts.length === 0 ? (
                    <p className="gv-selected-drinks__empty">
                      Kliknij „+ Dodaj” przy wybranych trunkach powyżej, aby
                      ułożyć listę degustacji.
                    </p>
                  ) : (
                    <ol className="gv-selected-drinks__list">
                      {sessionDrinkDrafts.map((draft, idx) => {
                        const drinkObj = drinksById.get(draft.drinkId);
                        const label = drinkObj
                          ? formatDrinkDisplayName(drinkObj)
                          : 'Wybrany trunek';
                        return (
                          <li
                            key={draft.drinkId}
                            className="gv-selected-drink-row"
                          >
                            <span className="gv-selected-drink-row__pos">
                              #{idx + 1}
                            </span>
                            <span className="gv-selected-drink-row__name">
                              {label}
                            </span>
                            <div className="gv-selected-drink-row__price-wrap">
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step="0.01"
                                className="gv-price-field"
                                placeholder="Cena zł"
                                aria-label={`Cena w sesji dla ${label} (zł)`}
                                value={draft.price}
                                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                  handleUpdateDraftPrice(
                                    draft.drinkId,
                                    e.target.value,
                                  )
                                }
                                disabled={modalSaving}
                              />
                              <span className="gv-price-unit" aria-hidden="true">
                                zł
                              </span>
                            </div>
                            <div className="gv-selected-drink-row__controls">
                              <button
                                type="button"
                                className="gv-order-btn"
                                onClick={() => handleMoveSessionDrink(idx, -1)}
                                disabled={modalSaving || idx === 0}
                                aria-label={`Przesuń ${label} wyżej`}
                              >
                                <ChevronUp size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="gv-order-btn"
                                onClick={() => handleMoveSessionDrink(idx, 1)}
                                disabled={
                                  modalSaving ||
                                  idx === sessionDrinkDrafts.length - 1
                                }
                                aria-label={`Przesuń ${label} niżej`}
                              >
                                <ChevronDown size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="gv-order-btn gv-order-btn--danger"
                                onClick={() =>
                                  handleRemoveSessionDrink(draft.drinkId)
                                }
                                disabled={modalSaving}
                                aria-label={`Usuń ${label} z sesji`}
                              >
                                <X size={14} aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                {modalError && (
                  <p className="gv-error" role="alert">
                    {modalError}
                  </p>
                )}

                <footer className="gv-dialog__footer">
                  <button
                    type="button"
                    className="gv-btn gv-btn--secondary"
                    onClick={closeModal}
                    disabled={modalSaving}
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    className="gv-btn gv-btn--primary"
                    disabled={modalSaving || sessionDrinkDrafts.length === 0}
                  >
                    {modalSaving
                      ? 'Zapisywanie…'
                      : activeModal === 'edit-session'
                        ? 'Zapisz zmiany'
                        : 'Rozpocznij degustację'}
                  </button>
                </footer>
              </form>
            </div>
          </div>
        )}

        {/* --- Modal: Edytuj grupę -------------------------------------------- */}
        {renderEditGroupModal()}

        <ConfirmModal
          open={pendingDelete !== null}
          title={
            pendingDelete?.type === 'session'
              ? 'Usuń sesję degustacyjną'
              : 'Usuń ocenę z sesji'
          }
          message={
            pendingDelete?.type === 'session'
              ? `Czy na pewno chcesz usunąć sesję „${
                  pendingDelete.session.title ||
                  (pendingDelete.session.drink
                    ? formatDrinkDisplayName(pendingDelete.session.drink)
                    : 'tę sesję')
                }”? Tej operacji nie można cofnąć.`
              : 'Czy na pewno chcesz usunąć swoją ocenę z tej sesji degustacyjnej?'
          }
          confirmLabel={
            pendingDelete?.type === 'session' ? 'Usuń sesję' : 'Usuń ocenę'
          }
          loading={busyId !== null}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Lista moich grup / zakładka Znajomi                                      */
  /* ------------------------------------------------------------------------ */
  return (
    <section className="gv" aria-labelledby="gv-heading">
      <div className="gv-top">
        <div className="gv-heading-group">
          <h1 id="gv-heading" className="gv-title">
            {subTab === 'groups' ? 'Grupy degustacyjne' : 'Znajomi'}
          </h1>
          <p className="gv-subtitle">
            {subTab === 'groups'
              ? 'Twórz prywatne grupy ze znajomymi, organizuj wspólne sesje i porównuj oceny.'
              : 'Wyszukuj znajomych po nicku, akceptuj zaproszenia i przeglądaj ich ostatnie oceny.'}
          </p>
        </div>

        {subTab === 'groups' && (
          <div className="gv-top-actions">
            <button
              type="button"
              className="gv-btn gv-btn--secondary"
              onClick={() => openModal('join')}
            >
              <KeyRound size={16} aria-hidden="true" />
              <span>Dołącz kodem</span>
            </button>
            <button
              type="button"
              className="gv-btn gv-btn--primary"
              onClick={() => openModal('create')}
            >
              <Plus size={18} aria-hidden="true" />
              <span>Utwórz grupę</span>
            </button>
          </div>
        )}
      </div>

      <div className="gv-subtabs" role="tablist" aria-label="Grupy i znajomi">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'groups'}
          className={`gv-subtabs__btn${subTab === 'groups' ? ' is-active' : ''}`}
          onClick={() => onChangeSubTab('groups')}
        >
          <Users size={16} aria-hidden="true" />
          <span>Grupy</span>
          <span className="gv-subtabs__count">{groups.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'friends'}
          className={`gv-subtabs__btn${subTab === 'friends' ? ' is-active' : ''}`}
          onClick={() => onChangeSubTab('friends')}
        >
          <UserPlus size={16} aria-hidden="true" />
          <span>Znajomi</span>
          {incomingFriendsCount > 0 && (
            <span
              className="gv-subtabs__badge"
              aria-label={`Oczekujące zaproszenia: ${incomingFriendsCount}`}
            >
              {incomingFriendsCount}
            </span>
          )}
        </button>
      </div>

      {subTab === 'friends' ? (
        <FriendsSection
          user={user}
          refreshKey={refreshKey}
          selectedFriendId={selectedFriendId}
          onSelectFriend={onSelectFriend}
          onSelectDrink={onSelectDrink}
          onIncomingCountChange={setIncomingFriendsCount}
        />
      ) : groupsLoading ? (
        <div className="gv-state" role="status" aria-live="polite">
          Ładowanie grup…
        </div>
      ) : groupsError ? (
        <div className="gv-state gv-state--error" role="alert">
          <p className="gv-state__text">{groupsError}</p>
          <button
            type="button"
            className="gv-btn gv-btn--secondary"
            onClick={retryGroups}
          >
            Spróbuj ponownie
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="gv-state">
          <Users size={30} className="gv-state__icon" aria-hidden="true" />
          <p className="gv-state__text">
            Nie należysz jeszcze do żadnej grupy. Utwórz nową grupę lub wpisz kod
            zaproszenia od znajomych.
          </p>
          <div className="gv-top-actions">
            <button
              type="button"
              className="gv-btn gv-btn--secondary"
              onClick={() => openModal('join')}
            >
              <KeyRound size={16} aria-hidden="true" />
              <span>Dołącz kodem</span>
            </button>
            <button
              type="button"
              className="gv-btn gv-btn--primary"
              onClick={() => openModal('create')}
            >
              <Plus size={18} aria-hidden="true" />
              <span>Utwórz grupę</span>
            </button>
          </div>
        </div>
      ) : (
        <ul className="gv-groups-grid">
          {groups.map((group) => (
            <li key={group.id} className="gv-group-item">
              <div className="gv-group-card">
                <button
                  type="button"
                  className="gv-group-card__body"
                  onClick={() => openGroup(group.id)}
                >
                  <div className="gv-group-card__top">
                    <span className="gv-pill">
                      <Users size={13} aria-hidden="true" />
                      <span>{pluralizeMembers(group.memberCount)}</span>
                    </span>
                    <code className="gv-invite-code gv-invite-code--small">
                      {group.invite_code}
                    </code>
                  </div>

                  <h2 className="gv-group-card__name">{group.name}</h2>

                  {(group.default_category || group.default_mode) && (
                    <div className="gv-group-rules-badges">
                      {group.default_category && (
                        <span className="gv-pill gv-pill--rule">
                          {getCategoryLabel(group.default_category)}
                        </span>
                      )}
                      {group.default_mode && (
                        <span className="gv-pill gv-pill--rule">
                          {getGroupModeLabel(group.default_mode)}
                        </span>
                      )}
                    </div>
                  )}

                  {group.members.length > 0 && (
                    <p className="gv-group-card__members">
                      {group.members
                        .slice(0, 4)
                        .map((m) => m.username)
                        .join(', ')}
                      {group.members.length > 4
                        ? ` +${group.members.length - 4}`
                        : ''}
                    </p>
                  )}
                </button>

                <div className="gv-group-card__footer">
                  <button
                    type="button"
                    className="gv-group-card__open"
                    onClick={() => openGroup(group.id)}
                  >
                    Otwórz grupę →
                  </button>
                  <button
                    type="button"
                    className="gv-mini-btn"
                    onClick={() => openEditGroupModal(group)}
                    aria-label={`Edytuj grupę ${group.name}`}
                  >
                    <Pencil size={13} aria-hidden="true" />
                    <span>Edytuj</span>
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* --- Modal: Edytuj grupę (również z listy grup) --------------------- */}
      {renderEditGroupModal()}

      {/* --- Modal: Utwórz grupę (z opcjonalnymi zasadami) ------------------ */}
      {activeModal === 'create' && (
        <div className="gv-backdrop" onClick={handleBackdropClick}>
          <div
            className="gv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${formId}-create-title`}
          >
            <header className="gv-dialog__head">
              <div>
                <h2 id={`${formId}-create-title`} className="gv-dialog__title">
                  Utwórz nową grupę
                </h2>
                <p className="gv-dialog__sub">
                  Wygenerujemy krótki kod zaproszenia, który wyślesz znajomym.
                </p>
              </div>
              <button
                type="button"
                className="gv-dialog__close"
                onClick={closeModal}
                disabled={modalSaving}
                aria-label="Zamknij okno"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <form className="gv-form" onSubmit={handleCreateGroup} noValidate>
              <div className="gv-field">
                <label htmlFor={`${formId}-gname`} className="gv-label">
                  Nazwa grupy *
                </label>
                <input
                  id={`${formId}-gname`}
                  type="text"
                  className="gv-input"
                  placeholder="np. Klub Whisky, Piwne Piątki"
                  maxLength={60}
                  value={newGroupName}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setNewGroupName(e.target.value)
                  }
                  disabled={modalSaving}
                  autoFocus
                  required
                />
              </div>

              {renderGroupRulesFields()}

              {modalError && (
                <p className="gv-error" role="alert">
                  {modalError}
                </p>
              )}

              <footer className="gv-dialog__footer">
                <button
                  type="button"
                  className="gv-btn gv-btn--secondary"
                  onClick={closeModal}
                  disabled={modalSaving}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  className="gv-btn gv-btn--primary"
                  disabled={modalSaving}
                >
                  {modalSaving ? 'Tworzenie…' : 'Utwórz grupę'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* --- Modal: Dołącz kodem -------------------------------------------- */}
      {activeModal === 'join' && (
        <div className="gv-backdrop" onClick={handleBackdropClick}>
          <div
            className="gv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${formId}-join-title`}
          >
            <header className="gv-dialog__head">
              <div>
                <h2 id={`${formId}-join-title`} className="gv-dialog__title">
                  Dołącz do grupy
                </h2>
                <p className="gv-dialog__sub">
                  Wpisz kod zaproszenia otrzymany od twórcy grupy.
                </p>
              </div>
              <button
                type="button"
                className="gv-dialog__close"
                onClick={closeModal}
                disabled={modalSaving}
                aria-label="Zamknij okno"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <form className="gv-form" onSubmit={handleJoinGroup} noValidate>
              <div className="gv-field">
                <label htmlFor={`${formId}-jcode`} className="gv-label">
                  Kod zaproszenia *
                </label>
                <input
                  id={`${formId}-jcode`}
                  type="text"
                  className="gv-input gv-input--code"
                  placeholder="np. 7K4P9X"
                  maxLength={16}
                  value={joinCode}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setJoinCode(e.target.value.toUpperCase())
                  }
                  disabled={modalSaving}
                  autoFocus
                  required
                />
              </div>

              {modalError && (
                <p className="gv-error" role="alert">
                  {modalError}
                </p>
              )}

              <footer className="gv-dialog__footer">
                <button
                  type="button"
                  className="gv-btn gv-btn--secondary"
                  onClick={closeModal}
                  disabled={modalSaving}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  className="gv-btn gv-btn--primary"
                  disabled={modalSaving}
                >
                  {modalSaving ? 'Dołączanie…' : 'Dołącz do grupy'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export default GroupsView;
