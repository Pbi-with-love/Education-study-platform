import type { AdminAction, SystemRole } from '@nexus/contracts';

export type Command = AdminAction['action'] | 'reports' | 'actions' | 'users' | 'rooms';
type Facts = {
  callerRole: SystemRole; isSelf?: boolean; targetRole?: SystemRole; targetStatus?: string; activeAdmins?: number;
};

export function adminDenial(command: Command, facts: Facts) {
  if (facts.callerRole !== 'admin') return 'NOT_ADMIN';
  switch (command) {
    case 'report.resolve':
    case 'report.dismiss':
    case 'content.hide':
    case 'content.restore':
      return facts.isSelf ? 'REPORT_NOT_FOUND' : null;
    case 'role.grant':
      return facts.targetStatus && facts.targetStatus !== 'active' ? 'INVALID_STATE' : null;
    case 'role.revoke':
      return facts.targetRole === 'admin' && facts.activeAdmins === 1 ? 'LAST_ADMIN' : null;
    default:
      return null;
  }
}
