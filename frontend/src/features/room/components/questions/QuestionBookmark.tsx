import React from 'react';
import { Bookmark } from 'lucide-react';
import { Button } from '../../../../components/ui/button';

interface QuestionBookmarkProps {
  questionId: string;
  describedById: string;
  isBookmarked: boolean;
  onToggle: (questionId: string) => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}

export const QuestionBookmark: React.FC<QuestionBookmarkProps> = ({
  questionId,
  describedById,
  isBookmarked,
  onToggle,
  buttonRef,
}) => {
  return (
    <Button
      ref={buttonRef}
      type="button"
      size="icon"
      variant={isBookmarked ? 'soft' : 'ghost'}
      aria-pressed={isBookmarked}
      aria-label={isBookmarked ? 'Remove bookmark for question' : 'Bookmark question'}
      aria-describedby={describedById}
      title={isBookmarked ? 'Remove bookmark' : 'Bookmark for this session'}
      onClick={() => onToggle(questionId)}
    >
      <Bookmark
        size={16}
        aria-hidden="true"
        fill={isBookmarked ? 'currentColor' : 'none'}
      />
    </Button>
  );
};
