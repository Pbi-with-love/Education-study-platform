export interface CurrentUser {
  id: string;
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
