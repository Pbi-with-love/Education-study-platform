export interface CurrentUser {
  id: string;
  role: import('@nexus/contracts').SystemRole;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  headline: string | null;
  level: number;
}
declare global {
  namespace Express {
    interface Request {
      user: CurrentUser;
    }
  }
}
