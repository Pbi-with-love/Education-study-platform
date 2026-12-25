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
  notificationsSlot?: React.ReactNode;
}

const Topbar: React.FC<TopbarProps> = ({
  title,
  currentScreen,
  setScreen,
  currentUser,
  onLogout,
  searchQuery = '',
  onSearch,
  notificationsSlot,
}) => {
  const displayName = currentUser?.displayName || currentUser?.username || 'Guest';

  return (
    <header className="h-[var(--topbar-h)] bg-surface border-b border-line sticky top-0 z-40">
      <div className="mx-auto w-full max-w-7xl h-full px-4 md:px-6 lg:px-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {currentScreen !== 'landing' && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Go to Landing"
              title="Go to Landing"
              onClick={() => setScreen('landing')}
              className="md:hidden"
            >
              <Zap size={20} />
            </Button>
          )}
          <h1 className="text-base font-bold text-fg md:text-fg-muted leading-5">
            {title}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block relative w-44 md:w-56 lg:w-64">
            <Label htmlFor="topbar-search" className="sr-only">
              Search topics or rooms
            </Label>
            <Search
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle"
              size={16}
            />
            <Input
              id="topbar-search"
              type="text"
              maxLength={100}
              placeholder="Search topics or rooms..."
              value={searchQuery}
              onChange={(e) => onSearch && onSearch(e.target.value)}
              className={`h-11 pl-12 rounded-xl text-ellipsis md:text-sm ${searchQuery ? 'pr-12' : 'pr-4'}`}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => onSearch && onSearch('')}
                className="absolute right-0 top-1/2 -translate-y-1/2 size-11 flex items-center justify-center rounded-xl text-fg-subtle hover:bg-surface-2 hover:text-fg active:bg-surface-3"
              >
                ✕
              </button>
            )}
          </div>

          {notificationsSlot ?? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell size={20} />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Logout"
            title="Logout"
            onClick={onLogout}
            className="md:hidden"
          >
            <LogOut size={20} />
          </Button>
          <div className="hidden sm:flex items-center gap-3 pl-3 border-l border-line">
            <div className="hidden lg:block text-right max-w-44">
              <p className="text-sm font-bold text-fg truncate" title={displayName}>
                {displayName}
              </p>
              <p className="text-xs text-fg-muted truncate">
                {currentUser?.username ? `@${currentUser.username}` : ''}
              </p>
            </div>
            <div className="size-10 rounded-full bg-surface-3 border border-line overflow-hidden shrink-0">
              <img
                src={currentUser?.avatarUrl || 'https://api.dicebear.com/7.x/avataaars/svg?seed=guest'}
                alt="avatar"
                className="size-full object-cover"
              />
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Topbar;
