import { AppError } from '../../../platform/appError.ts';

export function createAdmission() {
  const active = new Map<string, { roomId: string; lurk: boolean; holders: number }>();
  function conflict(userId: string, roomId: string, lurk: boolean) {
    const current = active.get(userId);
    if (!current) return null;
    if (current.lurk !== lurk || (lurk && current.roomId !== roomId)) return 'INVALID_STATE';
    return current.roomId !== roomId ? 'ALREADY_SEATED' : null;
  }

  function claim(userId: string, roomId: string, lurk: boolean) {
    const denial = conflict(userId, roomId, lurk);
    if (denial) throw admissionError(denial);
    const current = active.get(userId) ?? { roomId, lurk, holders: 0 };
    current.holders++;
    active.set(userId, current);
    return () => {
      if (--current.holders === 0) active.delete(userId);
    };
  }
  return Object.assign(claim, { conflict });
}

export function admissionError(code: 'INVALID_STATE' | 'ALREADY_SEATED') {
  return new AppError(code, 'Leave your current room and role before joining another.', 409);
}
