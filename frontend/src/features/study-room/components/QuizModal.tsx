import React from 'react';
import { BrainCircuit } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../components/ui/dialog';
import { QUIZ_QUESTIONS } from '../constants';

interface QuizModalProps {
  open: boolean;
  quizSubmitted: boolean;
  quizAnswers: Record<number, number>;
  onSelectAnswer: (questionIndex: number, optionIndex: number) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onSkip: () => void;
}

export const QuizModal: React.FC<QuizModalProps> = ({
  open,
  quizSubmitted,
  quizAnswers,
  onSelectAnswer,
  onSubmit,
  onCancel,
  onSkip,
}) => {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !quizSubmitted) onCancel();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (quizSubmitted) e.preventDefault();
        }}
        className="glass rounded-[32px] p-6 md:p-8 max-w-lg w-full border border-white/10 shadow-2xl gap-0"
      >
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/20 flex items-center justify-center">
            <BrainCircuit size={18} className="text-blue-400" />
          </div>
          <div>
            <p className="text-[10px] text-blue-400 uppercase tracking-wider">Session Complete</p>
            <DialogTitle className="font-bold text-lg">Quick Post-Session Check</DialogTitle>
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
                        aria-pressed={quizAnswers[qi] === oi}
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
              <Button
                type="button"
                variant="default"
                onClick={onSubmit}
                disabled={Object.keys(quizAnswers).length < QUIZ_QUESTIONS.length}
                className="flex-1 h-auto py-3 rounded-2xl text-base"
              >
                Submit &amp; Leave
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={onSkip}
                className="h-auto px-5 py-3 rounded-2xl border-0 text-fg-muted font-normal"
              >
                Skip
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
