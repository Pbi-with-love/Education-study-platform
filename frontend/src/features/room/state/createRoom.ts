import type { CreateRoomPayload } from '@nexus/contracts';

export type CreateRoomValues = {
  title: string;
  topic: string;
  description: string;
  difficultyLevel?: 'beginner' | 'intermediate' | 'advanced';
  roomType?: 'focus' | 'discussion' | 'chill';
  visibility?: 'public' | 'private';
  maxCapacity?: number | string;
};

export type CreateRoomErrors = Partial<Record<
  'title' | 'topic' | 'description' | 'difficultyLevel' | 'roomType' | 'visibility' | 'maxCapacity',
  string
>>;

export const initialCreateRoom: CreateRoomValues = {
  title: '',
  topic: '',
  description: '',
  difficultyLevel: 'intermediate',
  roomType: 'focus',
  visibility: 'public',
  maxCapacity: 10,
};

export function validateCreateRoom(values: CreateRoomValues): CreateRoomErrors {
  const errors: CreateRoomErrors = {};
  if (!values.title.trim()) errors.title = 'Please add a room title.';
  if (values.topic.length > 100) errors.topic = 'Keep the topic to 100 characters.';

  const capacity =
    typeof values.maxCapacity === 'number'
      ? values.maxCapacity
      : values.maxCapacity === '' || values.maxCapacity === undefined
        ? NaN
        : Number(values.maxCapacity);
  if (
    values.maxCapacity === '' ||
    !Number.isInteger(capacity) ||
    capacity < 2 ||
    capacity > 20
  ) {
    errors.maxCapacity = 'Choose a number from 2 to 20.';
  }
  return errors;
}

export function toCreatePayload(values: CreateRoomValues): CreateRoomPayload {
  const maxCapacity =
    typeof values.maxCapacity === 'number'
      ? values.maxCapacity
      : Number(values.maxCapacity ?? 10);
  return {
    title: values.title.trim(),
    topic: values.topic,
    description: values.description,
    difficultyLevel: values.difficultyLevel ?? 'intermediate',
    roomType: values.roomType ?? 'focus',
    visibility: values.visibility ?? 'public',
    maxCapacity,
  };
}
