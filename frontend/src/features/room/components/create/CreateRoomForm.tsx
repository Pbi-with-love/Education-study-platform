import { useRef, useState, type FormEvent } from 'react';
import type { CreateRoomPayload } from '@nexus/contracts';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { Textarea } from '../../../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../../components/ui/select';
import { adminViewText } from '../../../../lib/privacyTexts';
import {
  toCreatePayload,
  validateCreateRoom,
  type CreateRoomErrors,
  type CreateRoomValues,
} from '../../state/createRoom';
import { RadioRows } from '../../../chat';
import { ROOM_TYPE_LABELS } from '../../state/roomTypes';

interface CreateRoomFormProps {
  values: CreateRoomValues;
  onChange: (updater: (previous: CreateRoomValues) => CreateRoomValues) => void;
  topics: string[];
  isBusy: boolean;
  serverError: string;
  onSubmit: (payload: CreateRoomPayload) => void;
}

export function CreateRoomForm({
  values,
  onChange,
  topics,
  isBusy,
  serverError,
  onSubmit,
}: CreateRoomFormProps) {
  const [errors, setErrors] = useState<CreateRoomErrors>({});
  const difficultyLevel = values.difficultyLevel ?? 'intermediate';
  const roomType = values.roomType ?? 'focus';
  const visibility = values.visibility ?? 'public';
  const maxCapacity = values.maxCapacity ?? 10;
  const titleRef = useRef<HTMLInputElement>(null);
  const topicRef = useRef<HTMLInputElement>(null);
  const capacityRef = useRef<HTMLInputElement>(null);

  function change<K extends keyof CreateRoomValues>(key: K, value: CreateRoomValues[K]) {
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    onChange((previous) => ({ ...previous, [key]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const nextErrors = validateCreateRoom(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.title) titleRef.current?.focus();
      else if (nextErrors.topic) topicRef.current?.focus();
      else if (nextErrors.maxCapacity) capacityRef.current?.focus();
      return;
    }
    onSubmit(toCreatePayload(values));
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <Label htmlFor="lobby-room-title" className="block mb-2">Room title</Label>
        <Input
          ref={titleRef}
          id="lobby-room-title"
          value={values.title}
          maxLength={160}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? 'lobby-room-title-error' : undefined}
          onChange={(event) => change('title', event.target.value)}
          placeholder="DSA - Graph Sprint"
        />
        {errors.title && <p id="lobby-room-title-error" className="mt-1 text-sm text-danger">{errors.title}</p>}
      </div>

      <div>
        <Label htmlFor="lobby-room-topic" className="block mb-2">Topic</Label>
        <Input
          ref={topicRef}
          id="lobby-room-topic"
          value={values.topic}
          maxLength={100}
          list="lobby-room-topic-options"
          aria-invalid={Boolean(errors.topic)}
          aria-describedby={errors.topic ? 'lobby-room-topic-error' : undefined}
          onChange={(event) => change('topic', event.target.value)}
          placeholder="Algorithms"
        />
        <datalist id="lobby-room-topic-options">
          {topics.map((topic) => <option key={topic} value={topic} />)}
        </datalist>
        <p className="mt-1 text-xs text-fg-muted">Pick one or write your own.</p>
        {errors.topic && <p id="lobby-room-topic-error" className="mt-1 text-sm text-danger">{errors.topic}</p>}
      </div>

      <div>
        <Label htmlFor="lobby-room-description" className="block mb-2">Description</Label>
        <Textarea
          id="lobby-room-description"
          value={values.description}
          onChange={(event) => change('description', event.target.value)}
          rows={3}
          placeholder="Quiet focus room with live code discussion during breaks."
          className="resize-none"
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
        <div>
          <Label htmlFor="lobby-room-level" className="block mb-2">Level</Label>
          <Select
            value={difficultyLevel}
            onValueChange={(value) => change('difficultyLevel', value as CreateRoomValues['difficultyLevel'])}
          >
            <SelectTrigger id="lobby-room-level" aria-label="Level">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="beginner">Beginner</SelectItem>
              <SelectItem value="intermediate">Intermediate</SelectItem>
              <SelectItem value="advanced">Advanced</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="lobby-room-capacity" className="block mb-2">People</Label>
          <Input
            ref={capacityRef}
            id="lobby-room-capacity"
            type="number"
            inputMode="numeric"
            min={2}
            max={20}
            value={maxCapacity}
            aria-invalid={Boolean(errors.maxCapacity)}
            aria-describedby={errors.maxCapacity ? 'lobby-room-capacity-error' : undefined}
            onChange={(event) => change('maxCapacity', event.target.value)}
          />
          {errors.maxCapacity && (
            <p id="lobby-room-capacity-error" className="mt-1 text-sm text-danger">
              {errors.maxCapacity}
            </p>
          )}
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-bold mb-2">Type</legend>
        <RadioRows
          name="lobby-room-type"
          value={roomType}
          onChange={(value) => change('roomType', value as CreateRoomValues['roomType'])}
          options={[
            { value: 'focus', label: ROOM_TYPE_LABELS.focus, help: 'Study in phases. The chat opens after the Problem phase and in breaks.' },
            { value: 'discussion', label: ROOM_TYPE_LABELS.discussion, help: 'The same phases, for talking a problem through.' },
            { value: 'chill', label: ROOM_TYPE_LABELS.chill, help: 'No phases. The chat is always open.' },
          ]}
        />
      </fieldset>

      <fieldset>
        <legend className="text-sm font-bold mb-2">Who can enter</legend>
        <RadioRows
          name="lobby-room-visibility"
          value={visibility}
          onChange={(value) => change('visibility', value as CreateRoomValues['visibility'])}
          options={[
            { value: 'public', label: 'Public', help: 'Everyone can find and join it.' },
            {
              value: 'private',
              label: 'Private',
              help: (
                <>
                  <span className="block">Only people with an invite link can see and join it.</span>
                  <span className="block mt-1">{adminViewText('this room')}</span>
                </>
              ),
            },
          ]}
        />
      </fieldset>

      {serverError && (
        <div role="alert" className="flex items-start gap-2 text-sm text-danger">
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <Button
        type="submit"
        variant="default"
        size="lg"
        disabled={isBusy}
        className="w-full"
      >
        {isBusy ? 'Creating room...' : 'Create room and enter'}
      </Button>
    </form>
  );
}
