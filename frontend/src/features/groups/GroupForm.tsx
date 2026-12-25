import React, { useId, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { createGroupSchema, type CreateGroupPayload } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { adminViewText } from '../../lib/privacyTexts';
import { GROUP_COLORS, GROUP_ICONS, GroupLogo } from './GroupLogo';

const ICONS = createGroupSchema.shape.icon.options;
const COLORS = createGroupSchema.shape.color.options;

const TILE =
  'relative flex rounded-xl border border-control bg-surface-2 text-fg hover:border-fg-muted transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] has-[:checked]:bg-primary-tint has-[:checked]:border-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-offset-2';

interface GroupFormProps {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: CreateGroupPayload;
  isBusy: boolean;
  /** `changes` holds only the fields that differ from what the form opened with. */
  onSubmit: (
    values: CreateGroupPayload,
    changes: Partial<CreateGroupPayload>,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const GroupForm: React.FC<GroupFormProps> = ({ open, onClose, onAfterCloseFocus, ...body }) => (
  <Dialog
    open={open}
    onOpenChange={(next) => {
      if (!next && !body.isBusy) onClose();
    }}
  >
    <DialogContent
      aria-describedby={undefined}
      onCloseAutoFocus={(event) => {
        if (onAfterCloseFocus) {
          event.preventDefault();
          onAfterCloseFocus();
        }
      }}
    >
      <DialogTitle>{body.mode === 'create' ? 'Create a group' : 'Edit group'}</DialogTitle>
      <FormBody {...body} onClose={onClose} />
    </DialogContent>
  </Dialog>
);

// Mounted with the dialog's content, so every opening starts from `initial` and keeps it.
const FormBody: React.FC<Omit<GroupFormProps, 'open' | 'onAfterCloseFocus'>> = ({
  mode,
  initial,
  isBusy,
  onSubmit,
  onClose,
}) => {
  const [start] = useState<CreateGroupPayload>(
    () => initial ?? { name: '', icon: ICONS[0], color: COLORS[0] },
  );
  const [values, setValues] = useState(start);
  const [nameError, setNameError] = useState('');
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLInputElement | null>(null);
  const id = useId();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const name = values.name.trim();
    if (!name) {
      setNameError('Give your group a name.');
      nameRef.current?.focus();
      return;
    }
    const next = { ...values, name };
    const changes: Partial<CreateGroupPayload> = {
      ...(next.name !== start.name && { name: next.name }),
      ...(next.icon !== start.icon && { icon: next.icon }),
      ...(next.color !== start.color && { color: next.color }),
    };
    setError('');
    const result = await onSubmit(next, changes);
    if (!result.ok && result.message) setError(result.message);
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="flex items-center gap-3">
        <GroupLogo icon={values.icon} color={values.color} size="lg" />
        <span
          className={`min-w-0 break-words text-base font-bold ${values.name.trim() ? 'text-fg' : 'text-fg-subtle'}`}
        >
          {values.name.trim() || 'Group name'}
        </span>
      </div>

      <div>
        <Label htmlFor={`${id}-name`} className="mb-2">
          Name
        </Label>
        <Input
          ref={nameRef}
          id={`${id}-name`}
          value={values.name}
          maxLength={60}
          autoComplete="off"
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          onChange={(event) => {
            setNameError('');
            setValues({ ...values, name: event.target.value });
          }}
        />
        {nameError && (
          <p id={`${id}-name-error`} className="mt-2 text-sm text-danger">
            {nameError}
          </p>
        )}
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-bold text-fg">Icon: {GROUP_ICONS[values.icon].name}</legend>
        <div className="grid grid-cols-6 gap-2">
          {ICONS.map((icon) => {
            const { name, Icon } = GROUP_ICONS[icon];
            return (
              <label key={icon} title={name} className={`${TILE} h-11 items-center justify-center`}>
                <input
                  type="radio"
                  name={`${id}-icon`}
                  className="sr-only"
                  checked={values.icon === icon}
                  onChange={() => setValues({ ...values, icon })}
                />
                <Icon size={20} aria-hidden="true" />
                <span className="sr-only">{name}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-bold text-fg">
          Colour: {GROUP_COLORS[values.color].name}
        </legend>
        <div className="grid grid-cols-4 gap-2">
          {COLORS.map((color) => (
            <label key={color} className={`${TILE} h-11 items-center justify-center gap-2 px-2`}>
              <input
                type="radio"
                name={`${id}-color`}
                className="sr-only"
                checked={values.color === color}
                onChange={() => setValues({ ...values, color })}
              />
              <span
                aria-hidden="true"
                className="size-4 shrink-0 rounded-full"
                style={{ backgroundColor: GROUP_COLORS[color].ink }}
              />
              <span className="text-xs">{GROUP_COLORS[color].name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <p className="text-xs text-fg-muted max-w-prose">{adminViewText("the group's room")}</p>

      {error && (
        <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm">
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
        <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={isBusy}>
          {mode === 'create' ? (isBusy ? 'Creating...' : 'Create group') : isBusy ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </form>
  );
};
