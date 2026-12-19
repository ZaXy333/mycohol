import { GlassWater, Trophy, User, Users, Wine, type LucideIcon } from 'lucide-react';
import '../styles/AppNav.css';

export type AppTab = 'base' | 'ranking' | 'groups' | 'profile' | 'bar';

interface NavItem {
  id: AppTab;
  label: string;
  Icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'base', label: 'Baza', Icon: Wine },
  { id: 'ranking', label: 'Ranking', Icon: Trophy },
  { id: 'bar', label: 'Barek', Icon: GlassWater },
  { id: 'groups', label: 'Grupy', Icon: Users },
  { id: 'profile', label: 'Profil', Icon: User },
];

export interface AppNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  variant: 'top' | 'bottom';
}

const AppNav = ({ activeTab, onSelectTab, variant }: AppNavProps) => (
  <nav
    className={`app-nav app-nav--${variant}`}
    aria-label={variant === 'top' ? 'Nawigacja główna' : 'Nawigacja mobilna'}
  >
    <ul className="app-nav__list">
      {NAV_ITEMS.map(({ id, label, Icon }) => {
        const isActive = activeTab === id;
        return (
          <li key={id} className="app-nav__item">
            <button
              type="button"
              className={`app-nav__btn${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
            >
              <Icon size={variant === 'bottom' ? 20 : 17} aria-hidden="true" />
              <span className="app-nav__label">{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  </nav>
);

export default AppNav;
