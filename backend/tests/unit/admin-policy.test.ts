import { test, expect } from 'vitest';
import { adminDenial } from '../../src/modules/admin/policies/policy.ts';

for (const command of ['reports','actions','users','rooms','report.resolve','report.dismiss',
  'content.hide','content.restore','room.close','role.grant','role.revoke'] as const)
  for (const callerRole of ['user','admin'] as const)
    for (const activeAdmins of [1,2])
      test(command+' by '+callerRole+' with '+activeAdmins+' admins', () => {
        for (const [isSelf,targetRole,targetStatus] of [[true,callerRole,'active'],[false,'user','active'],
          [false,'admin','active'],[false,'user','suspended']] as const) {
          const expected = callerRole === 'user' ? 'NOT_ADMIN'
            : isSelf && /^(report|content)\./.test(command) ? 'REPORT_NOT_FOUND'
            : command === 'role.grant' && targetStatus !== 'active' ? 'INVALID_STATE'
            : command === 'role.revoke' && targetRole === 'admin' && activeAdmins === 1 ? 'LAST_ADMIN' : null;
          expect(adminDenial(command,{callerRole,isSelf,targetRole,targetStatus,activeAdmins})).toBe(expected);
        }
      });
