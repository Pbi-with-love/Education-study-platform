import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Sparkles, Clock, Users } from 'lucide-react';

const LandingFeatures: React.FC = () => {
  const prefersReduced = useReducedMotion();
  return (
    <section className="py-32 px-6 md:px-12 max-w-7xl mx-auto text-center">
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={prefersReduced ? { duration: 0 } : undefined}
        className="mb-20"
      >
      <h2 className="text-4xl md:text-6xl font-display font-bold mb-6">
        Redefining the <br />
        <span className="text-gradient">Learning Archetype</span>
      </h2>
      <p className="text-fg-muted max-w-2xl mx-auto">
        Static learning is a relic of the past. Nexus Learning introduces a dynamic,
        collaborative environment designed for the modern scholar.
      </p>
    </motion.div>

    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 text-left">
      {/* Large Feature Card */}
      <div className="md:col-span-8 glass rounded-[40px] p-8 md:p-12 relative overflow-hidden group min-h-[400px] flex flex-col justify-end">
        <div className="absolute top-0 right-0 w-full h-full -z-10 opacity-20 group-hover:opacity-30 transition-opacity">
          <img src="https://images.unsplash.com/photo-1522202176988-66273c2fd55f?q=80&w=2071&auto=format&fit=crop" className="w-full h-full object-cover" alt="team" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/40 to-transparent -z-10"></div>

        <h3 className="text-3xl font-bold mb-4">Never study alone again</h3>
        <p className="text-fg-muted max-w-md mb-8">
          Find your tribe in persistent study rooms. Whether it&apos;s 3 AM coding or late-night literature, there&apos;s a desk waiting for you in the cloud.
        </p>
        <div className="flex flex-wrap gap-3">
          {['Real-time presence', 'Voice clusters', 'Live whiteboards'].map((tag) => (
            <span key={tag} className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold uppercase tracking-wider">
              {tag}
            </span>
          ))}
        </div>
      </div>

      {/* Focus Card */}
      <div className="md:col-span-4 bg-[#B5B5FF] rounded-[40px] p-8 md:p-10 text-black flex flex-col justify-between group hover:bg-[#A5A5FF] transition-colors">
        <div className="w-12 h-12 rounded-2xl bg-black/10 flex items-center justify-center mb-12">
          <Sparkles size={24} />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Focus together</h3>
          <p className="text-black/80 text-sm mb-8">
            Shared Pomodoro timers, room phases and live status keep every session on track.
          </p>
          <button type="button" className="flex items-center gap-2 font-bold text-sm group-hover:gap-4 transition-all">
            Learn more <ArrowRight size={18} />
          </button>
        </div>
      </div>

      {/* Pomodoro Card */}
      <div className="md:col-span-4 glass rounded-[40px] p-8 md:p-10 flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center mb-12">
          <Clock size={24} className="text-blue-400" />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Pomodoro Sync</h3>
          <p className="text-fg-muted text-sm mb-8">
            Align your deep work phases with thousands of others. Collective focus breeds individual success.
          </p>
          <div className="flex items-center gap-2 text-blue-400 text-xs font-bold">
            <Users size={14} /> 4.3k Active Now
          </div>
        </div>
      </div>

      {/* Study Rooms List Card */}
      <div className="md:col-span-8 glass rounded-[40px] p-8 md:p-10 flex flex-col md:flex-row gap-12 items-center">
        <div className="flex-1">
          <h3 className="text-2xl font-bold mb-4">Real-time Study Rooms</h3>
          <p className="text-fg-muted text-sm mb-8">
            Spatial audio and persistent chat mean you&apos;re always just a whisper away from help or motivation.
          </p>
          <button type="button" className="px-6 py-3 bg-white/5 border border-white/10 rounded-xl font-bold text-sm hover:bg-white/10 transition-all">
            Browse Rooms
          </button>
        </div>
        <div className="flex-1 w-full space-y-4">
          {[
            { width: 'w-full', opacity: 'opacity-100' },
            { width: 'w-[90%]', opacity: 'opacity-60' },
            { width: 'w-[80%]', opacity: 'opacity-30' },
          ].map((room, i) => (
            <div key={i} className={`${room.width} h-12 bg-white/5 rounded-xl border border-white/5 flex items-center px-4 gap-3 ${room.opacity}`}>
              <div className="w-2 h-2 rounded-full bg-blue-500"></div>
              <div className="h-2 w-24 bg-white/10 rounded-full"></div>
              <div className="ml-auto flex -space-x-2">
                {[1, 2].map((j) => (
                  <div key={j} className="w-6 h-6 rounded-full border border-black bg-white/10"></div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </section>
  );
};

export default LandingFeatures;
