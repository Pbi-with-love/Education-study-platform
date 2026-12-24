import React from 'react';
import { Search, Bell, Zap, LogOut } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import type { ScreenId } from '../../types/ui';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

interface TopbarProps {
  title: string;
  currentScreen: ScreenId;
  setScreen: (screen: ScreenId) => void;
  currentUser: AuthUser | null;
  onLogout: () => void | Promise<void>;
  searchQuery?: string;
  onSearch?: (query: string) => void;
}

const Topbar: React.FC<TopbarProps> = ({
  title,
  currentScreen,
  setScreen,
  currentUser,
  onLogout,
  searchQuery = '',
  onSearch,
}) => (
  <header className="h-20 flex items-center justify-between px-4 md:px-8 glass border-b border-white/10 sticky top-0 z-40">
    <div className="flex items-center gap-3 md:gap-4">
      {currentScreen !== 'landing' && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go to Landing"
          onClick={() => setScreen('landing')}
          className="size-auto p-2 rounded-lg transition-all"
        >
          <Zap size={20} />
        </Button>
      )}
      <h1 className="text-lg md:text-xl font-display font-bold tracking-tight truncate max-w-[150px] md:max-w-none">
        {title}
      </h1>
    </div>

    <div className="flex items-center gap-2 md:gap-6">
      <div className="relative group hidden sm:block">
        <Label htmlFor="topbar-search" className="sr-only">
          Search topics or rooms
        </Label>
        <Search
          className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40 group-focus-within:text-blue-400 transition-colors"
          size={18}
        />
        <Input
          id="topbar-search"
          type="text"
          placeholder="Search topics or rooms..."
          value={searchQuery}
          onChange={(e) => onSearch && onSearch(e.target.value)}
          className="rounded-full py-2 pl-10 pr-4 w-40 md:w-64 transition-all text-sm"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onSearch && onSearch('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-white/70 transition-colors text-xs leading-none"
          >
            ✕
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          className="size-auto p-2 rounded-full text-white/60 relative"
        >
          <Bell size={20} />
          <span className="absolute top-2 right-2 w-2 h-2 bg-blue-500 rounded-full border-2 border-[#0A0A0A]"></span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Logout"
          onClick={onLogout}
          className="size-auto p-2 rounded-full text-white/50"
          title="Logout"
        >
          <LogOut size={18} />
        </Button>
        <div className="flex items-center gap-2 md:gap-3 pl-2 md:pl-4 border-l border-white/10">
          <div className="text-right hidden lg:block">
            <p className="text-sm font-medium">
              {currentUser?.displayName || currentUser?.username || 'Guest'}
            </p>
            <p className="text-xs text-fg-muted">Level {currentUser?.level || 1} Explorer</p>
          </div>
          <div className="w-8 h-8 md:w-10 md:h-10 rounded-full bg-gradient-to-br from-orange-400 to-pink-500 border-2 border-white/10 overflow-hidden">
            <img
              src={currentUser?.avatarUrl || 'https://api.dicebear.com/7.x/avataaars/svg?seed=guest'}
              alt="avatar"
            />
          </div>
        </div>
      </div>
    </div>
  </header>
);

export default Topbar;
