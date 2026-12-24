import type { AdminHandle, AdminReportsQuery, AdminRoomsQuery, AdminUsersQuery, SystemRole } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { transactional, type Database, type Pool } from '../../platform/db.ts';
import { accountByEmail, countAdmins, findUsers, lockAdmins, setSystemRole, systemRole, type Identity } from '../identity/index.ts';
import { adminReports, handleReport, reportForUpdate, reportsAbout, type Rooms } from '../rooms/index.ts';
import { contentStates, type Discussion } from '../discussion/index.ts';
import { adminDenial, type Command } from './policy.ts';
import { actions, logAction, readSnapshot } from './repository.ts';

async function requireAdmin(actor: string, command: Command, tx: Database) {
  const caller = await systemRole(actor,tx);
  if (!caller || adminDenial(command,{callerRole:caller.role})) throw new AppError('NOT_ADMIN');
}

type Change = { actor: string; id: string; role: SystemRole; reason: string } | { actor: null; email: string };
export function changeRole(pool: Pool, change: Change) {
  return transactional(pool,()=>({})).transaction(async (_,tx) => {
    await lockAdmins(tx);
    const { actor } = change;
    const role = actor === null ? 'admin' : change.role;
    const action = role === 'admin' ? 'role.grant' : 'role.revoke';
    if (actor !== null) await requireAdmin(actor,action,tx);
    const id = actor === null ? await accountByEmail(change.email,tx) : change.id;
    if (!id) throw new AppError('USER_NOT_FOUND');
    const target = await systemRole(id,tx);
    if (!target) throw new AppError('USER_NOT_FOUND');
    const denial = adminDenial(action,{callerRole:'admin',isSelf:id===actor,targetRole:target.role,
      targetStatus:target.status,activeAdmins:await countAdmins(tx)});
    if (denial === 'INVALID_STATE') throw new AppError(denial,'Only active accounts can become admins.',409);
    if (denial) throw new AppError(denial);
    if (target.role !== role) {
      await setSystemRole(id,role,tx);
      await logAction(tx,{actor,action,targetType:'user',targetUser:id,
        reason:actor === null ? 'Granted on the server' : change.reason});
    }
    return (await findUsers({id},tx))[0];
  });
}

export function createAdminService(pool: Pool, identity: Identity, rooms: Rooms, discussion: Discussion) {
  const { transaction } = transactional(pool,()=>({}));
  async function people(ids: (string|null)[], tx: Database) {
    const profiles = await identity.publicProfiles(ids.flatMap(id=>id ?? []),tx);
    return (userId: string | null) => {
      const row = userId && profiles.get(userId);
      return userId && row ? {userId,username:row.username,displayName:row.displayName,avatarUrl:row.avatarUrl} : null;
    };
  }
  async function reports(actor: string, query: AdminReportsQuery | {id: string}, tx: Database) {
    const rows = await adminReports(actor,query,tx);
    if (!rows) throw new AppError('REPORT_NOT_FOUND');
    const page = rows.slice(0,20);
    const person = await people(page.flatMap(r=>[r.subject,r.handler]),tx);
    const states = await contentStates(page,tx);
    return { reports:page.map(({subject,handler,...report}) => ({
      ...report,reportedUser:person(subject),handledBy:person(handler),
      contentState: report.targetType === 'user' ? null : states.get(report.targetType+report.targetId) ?? 'gone',
    })), hasMore:rows.length>20 };
  }

  async function act(actor: string, id: string, input: AdminHandle | {hidden:boolean;reason:string}) {
    const {report,after} = await transaction(async (_,tx) => {
      const action = 'hidden' in input ? (input.hidden ? 'content.hide' : 'content.restore')
        : (input.status === 'resolved' ? 'report.resolve' : 'report.dismiss');
      await requireAdmin(actor,action,tx);
      const row = await reportForUpdate(actor,id,tx);
      if (!row) throw new AppError('REPORT_NOT_FOUND');
      const denial = adminDenial(action,{callerRole:'admin',isSelf:row.isSelf});
      if (denial) throw new AppError(denial);
      let after;
      if ('hidden' in input) {
        if (row.targetType === 'user') throw new AppError('INVALID_INPUT');
        const text = {roomId:row.roomId,type:row.targetType,id:row.targetId};
        after = await (input.hidden ? discussion.hideContent : discussion.restoreContent)(text,tx);
        if (after) await logAction(tx,{actor,action,reportId:id,targetType:row.targetType,targetId:row.targetId,reason:input.reason});
      } else {
        if (row.status !== 'open') throw new AppError('REPORT_HANDLED');
        await handleReport(actor,id,input,tx);
        await logAction(tx,{actor,action,reportId:id,targetType:'report',targetId:id,reason:input.note});
      }
      return {report:(await reports(actor,{id},tx)).reports[0],after};
    });
    after?.();
    return {report};
  }

  return {
    act,
    reports: (actor: string, query: AdminReportsQuery) => transaction(async (_,tx)=>{
      await readSnapshot(tx);
      return reports(actor,query,tx);
    }),
    users: (query: AdminUsersQuery) => transaction(async (_,tx)=>({users:await findUsers(query,tx)})),
    rooms: (query: AdminRoomsQuery) => transaction((_,tx)=>rooms.allRooms(query,tx)),
    role: async (actor: string,id: string,input: {role:SystemRole;reason:string}) =>
      ({user:await changeRole(pool,{actor,id,...input})}),
    actions: (actor: string,before?: string) => transaction(async (_,tx)=>{
      await readSnapshot(tx);
      const rows = await actions(tx,await reportsAbout(actor,tx),before);
      const person = await people(rows.flatMap(r=>[r.actor,r.targetUser]),tx);
      return {actions:rows.slice(0,50).map(r=>({...r,actor:person(r.actor),targetUser:person(r.targetUser)})),hasMore:rows.length>50};
    }),
    async close(actor: string,id: string,reason: string) {
      const after = await transaction(async (_,tx)=>{
        await requireAdmin(actor,'room.close',tx);
        const announce = await rooms.closeByAdmin(id,tx);
        await logAction(tx,{actor,action:'room.close',targetType:'room',targetId:id,reason});
        return announce;
      });
      after();
    },
  };
}
export type AdminService = ReturnType<typeof createAdminService>;
