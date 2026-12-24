import React from 'react';
import type { AuthUser } from '@nexus/contracts';

interface LandingStatsProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
}

const STATS = [
  { label: 'Active Nodes', value: '1,240+' },
  { label: 'Knowledge Clusters', value: '850' },
  { label: 'Daily Collaborations', value: '12k+' },
  { label: 'Success Stories', value: '50k' },
];

const UNIVERSITIES = [
  'OXFORD ACADEMY',
  'ETH ZURICH',
  'TSINGHUA UNIV',
  'STANFORD UNIVERSITY',
  'MIT RESEARCH',
];

const LandingStats: React.FC<LandingStatsProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
}) => (
  <>
    <section className="py-32 relative overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-purple-500/5 rounded-full blur-[120px] -z-10"></div>

      <div className="text-center max-w-4xl mx-auto px-6">
        <div className="relative inline-block mb-12">
          <div className="w-64 h-64 md:w-80 md:h-80 rounded-full border border-white/10 flex flex-col items-center justify-center relative">
            <div className="absolute inset-4 border border-white/5 rounded-full"></div>
            <div className="absolute inset-8 border border-white/5 rounded-full"></div>

            <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest mb-2">System Active</span>
            <h2 className="text-6xl md:text-8xl font-display font-bold tracking-tighter">12,408</h2>
            <p className="text-xs text-fg-muted mt-2">Scholars currently in Focus Flow</p>

            <div className="flex gap-1 mt-6">
              <div className="w-1.5 h-1.5 rounded-full bg-blue-400"></div>
              <div className="w-1.5 h-1.5 rounded-full bg-blue-400"></div>
              <div className="w-1.5 h-1.5 rounded-full bg-blue-400"></div>
            </div>
          </div>
        </div>

        <div className="md:col-span-12 glass rounded-[40px] p-8 md:p-16 text-center relative overflow-hidden my-12">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-gradient-to-b from-blue-500/5 to-transparent -z-10"></div>
          <h3 className="text-3xl md:text-5xl font-display font-bold mb-6">Join the Global Collective</h3>
          <p className="text-fg-muted max-w-2xl mx-auto mb-12 text-sm md:text-base">
            Nexus is more than a platform; it&apos;s a living ecosystem of learners, researchers, and creators from every corner of the globe.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {STATS.map((stat, i) => (
              <div key={i}>
                <p className="text-2xl md:text-4xl font-display font-bold text-blue-400 mb-2">{stat.value}</p>
                <p className="text-[10px] md:text-xs text-fg-subtle uppercase tracking-widest font-bold">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>

        <h3 className="text-4xl md:text-5xl font-display font-bold mb-12">Ready to transcend?</h3>
        <button type="button" onClick={currentUser ? onStart : onOpenLogin} className="px-12 py-5 bg-[#B5B5FF] text-black rounded-full font-bold text-lg hover:scale-105 transition-all shadow-2xl shadow-purple-500/20">
          {currentUser ? 'Launch Nexus Laboratory' : 'Login and Launch'}
        </button>
      </div>
    </section>

    <div className="w-full py-20 border-y border-white/5 bg-white/[0.02] overflow-hidden">
      <div className="flex gap-20 w-max animate-marquee">
        {[...Array(2)].map((_, copyIndex) => (
          <div
            key={copyIndex}
            aria-hidden={copyIndex > 0 ? true : undefined}
            className="flex gap-20"
          >
            {UNIVERSITIES.map((uni, i) => (
              <div
                key={i}
                className="flex items-center gap-4 text-2xl md:text-4xl font-display font-bold text-fg-subtle uppercase tracking-widest"
              >
                {uni}
                <span className="w-2 h-2 rounded-full bg-blue-500/30"></span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  </>
);

export default LandingStats;
