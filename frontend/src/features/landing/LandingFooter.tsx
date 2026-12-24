import React from 'react';
import { Zap } from 'lucide-react';

const LandingFooter: React.FC = () => (
  <footer className="border-t border-line bg-surface">
    <div className="mx-auto max-w-7xl px-4 md:px-6 lg:px-8 py-12 lg:py-16 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
      <div>
        <div className="flex items-center gap-3">
          <div
            data-gradient="mark"
            className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0"
          >
            <Zap size={20} aria-hidden="true" />
          </div>
          <span className="font-display font-bold text-xl text-fg">Nexus</span>
        </div>
        <p className="text-sm text-fg-muted mt-3">
          Live small-group study rooms with a shared Pomodoro timer.
        </p>
      </div>

      <p className="text-xs text-fg-subtle">© 2026 Nexus</p>
    </div>
  </footer>
);

export default LandingFooter;
