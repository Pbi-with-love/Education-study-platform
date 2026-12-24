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
        className="hidden md:flex fixed left-0 top-0 h-full w-20 flex-col items-center py-8 glass border-r border-white/10 z-50"
      >
        <button
          type="button"
          aria-label="Go to Landing"
          className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center mb-12 cursor-pointer"
          onClick={() => setScreen('landing')}
        >
          <Zap className="text-white fill-white" size={24} />
        </button>

        <div className="flex-1 flex flex-col gap-8">
          {items.map((item) => (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-current={currentScreen === item.id ? 'page' : undefined}
                  onClick={() => setScreen(item.id)}
                  className={`p-3 rounded-xl transition-all duration-300 relative ${
                    currentScreen === item.id
                      ? 'bg-white/10 text-blue-400'
                      : 'text-fg-muted hover:text-white hover:bg-white/5'
                  }`}
                >
                  <item.icon size={24} />
                  <span className="sr-only">{item.label}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={16}>
                {item.label}
              </TooltipContent>
            </Tooltip>
          ))}
        </div>

        <div className="flex flex-col gap-6 mt-auto">
          <button
            type="button"
            aria-label="Settings"
            className="text-fg-muted hover:text-white transition-colors"
          >
            <Settings size={24} />
          </button>
          <button
            type="button"
            aria-label="Log out"
            onClick={onLogout}
            className="text-fg-muted hover:text-red-400 transition-colors"
          >
            <LogOut size={24} />
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 w-full h-16 glass border-t border-white/10 z-50 flex justify-around items-center px-4"
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-current={currentScreen === item.id ? 'page' : undefined}
            onClick={() => setScreen(item.id)}
            className={`p-2 rounded-xl transition-all duration-300 ${
              currentScreen === item.id ? 'text-blue-400' : 'text-fg-muted'
            }`}
          >
            <item.icon size={24} />
          </button>
        ))}
      </nav>
    </TooltipProvider>
  );
};

export default Sidebar;
