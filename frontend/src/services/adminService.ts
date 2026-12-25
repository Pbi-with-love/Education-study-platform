// Admin code: import this only from app/AdminPages and pages/admin, or it lands in the main chunk.
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type {
  AdminAction,
  AdminReport,
  AdminRoomsQuery,
  AdminSuspension,
  AdminUser,
  Room,
} from '@nexus/contracts';
import { http } from '../lib/http';

export type ReportStatus = AdminReport['status'];
export type RoomStatus = AdminRoomsQuery['status'];
export type PeopleView = 'search' | 'admins' | 'suspended';

interface ReportsPage { ok: true; reports: AdminReport[]; hasMore: boolean }
interface ActionsPage { ok: true; actions: AdminAction[]; hasMore: boolean }
interface UsersResponse { ok: true; users: AdminUser[] }
interface RoomsPage { ok: true; rooms: Room[]; hasMore: boolean }
type ReportResponse = { ok: true; report: AdminReport };
type UserResponse = { ok: true; user: AdminUser };

const id = encodeURIComponent;
const withQuery = (path: string, params: Record<string, string | undefined>) => {
  const query = new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  ).toString();
  return query ? `${path}?${query}` : path;
};
const send = <T>(method: string, path: string, body: object) =>
  http<T>(path, { method, body: JSON.stringify(body) });

export const reportsQueryOptions = (status: ReportStatus) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'reports', status],
    queryFn: ({ pageParam }) =>
      http<ReportsPage>(withQuery('/api/admin/reports', { status, before: pageParam })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? page.reports.at(-1)?.id : undefined),
    retry: false,
  });

export const actionsQueryOptions = infiniteQueryOptions({
  queryKey: ['admin', 'actions'],
  queryFn: ({ pageParam }) => http<ActionsPage>(withQuery('/api/admin/actions', { before: pageParam })),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page) => (page.hasMore ? page.actions.at(-1)?.id : undefined),
  retry: false,
});

export const usersQueryOptions = (view: PeopleView, q: string) =>
  queryOptions({
    queryKey: ['admin', 'users', view, q],
    queryFn: () =>
      http<UsersResponse>(
        withQuery(
          '/api/admin/users',
          view === 'search' ? { q } : view === 'admins' ? { role: 'admin' } : { suspended: 'true' },
        ),
      ),
    retry: false,
  });

export const adminRoomsQueryOptions = (status: RoomStatus, q: string, page: number) =>
  queryOptions({
    queryKey: ['admin', 'rooms', status, q, page],
    queryFn: () =>
      http<RoomsPage>(
        withQuery('/api/admin/rooms', { q: q || undefined, status, page: String(page) }),
      ),
    retry: false,
  });

export const handleReport = (reportId: string, status: 'resolved' | 'dismissed', note: string) =>
  send<ReportResponse>('PATCH', `/api/admin/reports/${id(reportId)}`, { status, note });

export const setReportContent = (reportId: string, hidden: boolean, reason: string) =>
  send<ReportResponse>('PUT', `/api/admin/reports/${id(reportId)}/content`, { hidden, reason });

export const setRole = (userId: string, role: 'admin' | 'user', reason: string) =>
  send<UserResponse>('PATCH', `/api/admin/users/${id(userId)}`, { role, reason });

export const suspendUser = (userId: string, suspension: AdminSuspension) =>
  send<UserResponse>('PUT', `/api/admin/users/${id(userId)}/suspension`, suspension);

export const liftSuspension = (userId: string, reason: string) =>
  send<UserResponse>('DELETE', `/api/admin/users/${id(userId)}/suspension`, { reason });

export const closeRoomAsAdmin = (roomId: string, reason: string) =>
  send<{ ok: true }>('POST', `/api/admin/rooms/${id(roomId)}/close`, { reason });
