import React, { useEffect, useRef } from 'react';
import { BrainCircuit } from 'lucide-react';
import { QUIZ_QUESTIONS } from '../constants';

interface QuizModalProps {
  open: boolean;
  quizSubmitted: boolean;
  quizAnswers: Record<number, number>;
  onSelectAnswer: (questionIndex: number, optionIndex: number) => void;
  onSubmit: () => void;
  onSkip: () => void;
}

export const QuizModal: React.FC<QuizModalProps> = ({
  open,
  quizSubmitted,
  quizAnswers,
  onSelectAnswer,
  onSubmit,
  onSkip,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const dialogEl = dialogRef.current;
    if (!dialogEl) return;
    const firstFocusable = dialogEl.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (firstFocusable ?? dialogEl).focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-modal-title"
        tabIndex={-1}
        className="glass rounded-[32px] p-6 md:p-8 max-w-lg w-full border border-white/10 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/20 flex items-center justify-center">
            <BrainCircuit size={18} className="text-blue-400" />
          </div>
          <div>
            <p className="text-[10px] text-blue-400 uppercase tracking-wider">Session Complete</p>
            <h3 id="quiz-modal-title" className="font-bold text-lg">Quick Post-Session Check</h3>
          </div>
        </div>

        {quizSubmitted ? (
          <div className="text-center py-6">
            <p className="text-2xl mb-2">🎯</p>
            <p className="font-semibold text-green-400">Great session! Leaving...</p>
          </div>
        ) : (
          <>
            <div className="space-y-5 mb-6">
              {QUIZ_QUESTIONS.map((q, qi) => (
                <div key={qi}>
                  <p className="text-sm font-medium mb-3 text-white/80">{q.q}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {q.options.map((opt, oi) => (
                      <button
                        key={oi}
                        type="button"
                        onClick={() => onSelectAnswer(qi, oi)}
                        className={`px-3 py-2 rounded-xl text-xs font-medium text-left transition-all border ${
                          quizAnswers[qi] === oi
                            ? 'border-blue-500/60 bg-blue-500/20 text-blue-200'
                            : 'border-white/10 bg-white/5 text-fg-muted hover:bg-white/10'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={onSubmit}
                disabled={Object.keys(quizAnswers).length < QUIZ_QUESTIONS.length}
                className="flex-1 py-3 rounded-2xl bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-50"
              >
                Submit &amp; Leave
              </button>
              <button
                type="button"
                onClick={onSkip}
                className="px-5 py-3 rounded-2xl bg-white/5 text-fg-muted hover:bg-white/10 transition-colors text-sm"
              >
                Skip
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
