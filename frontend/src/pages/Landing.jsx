import React from 'react';
import { motion } from 'motion/react';
import { 
  Zap, 
  ArrowRight, 
  BrainCircuit, 
  Globe, 
  Sparkles,
  Users,
  MessageSquare,
  Play,
  Clock,
  Target,
  Trophy,
  Activity,
  Flame,
  ChevronRight,
  Instagram,
  Twitter,
  Github,
  Linkedin,
  Share2
} from 'lucide-react';

const Landing = ({ onStart, onOpenLogin, onLogout, currentUser }) => (
  <div className="min-h-screen bg-[#050505] text-white selection:bg-blue-500/30">
    {/* Navigation */}
    <nav className="fixed top-0 w-full h-20 flex items-center justify-between px-6 md:px-12 z-50 bg-black/20 backdrop-blur-md border-b border-white/5">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
          <Zap size={18} className="fill-white" />
        </div>
        <span className="font-display font-bold text-xl tracking-tighter">NEXUS</span>
      </div>
      
      <div className="hidden md:flex items-center gap-8 text-sm font-medium text-white/60">
        <a href="#" className="hover:text-white transition-colors">Explore</a>
        <a href="#" className="hover:text-white transition-colors">Study Rooms</a>
        <a href="#" className="hover:text-white transition-colors">Community</a>
      </div>

      <div className="flex items-center gap-4">
        <button className="hidden sm:flex p-2 rounded-full hover:bg-white/5 text-white/60">
          <Globe size={20} />
        </button>
        {currentUser ? (
          <>
            <button onClick={onLogout} className="px-5 py-2 border border-white/10 bg-white/5 text-white rounded-full hover:bg-white/10 transition-all font-bold text-sm">
              Logout
            </button>
            <button onClick={onStart} className="px-6 py-2 bg-[#8B8BFF] text-white rounded-full hover:bg-[#7A7AFF] transition-all font-bold text-sm">
              Enter App
            </button>
          </>
        ) : (
          <>
            <button onClick={onOpenLogin} className="px-5 py-2 border border-white/10 bg-white/5 text-white rounded-full hover:bg-white/10 transition-all font-bold text-sm">
              Login
            </button>
            <button onClick={onOpenLogin} className="px-6 py-2 bg-[#8B8BFF] text-white rounded-full hover:bg-[#7A7AFF] transition-all font-bold text-sm">
              Join Now
            </button>
          </>
        )}
      </div>
    </nav>

    {/* Hero Section */}
    <main className="relative pt-32 pb-20 px-12 flex flex-col items-center justify-center text-center min-h-screen">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-blue-500/10 rounded-full blur-[120px] -z-10 animate-pulse"></div>
      
      <motion.div 
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
        className="max-w-4xl"
      >
        <span className="px-4 py-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium tracking-widest uppercase text-blue-400 mb-8 inline-block">
          The Future of Collaborative Learning
        </span>
        <h1 className="text-7xl md:text-9xl font-display font-bold tracking-tighter leading-[0.85] mb-12">
          THE NEXUS OF <br />
          <span className="text-gradient">SHARED MIND</span>
        </h1>
        <p className="text-xl text-white/40 max-w-2xl mx-auto mb-12 leading-relaxed">
          Connect your cognitive potential to a global network of high-performance learners. 
          Real-time collaboration, AI-augmented insights, and collective growth.
        </p>
        <div className="flex items-center justify-center gap-6">
          <button onClick={currentUser ? onStart : onOpenLogin} className="group px-8 py-4 bg-white text-black rounded-full font-bold text-lg flex items-center gap-2 hover:scale-105 transition-all duration-300">
            {currentUser ? 'Enter the Nexus' : 'Login to Continue'} <ArrowRight className="group-hover:translate-x-1 transition-transform" />
          </button>
          <button onClick={onOpenLogin} className="px-8 py-4 glass rounded-full font-bold text-lg hover:bg-white/10 transition-all">
            Open Access Form
          </button>
        </div>
      </motion.div>

      {/* Floating Elements */}
      <div className="absolute top-1/4 left-10 animate-float opacity-20">
        <div className="w-32 h-32 glass rounded-3xl rotate-12 flex items-center justify-center">
          <BrainCircuit size={48} className="text-blue-400" />
        </div>
      </div>
      <div className="absolute bottom-1/4 right-10 animate-float opacity-20" style={{ animationDelay: '2s' }}>
        <div className="w-40 h-40 glass rounded-full -rotate-12 flex items-center justify-center">
          <Globe size={64} className="text-purple-400" />
        </div>
      </div>
    </main>

    {/* Section 2: Redefining */}
    <section className="py-32 px-6 md:px-12 max-w-7xl mx-auto text-center">
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="mb-20"
      >
        <h2 className="text-4xl md:text-6xl font-display font-bold mb-6">
          Redefining the <br />
          <span className="text-gradient">Learning Archetype</span>
        </h2>
        <p className="text-white/40 max-w-2xl mx-auto">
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
          <p className="text-white/60 max-w-md mb-8">
            Find your tribe in persistent study rooms. Whether it&apos;s 3 AM coding or late-night literature, there&apos;s a desk waiting for you in the cloud.
          </p>
          <div className="flex flex-wrap gap-3">
            {['Real-time presence', 'Voice clusters', 'Live whiteboards'].map(tag => (
              <span key={tag} className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold uppercase tracking-wider">
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* AI Co-pilot Card */}
        <div className="md:col-span-4 bg-[#B5B5FF] rounded-[40px] p-8 md:p-10 text-black flex flex-col justify-between group cursor-pointer hover:bg-[#A5A5FF] transition-colors">
          <div className="w-12 h-12 rounded-2xl bg-black/10 flex items-center justify-center mb-12">
             <Sparkles size={24} />
          </div>
          <div>
            <h3 className="text-2xl font-bold mb-4">AI-powered co-pilot</h3>
            <p className="text-black/60 text-sm mb-8">
              Our specialized AI monitors your study sessions, provides instant resource lookups, and summarizes complex topics in real-time.
            </p>
            <button className="flex items-center gap-2 font-bold text-sm group-hover:gap-4 transition-all">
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
            <p className="text-white/40 text-sm mb-8">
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
            <p className="text-white/40 text-sm mb-8">
              Spatial audio and persistent chat mean you&apos;re always just a whisper away from help or motivation.
            </p>
            <button className="px-6 py-3 bg-white/5 border border-white/10 rounded-xl font-bold text-sm hover:bg-white/10 transition-all">
              Browse Rooms
            </button>
          </div>
          <div className="flex-1 w-full space-y-4">
             {[
               { width: 'w-full', opacity: 'opacity-100' },
               { width: 'w-[90%]', opacity: 'opacity-60' },
               { width: 'w-[80%]', opacity: 'opacity-30' }
             ].map((room, i) => (
               <div key={i} className={`${room.width} h-12 bg-white/5 rounded-xl border border-white/5 flex items-center px-4 gap-3 ${room.opacity}`}>
                 <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                 <div className="h-2 w-24 bg-white/10 rounded-full"></div>
                 <div className="ml-auto flex -space-x-2">
                    {[1,2].map(j => (
                      <div key={j} className="w-6 h-6 rounded-full border border-black bg-white/10"></div>
                    ))}
                 </div>
               </div>
             ))}
          </div>
        </div>
      </div>
    </section>

    {/* Section 3: Stats */}
    <section className="py-32 relative overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-purple-500/5 rounded-full blur-[120px] -z-10"></div>
      
      <div className="text-center max-w-4xl mx-auto px-6">
        <div className="relative inline-block mb-12">
          <div className="w-64 h-64 md:w-80 md:h-80 rounded-full border border-white/10 flex flex-col items-center justify-center relative">
             <div className="absolute inset-4 border border-white/5 rounded-full"></div>
             <div className="absolute inset-8 border border-white/5 rounded-full"></div>
             
             <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest mb-2">System Active</span>
             <h2 className="text-6xl md:text-8xl font-display font-bold tracking-tighter">12,408</h2>
             <p className="text-xs text-white/40 mt-2">Scholars currently in Focus Flow</p>
             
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
          <p className="text-white/40 max-w-2xl mx-auto mb-12 text-sm md:text-base">
            Nexus is more than a platform; it&apos;s a living ecosystem of learners, researchers, and creators from every corner of the globe.
          </p>
          
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {[
              { label: 'Active Nodes', value: '1,240+' },
              { label: 'Knowledge Clusters', value: '850' },
              { label: 'Daily Collaborations', value: '12k+' },
              { label: 'Success Stories', value: '50k' }
            ].map((stat, i) => (
              <div key={i}>
                <p className="text-2xl md:text-4xl font-display font-bold text-blue-400 mb-2">{stat.value}</p>
                <p className="text-[10px] md:text-xs text-white/20 uppercase tracking-widest font-bold">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>

        <h3 className="text-4xl md:text-5xl font-display font-bold mb-12">Ready to transcend?</h3>
        <button onClick={currentUser ? onStart : onOpenLogin} className="px-12 py-5 bg-[#B5B5FF] text-black rounded-full font-bold text-lg hover:scale-105 transition-all shadow-2xl shadow-purple-500/20">
          {currentUser ? 'Launch Nexus Laboratory' : 'Login and Launch'}
        </button>
      </div>
    </section>

    <div className="w-full py-20 border-y border-white/5 bg-white/[0.02] overflow-hidden">
      <div className="flex gap-20 w-max animate-marquee">
        {[...Array(2)].map((_, copyIndex) => (
          <div key={copyIndex} className="flex gap-20">
            {[
              'OXFORD ACADEMY',
              'ETH ZURICH',
              'TSINGHUA UNIV',
              'STANFORD UNIVERSITY',
              'MIT RESEARCH',
            ].map((uni, i) => (
              <div
                key={i}
                className="flex items-center gap-4 text-2xl md:text-4xl font-display font-bold text-white/10 uppercase tracking-widest"
              >
                {uni}
                <span className="w-2 h-2 rounded-full bg-blue-500/30"></span>
              </div>
            ))}
          </div>
        ))}
      </div>
  </div>

    {/* Footer */}
    <footer className="pt-32 pb-12 px-6 md:px-12 max-w-7xl mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-12 mb-24">
        <div className="md:col-span-5">
          <div className="flex items-center gap-2 mb-8">
            <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
              <Zap size={18} className="fill-white" />
            </div>
            <span className="font-display font-bold text-xl tracking-tighter italic">Nexus Learning</span>
          </div>
          <p className="text-white/40 text-sm max-w-xs leading-relaxed mb-8">
            Architecture for the future of collective intelligence. We provide the tools, you provide the spark.
          </p>
          <div className="flex items-center gap-4">
            <button className="w-10 h-10 rounded-full glass flex items-center justify-center hover:bg-white/10 transition-all">
              <Twitter size={18} />
            </button>
            <button className="w-10 h-10 rounded-full glass flex items-center justify-center hover:bg-white/10 transition-all">
              <Share2 size={18} />
            </button>
          </div>
        </div>

        <div className="md:col-span-3">
          <h4 className="text-blue-400 font-bold text-xs uppercase tracking-widest mb-8">Ecosystem</h4>
          <ul className="space-y-4 text-sm text-white/40">
            <li><a href="#" className="hover:text-white transition-colors">Global Labs</a></li>
            <li><a href="#" className="hover:text-white transition-colors">Scholarships</a></li>
            <li><a href="#" className="hover:text-white transition-colors">Community Guilds</a></li>
            <li><a href="#" className="hover:text-white transition-colors">Resource Neural-Link</a></li>
          </ul>
        </div>

        <div className="md:col-span-4">
          <h4 className="text-blue-400 font-bold text-xs uppercase tracking-widest mb-8">Support</h4>
          <ul className="space-y-4 text-sm text-white/40">
            <li><a href="#" className="hover:text-white transition-colors">Command Center</a></li>
            <li><a href="#" className="hover:text-white transition-colors">Privacy Protocols</a></li>
            <li><a href="#" className="hover:text-white transition-colors">System Status</a></li>
            <li><a href="#" className="hover:text-white transition-colors">Contact Terminal</a></li>
          </ul>
        </div>
      </div>

      <div className="pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-6 text-[10px] font-bold text-white/20 uppercase tracking-widest">
        <p>© 2026 NEXUS LEARNING LTD. ALL RIGHTS RESERVED.</p>
        <div className="flex gap-8">
          <a href="#" className="hover:text-white transition-colors">Security</a>
          <a href="#" className="hover:text-white transition-colors">Legal</a>
          <a href="#" className="hover:text-white transition-colors">Cookie Policy</a>
        </div>
      </div>
    </footer>
  </div>
);

export default Landing;
