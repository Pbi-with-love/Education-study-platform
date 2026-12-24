import React from 'react';
import { Zap } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';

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
        <Zap size={18} className="fill-white" aria-hidden="true" />
      </div>
      <span className="font-display font-bold text-xl tracking-tighter">NEXUS</span>
    </div>

    <div className="flex items-center gap-2 sm:gap-4">
      {currentUser ? (
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={onLogout}
            className="h-auto min-h-11 px-5 py-2.5 rounded-full font-bold text-sm cursor-pointer"
          >
            Logout
          </Button>
          <Button
            type="button"
            onClick={onStart}
            className="h-auto min-h-11 px-6 py-2.5 bg-[#5555E6] text-white rounded-full hover:bg-[#4747D6] font-bold text-sm cursor-pointer"
          >
            Enter App
          </Button>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={onOpenLogin}
            className="h-auto min-h-11 px-5 py-2.5 rounded-full font-bold text-sm cursor-pointer"
          >
            Login
          </Button>
          <Button
            type="button"
            onClick={onOpenLogin}
            className="h-auto min-h-11 px-6 py-2.5 bg-[#5555E6] text-white rounded-full hover:bg-[#4747D6] font-bold text-sm cursor-pointer"
          >
            Join Now
          </Button>
        </>
      )}
    </div>
  </nav>
);

export default LandingNav;
