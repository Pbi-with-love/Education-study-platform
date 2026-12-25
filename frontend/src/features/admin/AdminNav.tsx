import React from 'react';
import { NavLink } from 'react-router';

const LINKS = [
  { to: '/admin', label: 'Reports' },
  { to: '/admin/people', label: 'People' },
  { to: '/admin/rooms', label: 'Rooms' },
  { to: '/admin/log', label: 'Log' },
];

export const AdminNav: React.FC = () => (
  <nav aria-label="Admin" className="mb-6 flex flex-wrap gap-1">
    {LINKS.map(({ to, label }) => (
      <NavLink
        key={to}
        to={to}
        end={to === '/admin'}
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
