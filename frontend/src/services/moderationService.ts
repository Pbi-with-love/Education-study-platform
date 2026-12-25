import type {
  CreateInviteResponse,
  MemberCommand,
  MemberCommandResponse,
  ReportPayload,
  ReportResponse,
  RevokeInviteResponse,
  RoomAccessResponse,
  RoomReportsResponse,
} from '@nexus/contracts';
import { http } from '../lib/http';

export function createInvite(roomId: string): Promise<CreateInviteResponse> {
  return http<CreateInviteResponse>(`/api/rooms/${encodeURIComponent(roomId)}/invites`, {
    method: 'POST',
  });
}

export function revokeInvite(inviteId: string): Promise<RevokeInviteResponse> {
  return http<RevokeInviteResponse>(`/api/invites/${encodeURIComponent(inviteId)}`, {
    method: 'DELETE',
  });
}

export function getRoomAccess(roomId: string): Promise<RoomAccessResponse> {
  return http<RoomAccessResponse>(`/api/rooms/${encodeURIComponent(roomId)}/access`);
}

export function commandMember(
  roomId: string,
  userId: string,
  command: MemberCommand,
): Promise<MemberCommandResponse> {
  return http<MemberCommandResponse>(
    `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(command),
    },
  );
}

export function getRoomReports(roomId: string): Promise<RoomReportsResponse> {
  return http<RoomReportsResponse>(`/api/rooms/${encodeURIComponent(roomId)}/reports`);
}

export function sendReport(payload: ReportPayload): Promise<ReportResponse> {
  return http<ReportResponse>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** An admin's logged entry. Here and not in adminService: the preview screen is in the main chunk. */
export function enterRoomAsAdmin(roomId: string, reason: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/admin/rooms/${encodeURIComponent(roomId)}/entry`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}
