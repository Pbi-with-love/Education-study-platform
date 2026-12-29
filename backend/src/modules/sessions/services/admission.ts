import { AppError } from '../../../platform/appError.ts';

export function createAdmission() {
  const active = new Map<string, { roomId: string; lurk: boolean; holders: number }>();
  return function claim(userId: string, roomId: string, lurk: boolean) {
    const current = active.get(userId) ?? { roomId, lurk, holders: 0 };
    if (current.roomId !== roomId || current.lurk !== lurk)
      throw new AppError('INVALID_STATE', 'Leave your current room and role before joining another.', 409);
    current.holders++;
    active.set(userId, current);
    return () => {
      if (--current.holders === 0) active.delete(userId);
    };
  };
}
