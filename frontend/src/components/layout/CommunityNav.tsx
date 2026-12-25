import React from 'react';
import { NavLink } from 'react-router';

const LINKS = [
  { to: '/people', label: 'People', end: true },
  { to: '/board', label: 'Board', end: false },
  { to: '/posts', label: 'Posts', end: false },
];

export const CommunityNav: React.FC = () => (
  <nav aria-label="Community" className="mb-6 flex flex-wrap gap-1">
    {LINKS.map(({ to, label, end }) => (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) =>
          `min-h-11 px-3 inline-flex items-center rounded-xl text-sm font-bold ${
            isActive
              ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
              : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1 active:text-fg'
          }`
        }
      >
        {label}
      </NavLink>
    ))}
  </nav>
);
