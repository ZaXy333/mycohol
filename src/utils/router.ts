import type { AppTab } from '../components/AppNav';

export type GroupsSubTab = 'groups' | 'friends';

export interface AppRouteState {
  tab: AppTab;
  groupsSubTab: GroupsSubTab;
  groupId: string | null;
  sessionId: string | null;
  friendId: string | null;
  drinkId: string | null;
}

const VALID_TABS: ReadonlySet<string> = new Set<AppTab>([
  'base',
  'ratings',
  'ranking',
  'groups',
  'profile',
  'bar',
]);

export const parseRouteFromLocation = (
  search: string = window.location.search,
): AppRouteState => {
  const params = new URLSearchParams(search);
  const rawTab = params.get('tab');
  const hasJoin = Boolean(params.get('join')?.trim());

  const tab: AppTab =
    rawTab && VALID_TABS.has(rawTab)
      ? (rawTab as AppTab)
      : hasJoin
        ? 'groups'
        : 'base';

  const rawSub = params.get('sub');
  const groupsSubTab: GroupsSubTab = rawSub === 'friends' ? 'friends' : 'groups';

  const groupId = params.get('group')?.trim() || null;
  const sessionId = groupId ? params.get('session')?.trim() || null : null;
  const friendId =
    tab === 'groups' && groupsSubTab === 'friends'
      ? params.get('friend')?.trim() || null
      : null;
  const drinkId = params.get('drink')?.trim() || null;

  return {
    tab,
    groupsSubTab,
    groupId: tab === 'groups' ? groupId : null,
    sessionId: tab === 'groups' ? sessionId : null,
    friendId,
    drinkId,
  };
};

export const buildUrlFromRoute = (
  route: AppRouteState,
  currentSearch: string = window.location.search,
): string => {
  const current = new URLSearchParams(currentSearch);
  const next = new URLSearchParams();

  // Zachowaj parametr ?join=... jeśli jeszcze aktywny
  const join = current.get('join');
  if (join) next.set('join', join);

  if (route.tab !== 'base') {
    next.set('tab', route.tab);
  }

  if (route.tab === 'groups') {
    if (route.groupsSubTab === 'friends') {
      next.set('sub', 'friends');
      if (route.friendId) {
        next.set('friend', route.friendId);
      }
    } else if (route.groupId) {
      next.set('group', route.groupId);
      if (route.sessionId) {
        next.set('session', route.sessionId);
      }
    }
  }

  if (route.drinkId) {
    next.set('drink', route.drinkId);
  }

  const qs = next.toString();
  return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
};

export const routesEqual = (a: AppRouteState, b: AppRouteState): boolean =>
  a.tab === b.tab &&
  a.groupsSubTab === b.groupsSubTab &&
  a.groupId === b.groupId &&
  a.sessionId === b.sessionId &&
  a.friendId === b.friendId &&
  a.drinkId === b.drinkId;

export const pushRoute = (route: AppRouteState): void => {
  const targetUrl = buildUrlFromRoute(route);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (targetUrl !== currentUrl) {
    window.history.pushState(route, '', targetUrl);
  }
};

export const replaceRoute = (route: AppRouteState): void => {
  const targetUrl = buildUrlFromRoute(route);
  window.history.replaceState(route, '', targetUrl);
};
