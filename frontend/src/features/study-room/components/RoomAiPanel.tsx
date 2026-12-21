import React from 'react';
import type { FormEvent, RefObject } from 'react';
import { BrainCircuit, Lock, Send, Users } from 'lucide-react';
import type { AiRoomMessage } from '../../../types/api';
import { formatTime } from '../format';

interface RoomAiPanelProps {
  visible: boolean;
  isHost: boolean;
  messages: AiRoomMessage[];
  input: string;
  onInputChange: (value: string) => void;
  onSend: (event: FormEvent) => void;
  endRef: RefObject<HTMLDivElement | null>;
}

export const RoomAiPanel: React.FC<RoomAiPanelProps> = ({
  visible,
  isHost,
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
            <div className="w-9 h-9 rounded-full border border-purple-500/30 bg-purple-500/10 flex items-center justify-center">
              <Users size={18} className="text-purple-400" />
            </div>
            <div>
              <p className="font-semibold text-purple-200">Room AI</p>
              <p className="text-xs text-white/40">Everyone can see this conversation</p>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-xs text-white/40">Live</span>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center gap-4 py-8">
              <div className="w-16 h-16 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                <BrainCircuit size={28} className="text-purple-400" />
              </div>
              <div>
                <p className="font-semibold text-white/70 mb-1">Room AI is ready</p>
                <p className="text-xs text-white/35">
                  {isHost ? 'Ask a question below — everyone in the room will see the AI response.' : 'The host can ask NexusAI questions here. Responses are visible to everyone.'}
                </p>
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const isAiMsg = !m.isQuestion;
              return (
                <div key={m.id} className={`flex gap-3 ${m.isQuestion ? 'flex-row-reverse' : ''}`}>
                  <div className={`w-8 h-8 rounded-full overflow-hidden shrink-0 border ${isAiMsg ? 'border-purple-500/30 bg-purple-500/10' : 'border-white/10'} flex items-center justify-center`}>
                    {isAiMsg
                      ? <BrainCircuit size={14} className="text-purple-400" />
                      : <img src={m.senderAvatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.senderName}`} alt={m.senderName} className="w-full h-full object-cover" />}
                  </div>
                  <div className={`max-w-[80%] ${m.isQuestion ? 'text-right' : ''}`}>
                    <p className="text-[11px] text-white/35 mb-1">
                      {isAiMsg ? 'NexusAI' : m.senderName} · {formatTime(m.createdAt)}
                    </p>
                    <div className={`rounded-[18px] px-4 py-3 text-sm leading-relaxed ${
                      isAiMsg
                        ? 'bg-purple-500/15 border border-purple-500/25 text-purple-50 rounded-tl-sm'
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

        {isHost ? (
          <form onSubmit={onSend} className="p-4 border-t border-white/10 shrink-0">
            <div className="relative">
              <input
                value={input}
                onChange={(e) => onInputChange(e.target.value)}
                placeholder="Ask NexusAI — everyone will see the response..."
                className="w-full rounded-2xl bg-purple-500/5 border border-purple-500/20 py-3 pl-4 pr-12 focus:outline-none focus:border-purple-500/50 transition-all text-sm placeholder-white/25"
              />
              <button
                type="submit"
                disabled={!input.trim()}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-purple-400 hover:bg-purple-500/10 transition-colors disabled:opacity-30"
              >
                <Send size={18} />
              </button>
            </div>
            <p className="text-[11px] text-white/25 mt-1.5 px-1">As host, your questions and AI responses are visible to all participants.</p>
          </form>
        ) : (
          <div className="p-4 border-t border-white/10 shrink-0">
            <div className="rounded-2xl bg-white/5 border border-white/10 px-4 py-3 text-xs text-white/40 text-center flex items-center justify-center gap-2">
              <Lock size={12} />
              Only the room host can ask questions here
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
