import React from 'react';
import { Zap, Globe } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';

interface LandingNavProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
  onLogout: () => Promise<void> | void;
}

const LandingNav: React.FC<LandingNavProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
  onLogout,
}) => (
  <nav className="fixed top-0 w-full h-20 flex items-center justify-between px-6 md:px-12 z-50 bg-black/20 backdrop-blur-md border-b border-white/5">
    <div className="flex items-center gap-2">
      <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
        <Zap size={18} className="fill-white" />
      </div>
      <span className="font-display font-bold text-xl tracking-tighter">NEXUS</span>
    </div>

    <div className="hidden md:flex items-center gap-8 text-sm font-medium text-fg-muted">
      <a href="#" className="hover:text-white transition-colors">Explore</a>
      <a href="#" className="hover:text-white transition-colors">Study Rooms</a>
      <a href="#" className="hover:text-white transition-colors">Community</a>
    </div>

    <div className="flex items-center gap-4">
      <button
        type="button"
        aria-label="Language"
        className="hidden sm:flex p-2 rounded-full hover:bg-white/5 text-fg-muted"
      >
        <Globe size={20} />
      </button>
      {currentUser ? (
        <>
          <button type="button" onClick={onLogout} className="px-5 py-2 border border-white/10 bg-white/5 text-white rounded-full hover:bg-white/10 transition-all font-bold text-sm">
            Logout
          </button>
          <button type="button" onClick={onStart} className="px-6 py-2 bg-[#5555E6] text-white rounded-full hover:bg-[#4747D6] transition-all font-bold text-sm">
            Enter App
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={onOpenLogin} className="px-5 py-2 border border-white/10 bg-white/5 text-white rounded-full hover:bg-white/10 transition-all font-bold text-sm">
            Login
          </button>
          <button type="button" onClick={onOpenLogin} className="px-6 py-2 bg-[#5555E6] text-white rounded-full hover:bg-[#4747D6] transition-all font-bold text-sm">
            Join Now
          </button>
        </>
      )}
    </div>
  </nav>
);

export default LandingNav;
