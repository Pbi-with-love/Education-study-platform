import { matchPath } from 'react-router';

export const ADMIN_PATHS = ['/admin', '/admin/people', '/admin/rooms', '/admin/log'] as const;

export const isAdminPath = (pathname: string) => ADMIN_PATHS.some((path) => matchPath(path, pathname));
