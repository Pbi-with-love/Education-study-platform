import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

export interface OnboardingCardProps {
  isSkipping: boolean;
  onChoose: () => void;
  onSkip: () => void;
}

/** Prompt card nudging users who have not set study preferences yet. */
export function OnboardingCard({ isSkipping, onChoose, onSkip }: OnboardingCardProps) {
  return (
    <section aria-label="Study preferences">
      <Card className="p-3 sm:p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4">
        <p className="text-sm text-fg max-w-prose">
          Tell us what you study and we put matching rooms first.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="soft" onClick={onChoose} disabled={isSkipping}>
            Choose topics
          </Button>
          <Button type="button" variant="ghost" onClick={onSkip} disabled={isSkipping}>
            Skip
          </Button>
        </div>
      </Card>
    </section>
  );
}
