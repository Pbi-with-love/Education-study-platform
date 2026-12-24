import React from 'react';
import {
  Compass,
  LayoutDashboard,
  User,
  BookOpen,
  Settings,
  LogOut,
  Zap,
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
}

interface NavItem {
  id: ScreenId;
  icon: LucideIcon;
  label: string;
}

const items: NavItem[] = [
  { id: 'explore', icon: Compass, label: 'Explore' },
  { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { id: 'profile', icon: User, label: 'Profile' },
  { id: 'study', icon: BookOpen, label: 'Study Room' },
];

const Sidebar: React.FC<SidebarProps> = ({ currentScreen, setScreen, onLogout }) => {
  return (
    <TooltipProvider delayDuration={0}>
      {/* Desktop Sidebar */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex sticky top-0 h-dvh w-22 shrink-0 flex-col items-center py-6 px-2 bg-surface border-r border-line z-50"
      >
        <button
          type="button"
          aria-label="Go to Landing"
          data-gradient="mark"
          className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center mb-8 cursor-pointer"
          onClick={() => setScreen('landing')}
        >
          <Zap size={20} />
        </button>

        <div className="flex-1 flex flex-col gap-2 w-full">
          {items.map((item) => {
            const isCurrent = currentScreen === item.id;
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => setScreen(item.id)}
                    className={`min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors duration-150 ${
                      isCurrent
                        ? 'bg-surface-3 text-fg'
                        : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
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
          <button
            type="button"
            aria-label="Settings"
            className="min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-fg-muted hover:bg-surface-2 hover:text-fg transition-colors duration-150"
          >
            <Settings size={20} />
            <span className="text-xs leading-4 text-center">Settings</span>
          </button>
          <button
            type="button"
            aria-label="Log out"
            onClick={onLogout}
            className="min-h-14 w-full px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-fg-muted hover:bg-surface-2 hover:text-danger transition-colors duration-150"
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
        {items.map((item) => {
          const isCurrent = currentScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => setScreen(item.id)}
              className={`min-w-16 min-h-12 px-2 py-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors duration-150 ${
                isCurrent ? 'bg-surface-3 text-primary' : 'text-fg-muted'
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
