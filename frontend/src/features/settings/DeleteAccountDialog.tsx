import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';

export interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: (password: string) => Promise<void>;
  errorFor: (error: unknown) => { field?: string; form?: string };
}

/** Confirmation dialog for permanent account deletion; keeps password only in local state. */
export function DeleteAccountDialog({
  open,
  onOpenChange,
  onDelete,
  errorFor,
}: DeleteAccountDialogProps) {
  const passwordId = useId();
  const fieldErrorId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [password, setPassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) {
      setPassword('');
      setFieldError('');
      setFormError('');
      setIsDeleting(false);
    }
  }, [open]);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && isDeleting) return;
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || isDeleting) return;

    setIsDeleting(true);
    setFieldError('');
    setFormError('');
    try {
      await onDelete(password);
      setPassword('');
      onOpenChange(false);
    } catch (error) {
      const mapped = errorFor(error);
      if (mapped.field) {
        setFieldError(mapped.field);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      }
      if (mapped.form) {
        setFormError(mapped.form);
      }
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (isDeleting) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (isDeleting) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (isDeleting) event.preventDefault();
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <DialogTitle>Delete your account?</DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close"
            disabled={isDeleting}
            onClick={() => handleOpenChange(false)}
          >
            <X size={20} aria-hidden="true" />
          </Button>
        </div>

        <div className="space-y-3 text-sm text-fg-muted max-w-prose">
          <p>Your profile, study history, goals, achievements and settings are erased.</p>
          <p>Your messages and questions stay, without your name.</p>
          <p>Your posts are erased. Your words quoted in other people's posts are gone from them.</p>
          <p>
            Questions and answers on the board stay too, without your name. Withdraw or delete them
            first if you want them gone.
          </p>
          <p>Rooms you host go to a moderator or someone in the room, or close.</p>
          <p className="font-bold text-fg">This cannot be undone.</p>
          <p>You may want to download your data first.</p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={passwordId}>Password</Label>
            <Input
              ref={inputRef}
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              disabled={isDeleting}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? fieldErrorId : undefined}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldError) setFieldError('');
              }}
            />
            {fieldError && (
              <p id={fieldErrorId} role="alert" className="text-xs text-danger">
                {fieldError}
              </p>
            )}
          </div>

          {formError && (
            <div role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">
              {formError}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isDeleting}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={!password || isDeleting}
            >
              {isDeleting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {isDeleting ? 'Deleting...' : 'Delete my account'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
