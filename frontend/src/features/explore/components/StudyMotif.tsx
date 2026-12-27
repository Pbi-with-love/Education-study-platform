import React from 'react';
import { cn } from '../../../lib/utils';

export type StudyMotifVariant = 'focus' | 'discussion' | 'chill' | 'neutral' | 'topic';

interface StudyMotifProps {
  variant: StudyMotifVariant;
  className?: string;
}

const MOTIF_PATHS: Record<StudyMotifVariant, React.ReactNode> = {
  focus: (
    <>
      <path d="M5 3.5h6l1.5 4h-9l1.5-4Z" />
      <path d="M8 7.5v5.5M5 13h6" />
      <path d="M4.5 9.5 3.5 11M11.5 9.5l1 1.5" />
    </>
  ),
  discussion: (
    <>
      <path d="M6.5 3.5h6A1.5 1.5 0 0 1 14 5v4a1.5 1.5 0 0 1-1.5 1.5H11L9.5 12v-1.5h-3" />
      <path d="M3.5 5.5H9A1.5 1.5 0 0 1 10.5 7v3.5A1.5 1.5 0 0 1 9 12H6l-2 1.5V12H3.5A1.5 1.5 0 0 1 2 10.5V7a1.5 1.5 0 0 1 1.5-1.5Z" />
    </>
  ),
  chill: (
    <>
      <path d="M3 7.5h7.5V10A3.5 3.5 0 0 1 7 13.5H6.5A3.5 3.5 0 0 1 3 10V7.5Z" />
      <path d="M10.5 8.5h1.25a1.5 1.5 0 0 1 0 3h-1.45" />
      <path d="M5.25 5.5c0-.75.75-1 .75-1.75M8 5.5c0-.75.75-1 .75-1.75" />
    </>
  ),
  neutral: (
    <>
      <path d="M2.5 4.25A1.75 1.75 0 0 1 4.25 2.5H8V13H4.25A1.75 1.75 0 0 0 2.5 14V4.25Z" />
      <path d="M13.5 4.25A1.75 1.75 0 0 0 11.75 2.5H8V13h3.75a1.75 1.75 0 0 1 1.75 1V4.25Z" />
    </>
  ),
  topic: (
    <>
      <path d="M2.5 4.5h3l1-1.5h7v9.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-8Z" />
      <path d="M5 8h6M5 10.5h4" />
    </>
  ),
};

export const StudyMotif: React.FC<StudyMotifProps> = ({ variant, className }) => {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-motif={variant}
      className={cn('shrink-0', className)}
    >
      {MOTIF_PATHS[variant]}
    </svg>
  );
};
