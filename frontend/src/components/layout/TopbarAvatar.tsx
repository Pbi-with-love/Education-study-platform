import React, { useLayoutEffect, useRef, useState } from 'react';
import { User } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';

interface TopbarAvatarProps {
  user: AuthUser | null;
}

function getAvatarInitials(user: AuthUser | null): string {
  const displayName = user?.displayName?.trim();
  const username = user?.username?.trim().replace(/^@+/, '').trim();
  const source = displayName || username || '';
  if (!source) return '';

  return source
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((token) => Array.from(token)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

export const TopbarAvatar: React.FC<TopbarAvatarProps> = ({ user }) => {
  const normalizedSrc = user?.avatarUrl?.trim() || null;
  const requestKey = `${user?.id ?? 'anon'}::${normalizedSrc ?? ''}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const activeKeyRef = useRef(requestKey);

  useLayoutEffect(() => {
    activeKeyRef.current = requestKey;
  }, [requestKey]);

  const showImage = normalizedSrc !== null && failedKey !== requestKey;
  const initials = showImage ? '' : getAvatarInitials(user);

  return (
    <div
      data-slot="topbar-avatar"
      className="relative size-10 rounded-full bg-surface-3 overflow-hidden shrink-0 flex items-center justify-center after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-line"
    >
      {showImage ? (
        <img
          key={requestKey}
          src={normalizedSrc}
          alt="Account avatar"
          onError={() => {
            if (activeKeyRef.current === requestKey) {
              setFailedKey(requestKey);
            }
          }}
          className="size-full object-cover"
        />
      ) : initials ? (
        <span
          role="img"
          aria-label="Account avatar"
          data-fallback-kind="initials"
          className="size-full flex items-center justify-center text-sm font-bold leading-none text-fg select-none"
        >
          <span aria-hidden="true">{initials}</span>
        </span>
      ) : (
        <span
          role="img"
          aria-label="Account avatar"
          data-fallback-kind="neutral"
          className="size-full flex items-center justify-center text-fg-muted"
        >
          <User size={18} aria-hidden="true" />
        </span>
      )}
    </div>
  );
};
