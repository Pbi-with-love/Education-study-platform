import React from 'react';
import { Button } from '../../../components/ui/button';

interface PagerProps {
  page: number;
  hasNext: boolean;
  onPageChange: (page: number) => void;
}

export const Pager: React.FC<PagerProps> = ({ page, hasNext, onPageChange }) => {
  if (page <= 1 && !hasNext) return null;
  return (
    <div className="flex items-center justify-between gap-3 mt-4">
      {page > 1 ? (
        <Button type="button" variant="secondary" onClick={() => onPageChange(page - 1)}>
          Previous
        </Button>
      ) : (
        <span />
      )}
      <span className="text-sm text-fg-muted">Page {page}</span>
      {hasNext ? (
        <Button type="button" variant="secondary" onClick={() => onPageChange(page + 1)}>
          Next
        </Button>
      ) : (
        <span />
      )}
    </div>
  );
};
