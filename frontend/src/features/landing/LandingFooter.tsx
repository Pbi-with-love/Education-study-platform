import React from 'react';
import { Zap, Twitter, Share2 } from 'lucide-react';

const LandingFooter: React.FC = () => (
  <footer className="pt-32 pb-12 px-6 md:px-12 max-w-7xl mx-auto">
    <div className="grid grid-cols-1 md:grid-cols-12 gap-12 mb-24">
      <div className="md:col-span-5">
        <div className="flex items-center gap-2 mb-8">
          <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
            <Zap size={18} className="fill-white" />
          </div>
          <span className="font-display font-bold text-xl tracking-tighter italic">Nexus Learning</span>
        </div>
        <p className="text-fg-muted text-sm max-w-xs leading-relaxed mb-8">
          Architecture for the future of collective intelligence. We provide the tools, you provide the spark.
        </p>
        <div className="flex items-center gap-4">
          <button type="button" aria-label="Twitter" className="w-10 h-10 rounded-full glass flex items-center justify-center hover:bg-white/10 transition-all">
            <Twitter size={18} />
          </button>
          <button type="button" aria-label="Share" className="w-10 h-10 rounded-full glass flex items-center justify-center hover:bg-white/10 transition-all">
            <Share2 size={18} />
          </button>
        </div>
      </div>

      <div className="md:col-span-3">
        <h4 className="text-blue-400 font-bold text-xs uppercase tracking-widest mb-8">Ecosystem</h4>
        <ul className="space-y-4 text-sm text-fg-muted">
          <li><a href="#" className="hover:text-white transition-colors">Global Labs</a></li>
          <li><a href="#" className="hover:text-white transition-colors">Scholarships</a></li>
          <li><a href="#" className="hover:text-white transition-colors">Community Guilds</a></li>
          <li><a href="#" className="hover:text-white transition-colors">Resource Neural-Link</a></li>
        </ul>
      </div>

      <div className="md:col-span-4">
        <h4 className="text-blue-400 font-bold text-xs uppercase tracking-widest mb-8">Support</h4>
        <ul className="space-y-4 text-sm text-fg-muted">
          <li><a href="#" className="hover:text-white transition-colors">Command Center</a></li>
          <li><a href="#" className="hover:text-white transition-colors">Privacy Protocols</a></li>
          <li><a href="#" className="hover:text-white transition-colors">System Status</a></li>
          <li><a href="#" className="hover:text-white transition-colors">Contact Terminal</a></li>
        </ul>
      </div>
    </div>

    <div className="pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-6 text-[10px] font-bold text-fg-subtle uppercase tracking-widest">
      <p>© 2026 NEXUS LEARNING LTD. ALL RIGHTS RESERVED.</p>
      <div className="flex gap-8">
        <a href="#" className="hover:text-white transition-colors">Security</a>
        <a href="#" className="hover:text-white transition-colors">Legal</a>
        <a href="#" className="hover:text-white transition-colors">Cookie Policy</a>
      </div>
    </div>
  </footer>
);

export default LandingFooter;
