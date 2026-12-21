import React from 'react';
import type { FormEvent, RefObject } from 'react';
import { BrainCircuit, Lock, Send } from 'lucide-react';
import type { AiPrivateMessage, AuthUser } from '../../../types/api';
import { PRIVATE_AI_SUGGESTIONS } from '../constants';
import { formatTime } from '../format';

interface PrivateAiPanelProps {
  visible: boolean;
  currentUser: AuthUser;
  messages: AiPrivateMessage[];
  input: string;
  onInputChange: (value: string) => void;
  onSend: (event: FormEvent) => void;
  endRef: RefObject<HTMLDivElement | null>;
}

export const PrivateAiPanel: React.FC<PrivateAiPanelProps> = ({
  visible,
  currentUser,
  messages,
  input,
  onInputChange,
  onSend,
  endRef,
}) => {
  return (
    <div className={visible ? '' : 'hidden'}>
      <div className="glass rounded-[28px] flex flex-col" style={{ height: '70vh' }}>
        <div className="p-5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full border border-teal-500/30 bg-teal-500/10 flex items-center justify-center">
              <Lock size={18} className="text-teal-400" />
            </div>
            <div>
              <p className="font-semibold text-teal-200">My AI Tutor</p>
              <p className="text-xs text-white/40">Private · Only you can see this</p>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
              <span className="text-xs text-white/40">Private</span>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center gap-4 py-8">
              <div className="w-16 h-16 rounded-full bg-teal-500/10 border border-teal-500/20 flex items-center justify-center">
                <BrainCircuit size={28} className="text-teal-400" />
              </div>
              <div>
                <p className="font-semibold text-white/70 mb-1">Your private tutor is ready</p>
                <p className="text-xs text-white/35">This conversation is only visible to you. Ask anything!</p>
              </div>
              <div className="grid grid-cols-1 gap-2 w-full max-w-xs mt-2">
                {PRIVATE_AI_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => onInputChange(suggestion)}
                    className="text-xs px-3 py-2 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-300 hover:bg-teal-500/20 transition-colors text-left"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const isAiMsg = !m.isQuestion;
              return (
                <div key={m.id} className={`flex gap-3 ${m.isQuestion ? 'flex-row-reverse' : ''}`}>
                  <div className={`w-8 h-8 rounded-full overflow-hidden shrink-0 border ${isAiMsg ? 'border-teal-500/30 bg-teal-500/10' : 'border-white/10'} flex items-center justify-center`}>
                    {isAiMsg
                      ? <BrainCircuit size={14} className="text-teal-400" />
                      : <img src={m.senderAvatarUrl || currentUser.avatarUrl || undefined} alt={m.senderName} className="w-full h-full object-cover" />}
                  </div>
                  <div className={`max-w-[80%] ${m.isQuestion ? 'text-right' : ''}`}>
                    <p className="text-[11px] text-white/35 mb-1">
                      {isAiMsg ? 'NexusAI' : 'You'} · {formatTime(m.createdAt)}
                    </p>
                    <div className={`rounded-[18px] px-4 py-3 text-sm leading-relaxed ${
                      isAiMsg
                        ? 'bg-teal-500/15 border border-teal-500/25 text-teal-50 rounded-tl-sm'
                        : 'bg-blue-500/20 text-blue-50 rounded-tr-sm'
                    }`}>
                      {m.body}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={onSend} className="p-4 border-t border-white/10 shrink-0">
          <div className="relative">
            <input
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder="Ask your private AI tutor anything..."
              className="w-full rounded-2xl bg-teal-500/5 border border-teal-500/20 py-3 pl-4 pr-12 focus:outline-none focus:border-teal-500/50 transition-all text-sm placeholder-white/25"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-teal-400 hover:bg-teal-500/10 transition-colors disabled:opacity-30"
            >
              <Send size={18} />
            </button>
          </div>
          <p className="text-[11px] text-white/25 mt-1.5 px-1">Your conversation is completely private — no one else can see it.</p>
        </form>
      </div>
    </div>
  );
};
