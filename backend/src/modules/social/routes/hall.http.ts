import { Router } from 'express';
import { route } from '../../../platform/http.ts';
import type { hallReads } from '../../../platform/hallRead.ts';
import type { createFriends } from '../services/friends.ts';

export function createFriendRoutes(friends: ReturnType<typeof createFriends>, reads: ReturnType<typeof hallReads>) {
  const router = Router();
  router.get('/friends', reads.protect('friends'), route(async (req, res) =>
    res.json(await reads.verified('friends', req.user.id, () => friends(req.user.id)))));
  return router;
}
