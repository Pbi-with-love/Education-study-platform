import { transactional, type Pool, type Database } from '../../../platform/db.ts';
import { roomMethods } from './rooms.ts';
import { hallMethods } from './hall.ts';
import { memberMethods } from './members.ts';
import { inviteMethods } from './invites.ts';
import { topicMethods } from './topics.ts';
import { reportMethods } from './reports.ts';
export type { RoomRow, LiveRooms } from './rooms.ts';
export { reportsAbout, adminReports, reportForUpdate, handleReport } from './reports.ts';

function methods(db: Database) {
  return {
    ...roomMethods(db),
    ...hallMethods(db),
    ...memberMethods(db),
    ...inviteMethods(db),
    ...topicMethods(db),
    ...reportMethods(db),
  };
}
export function createRoomRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type RoomRepository = ReturnType<typeof createRoomRepository>;
