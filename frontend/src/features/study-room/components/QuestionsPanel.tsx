import React from 'react';
import type { FormEvent } from 'react';
import { HelpCircle } from 'lucide-react';
import type { RoomQuestion } from '../../../types/api';
import { formatTime } from '../format';

interface QuestionsPanelProps {
  visible: boolean;
  questions: RoomQuestion[];
  questionInput: string;
  onQuestionInputChange: (value: string) => void;
  isAnonymous: boolean;
  onAnonymousChange: (value: boolean) => void;
  onSubmitQuestion: (event: FormEvent) => void;
  onUpvoteQuestion: (questionId: string) => void;
}

export const QuestionsPanel: React.FC<QuestionsPanelProps> = ({
  visible,
  questions,
  questionInput,
  onQuestionInputChange,
  isAnonymous,
  onAnonymousChange,
  onSubmitQuestion,
  onUpvoteQuestion,
}) => {
  return (
    <div className={visible ? '' : 'hidden'}>
      <div className="glass rounded-[28px] p-6">
        <div className="flex items-center gap-3 mb-5">
          <HelpCircle size={18} className="text-blue-400" />
          <h4 className="font-semibold">Questions</h4>
          <span className="text-xs text-white/40">{questions.length} asked</span>
        </div>

        <div className="space-y-3 mb-5 max-h-96 overflow-y-auto">
          {questions.length === 0 && (
            <p className="text-white/35 text-sm py-4 text-center">No questions yet. Be the first to ask one!</p>
          )}
          {[...questions].sort((a, b) => b.voteCount - a.voteCount).map((q) => (
            <div key={q.id} className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4 flex items-start gap-4">
              <button
                onClick={() => onUpvoteQuestion(q.id)}
                className="shrink-0 flex flex-col items-center gap-0.5 text-xs text-white/40 hover:text-blue-300 transition-colors pt-0.5"
              >
                <span className="text-base">▲</span>
                <span className="font-semibold">{q.voteCount || 0}</span>
              </button>
              <div className="min-w-0">
                <p className="text-sm leading-relaxed">{q.body}</p>
                <p className="text-[11px] text-white/35 mt-1.5">{q.isAnonymous ? 'Anonymous' : q.senderName} · {formatTime(q.createdAt)}</p>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={onSubmitQuestion} className="space-y-3">
          <textarea
            value={questionInput}
            onChange={(e) => onQuestionInputChange(e.target.value)}
            rows={2}
            placeholder="Ask a question about the current problem..."
            className="w-full rounded-2xl bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-blue-500/50 resize-none"
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-white/45 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => onAnonymousChange(e.target.checked)}
                className="rounded"
              />
              Post anonymously
            </label>
            <button
              type="submit"
              disabled={!questionInput.trim()}
              className="px-4 py-2 rounded-xl bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 text-sm font-medium transition-colors disabled:opacity-40"
            >
              Ask
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
