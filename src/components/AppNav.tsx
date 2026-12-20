import { GlassWater, Star, Trophy, Users, Wine, type LucideIcon } from 'lucide-react';
import '../styles/AppNav.css';

export type AppTab = 'base' | 'ratings' | 'ranking' | 'bar' | 'groups' | 'profile';

interface NavItem {
  id: Exclude<AppTab, 'profile'>;
  label: string;
  mobileLabel?: string;
  Icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'base', label: 'Baza', Icon: Wine },
  { id: 'ratings', label: 'Moje oceny', mobileLabel: 'Oceny', Icon: Star },
  { id: 'bar', label: 'Barek', Icon: GlassWater },
  { id: 'ranking', label: 'Ranking', Icon: Trophy },
  { id: 'groups', label: 'Grupy', Icon: Users },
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
      {NAV_ITEMS.map(({ id, label, mobileLabel, Icon }) => {
        const isActive = activeTab === id;
        const displayLabel = variant === 'bottom' ? (mobileLabel ?? label) : label;
        return (
          <li key={id} className="app-nav__item">
            <button
              type="button"
              className={`app-nav__btn${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
            >
              <Icon size={variant === 'bottom' ? 20 : 17} aria-hidden="true" />
              <span className="app-nav__label">{displayLabel}</span>
            </button>
          </li>
        );
      })}
    </ul>
  </nav>
);

export default AppNav;
