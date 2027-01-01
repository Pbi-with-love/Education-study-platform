import React, { useRef } from 'react';
import { Lock } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { useStudyPlan } from '../state/useStudyPlan';
import { StudyPlanSheet } from './StudyPlanSheet';

export interface StudyPlanEntryProps {
  currentUser: AuthUser | null;
  layout?: 'inline' | 'stacked';
  externalTrigger?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ref: React.RefObject<HTMLButtonElement | null>;
  };
}

/** Compact entry button and on-demand editor sheet for the user's private study plan. */
export const StudyPlanEntry: React.FC<StudyPlanEntryProps> = ({
  currentUser,
  layout = 'inline',
  externalTrigger,
}) => {
  const plan = useStudyPlan(currentUser, externalTrigger);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  if (!currentUser) {
    return null;
  }

  const isStacked = layout === 'stacked';

  return (
    <>
      {!externalTrigger && (
        <div className={isStacked ? 'space-y-2' : 'flex items-center gap-2'}>
          <Badge variant="neutral" className={isStacked ? undefined : 'hidden sm:inline-flex'}>
            Private
          </Badge>
          <Button
            ref={triggerRef}
            type="button"
            variant="soft"
            onClick={plan.openSheet}
            aria-label="My study plan (Private)"
            title="Private study plan"
            className={isStacked ? 'w-full' : undefined}
          >
            <Lock size={16} aria-hidden="true" />
            My study plan
          </Button>
        </div>
      )}

      <StudyPlanSheet
        open={plan.isOpen}
        onOpenChange={plan.handleOpenChange}
        triggerRef={externalTrigger?.ref ?? triggerRef}
        draft={plan.draft}
        isDirty={plan.isDirty}
        isLoading={plan.isLoading}
        isLoadError={plan.isLoadError}
        loadError={plan.loadError}
        isSaving={plan.isSaving}
        isReloading={plan.isReloading}
        conflict={plan.conflict}
        saveError={plan.saveError}
        savedNotice={plan.savedNotice}
        editingId={plan.editingId}
        onEditingIdChange={plan.setEditingId}
        onRetryLoad={plan.retryLoad}
        onReloadLatest={plan.reloadLatest}
        onSave={plan.handleSave}
        onCancel={plan.closeSheet}
        onAddItem={plan.addItem}
        onApplyEdit={plan.updateItemText}
        onToggleDone={plan.toggleDone}
        onToggleCurrent={plan.toggleCurrent}
        onMove={plan.moveItem}
        onRemove={plan.removeItem}
      />
    </>
  );
};
