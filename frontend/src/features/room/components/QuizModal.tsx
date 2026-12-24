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
        className="max-w-lg"
      >
        <div className="flex items-center gap-3">
          <BrainCircuit size={20} className="text-accent shrink-0" aria-hidden="true" />
          <div>
            <p className="text-xs text-fg-muted">Session Complete</p>
            <DialogTitle className="text-xl font-display font-bold text-fg">
              Quick Post-Session Check
            </DialogTitle>
          </div>
        </div>

        {quizSubmitted ? (
          <div className="text-center py-6">
            <p className="text-base font-bold text-success">Great session! Leaving...</p>
          </div>
        ) : (
          <>
            <div className="space-y-4">
              {QUIZ_QUESTIONS.map((q, qi) => (
                <div key={qi}>
                  <p className="text-sm font-bold mb-2 text-fg">{q.q}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {q.options.map((opt, oi) => (
                      <button
                        key={oi}
                        type="button"
                        aria-pressed={quizAnswers[qi] === oi}
                        onClick={() => onSelectAnswer(qi, oi)}
                        className={`min-h-11 px-3 py-2 rounded-xl text-sm text-left border ${
                          quizAnswers[qi] === oi
                            ? 'border-control bg-surface-3 text-fg font-bold hover:bg-surface-3-hover active:bg-surface-3-active'
                            : 'border-line bg-surface-2 text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1'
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
                className="flex-1"
              >
                Submit &amp; Leave
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={onSkip}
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
