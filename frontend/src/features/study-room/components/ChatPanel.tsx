import React from 'react';
import type { FormEvent, RefObject } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import type { ChatMessage, ReactionType } from '@nexus/contracts';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { CHAT_CONTEXTS, CHAT_REACTION_OPTIONS } from '../constants';
import { formatTime } from '../format';
import type { MobileTab, ReactionsMap } from '../types';

interface ChatPanelProps {
  activeTab: MobileTab;
  chatLocked: boolean;
  messages: ChatMessage[];
  currentUserId: string;
  reactions: ReactionsMap;
  chatContext: string;
  chatInput: string;
  onChatContextChange: (emoji: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
  onReaction: (messageId: string, reaction: ReactionType) => void;
  messagesEndRef: RefObject<HTMLDivElement | null>;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  activeTab,
  chatLocked,
  messages,
  currentUserId,
  reactions,
  chatContext,
  chatInput,
  onChatContextChange,
  onChatInputChange,
  onSendMessage,
  onReaction,
  messagesEndRef,
}) => {
  return (
    <aside className={`glass border-l border-white/10 flex flex-col min-w-0 ${activeTab === 'chat' ? 'flex' : 'hidden md:flex'}`}>
      <div className="p-5 border-b border-white/10">
        <p className="font-semibold flex items-center gap-2">
          <MessageSquare size={17} className="text-blue-400" />
          Live Chat
        </p>
        <p className="text-xs text-fg-muted mt-1">
          {chatLocked ? '🔒 Locked during PROBLEM phase' : 'Messages are live and persisted.'}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((message) => {
          const isOwn = message.senderUserId === currentUserId;

          return (
            <div key={message.id}>
              <div className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
                <div className="w-8 h-8 rounded-full overflow-hidden border border-white/10 shrink-0">
                  <img src={message.senderAvatarUrl || undefined} alt={message.senderName || ''} className="w-full h-full object-cover" />
                </div>
                <div className={`max-w-[80%] ${isOwn ? 'text-right' : ''}`}>
                  <p className="text-[11px] text-fg-subtle mb-1">{message.senderName} · {formatTime(message.createdAt)}</p>
                  <div className={`rounded-[18px] px-4 py-3 text-sm ${
                    isOwn
                      ? 'bg-blue-500/20 text-blue-50 rounded-tr-sm'
                      : 'bg-white/5 text-white/80 rounded-tl-sm'
                  }`}>
                    {message.body}
                  </div>
                </div>
              </div>

              <div className={`flex gap-1 mt-1.5 ${isOwn ? 'justify-end mr-11' : 'ml-11'}`}>
                {CHAT_REACTION_OPTIONS.map((emoji) => {
                  const msgReactions = reactions[message.id] || [];
                  const myReact = msgReactions.find((r) => r.reaction === emoji && r.userId === currentUserId);
                  const count = msgReactions.filter((r) => r.reaction === emoji).length;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => onReaction(message.id, emoji)}
                      className={`px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                        myReact ? 'bg-blue-500/20 text-blue-200' : 'bg-white/5 text-fg-subtle hover:bg-white/10'
                      }`}
                    >
                      {emoji}{count > 0 ? ` ${count}` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {messages.length > 0 && !chatLocked && (
        <div className="px-4 pt-2 border-t border-white/5">
          <button
            type="button"
            onClick={() => {
              const last = messages[messages.length - 1];
              if (last) onReaction(last.id, '❓');
            }}
            className="w-full py-2 rounded-xl bg-white/5 text-fg-muted text-xs hover:bg-white/8 hover:text-fg transition-colors"
          >
            ❓ I don&apos;t understand the last message
          </button>
        </div>
      )}

      <form onSubmit={onSendMessage} className="p-4 border-t border-white/10 space-y-2">
        {chatLocked ? (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 px-4 py-3 text-xs text-amber-300 text-center">
            🔒 Chat unlocked in DISCUSSION phase
          </div>
        ) : (
          <>
            <div className="flex gap-1">
              {CHAT_CONTEXTS.map((ctx) => (
                <button
                  key={ctx.emoji}
                  type="button"
                  aria-pressed={chatContext === ctx.emoji}
                  onClick={() => onChatContextChange(ctx.emoji)}
                  title={ctx.label}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                    chatContext === ctx.emoji
                      ? 'bg-blue-500/25 text-blue-200'
                      : 'bg-white/5 text-fg-subtle hover:text-fg-muted'
                  }`}
                >
                  {ctx.emoji} <span className="hidden sm:inline">{ctx.label}</span>
                </button>
              ))}
            </div>
            <div className="relative">
              <Label htmlFor="room-chat-input" className="sr-only">Chat message</Label>
              <Input
                id="room-chat-input"
                value={chatInput}
                onChange={(e) => onChatInputChange(e.target.value)}
                placeholder={chatContext === '💬' ? 'Send a message...' : `${chatContext} Type here...`}
                className="rounded-2xl py-3 pl-4 pr-12 text-sm"
              />
              <Button
                type="submit"
                variant="ghost"
                size="icon"
                aria-label="Send message"
                className="absolute right-2 top-1/2 -translate-y-1/2 size-auto p-2 rounded-xl text-blue-400 hover:text-blue-400 hover:bg-white/5"
              >
                <Send size={18} />
              </Button>
            </div>
          </>
        )}
      </form>
    </aside>
  );
};
