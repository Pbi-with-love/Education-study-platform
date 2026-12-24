export function isHost(room: { host_user_id: string } | undefined, userId: string) {
  return room?.host_user_id === userId;
}
export function isOpen(room: { status: string } | undefined) {
  return room?.status === 'active';
}
