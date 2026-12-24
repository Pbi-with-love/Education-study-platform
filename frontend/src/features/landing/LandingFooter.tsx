import React from 'react';
import { Zap } from 'lucide-react';

const LandingFooter: React.FC = () => (
  <footer className="py-12 px-6 md:px-12 max-w-7xl mx-auto border-t border-white/5">
    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
      <div>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
            <Zap size={18} className="fill-white" aria-hidden="true" />
          </div>
          <span className="font-display font-bold text-xl tracking-tighter">Nexus</span>
        </div>
        <p className="text-sm text-fg-muted mt-2">
          Live small-group study rooms with a shared Pomodoro timer.
        </p>
      </div>

      <p className="text-xs font-medium text-fg-subtle">© 2026 Nexus</p>
    </div>
  </footer>
);

export default LandingFooter;
