import express, { Router } from 'express';
import { route } from '../../../platform/http.ts';
import type { ReadNotice } from '../services/webhook.ts';

export function createMediaRoutes(readNotice: ReadNotice, checkRoom: (name: string) => void) {
  const router = Router();
  // The signature covers the exact bytes, so the body must stay unparsed.
  router.post('/webhook', express.raw({ type: 'application/webhook+json' }), route(async (req, res) => {
    const room = await readNotice(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '', req.get('Authorization'));
    if (room) checkRoom(room);
    res.json({ ok: true });
  }));
  return router;
}
