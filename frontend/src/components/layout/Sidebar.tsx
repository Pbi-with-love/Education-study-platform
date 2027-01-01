import React from 'react';
import {
  Compass,
  LayoutDashboard,
  User,
  BookOpen,
  Bookmark,
  Settings,
  ShieldCheck,
  LogOut,
  Zap,
  Users,
  Contact,
  type LucideIcon,
} from 'lucide-react';
import type { ScreenId } from '../../types/ui';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../ui/tooltip';

interface SidebarProps {
  currentScreen: ScreenId;
  setScreen: (screen: ScreenId) => void;
  onLogout: () => void | Promise<void>;
  isAdmin?: boolean;
}

interface NavItem {
  id: ScreenId;
  icon: LucideIcon;
  label: string;
}

const mobileItems: NavItem[] = [
  { id: 'explore', icon: Compass, label: 'Explore' },
  { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { id: 'profile', icon: User, label: 'Profile' },
  { id: 'study', icon: BookOpen, label: 'Study Room' },
  { id: 'groups', icon: Users, label: 'Groups' },
];

const desktopItems: NavItem[] = [
  ...mobileItems,
  { id: 'notes', icon: Bookmark, label: 'Notes' },
  { id: 'people', icon: Contact, label: 'Community' },
];

/** Every destination of the bar, for surfaces that hide it (the 3D hall). */
export const navDestinations = (isAdmin: boolean): { id: ScreenId | 'logout'; label: string }[] => [
  ...desktopItems.map(({ id, label }) => ({ id, label })),
  ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin' }] : []),
  { id: 'settings', label: 'Settings' },
  { id: 'logout', label: 'Log out' },
];

const Sidebar: React.FC<SidebarProps> = ({ currentScreen, setScreen, onLogout, isAdmin }) => {
  return (
    <TooltipProvider delayDuration={0}>
      {/* Desktop Sidebar */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex sticky top-0 h-dvh w-22 shrink-0 flex-col items-center overflow-y-auto py-6 px-2 bg-surface border-r border-line z-50"
      >
        <button
          type="button"
          aria-label="Go to Landing"
          data-gradient="mark"
          className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center mb-8 hover:opacity-80 active:opacity-65"
          onClick={() => setScreen('landing')}
        >
          <Zap size={20} />
        </button>

        <div className="flex-1 flex flex-col gap-2 w-full">
          {desktopItems.map((item) => {
            const isCurrent = currentScreen === item.id;
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => setScreen(item.id)}
                    className={`min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 ${
                      isCurrent
                        ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
                        : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1 active:text-fg'
                    }`}
                  >
                    <item.icon size={20} className={isCurrent ? 'text-primary' : undefined} />
                    <span className="text-xs leading-4 text-center">{item.label}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={16}>
                  {item.label}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 mt-auto w-full">
          {isAdmin && (
            <button
              type="button"
              aria-label="Admin"
              aria-current={currentScreen === 'admin' ? 'page' : undefined}
              onClick={() => setScreen('admin')}
              className={`min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 ${
                currentScreen === 'admin'
                  ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
                  : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1 active:text-fg'
              }`}
            >
              <ShieldCheck size={20} className={currentScreen === 'admin' ? 'text-primary' : undefined} />
              <span className="text-xs leading-4 text-center">Admin</span>
            </button>
          )}
          <button
            type="button"
            aria-label="Settings"
            aria-current={currentScreen === 'settings' ? 'page' : undefined}
            onClick={() => setScreen('settings')}
            className={`min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 ${
              currentScreen === 'settings'
                ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
                : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1 active:text-fg'
            }`}
          >
            <Settings size={20} className={currentScreen === 'settings' ? 'text-primary' : undefined} />
            <span className="text-xs leading-4 text-center">Settings</span>
          </button>
          <button
            type="button"
            aria-label="Log out"
            onClick={onLogout}
            className="min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-fg-muted hover:bg-surface-2 hover:text-danger active:bg-surface-1 active:text-danger"
          >
            <LogOut size={20} />
            <span className="text-xs leading-4 text-center">Log out</span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 w-full h-16 bg-surface border-t border-line z-50 flex justify-around items-center px-2"
      >
        {mobileItems.map((item) => {
          const isCurrent = currentScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => setScreen(item.id)}
              className={`min-w-16 min-h-12 px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-1 ${
                isCurrent
                  ? 'bg-surface-3 text-primary hover:bg-surface-3-hover active:bg-surface-3-active'
                  : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1 active:text-fg'
              }`}
            >
              <item.icon size={20} />
              <span className={`text-xs leading-4 text-center ${isCurrent ? 'text-fg' : ''}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </TooltipProvider>
  );
};

export default Sidebar;
