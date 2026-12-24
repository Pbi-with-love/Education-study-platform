import type { RequestHandler } from 'express';
import type { RoomService } from '../services/roomService.ts';
import { HttpError } from '../platform/httpError.ts';
export function createRoomController(
  roomService: RoomService,
  onClosed: (roomId: string, userId: string) => void,
) {
  const getLobby: RequestHandler = async (req, res, next) => {
    try {
      const result = await roomService.getRoomLobby(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const createRoom: RequestHandler = async (req, res, next) => {
    try {
      const result = await roomService.createRoom(req.user.id, {
        ...req.body,
        userDisplayName: req.user.display_name,
        userUsername: req.user.username,
      });
      res.status(201).json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 400)
        return res.status(400).json({ ok: false, message: e.message });
      next(e);
    }
  };

  const joinRoom: RequestHandler = async (req, res, next) => {
    try {
      const result = await roomService.joinRoomById(req.user.id, req.params.roomId);
      res.json(result);
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 409))
        return res.status(e.status).json({ ok: false, message: e.message });
      next(e);
    }
  };

  const leaveRoom: RequestHandler = async (req, res, next) => {
    try {
      const { sessionId } = req.body || {};
      const result = await roomService.leaveRoomById(req.user.id, req.params.roomId, sessionId);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const closeRoom: RequestHandler = async (req, res, next) => {
    try {
      const result = await roomService.closeRoomById(req.user.id, req.params.roomId);
      onClosed(result.roomId, req.user.id);
      res.json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404)
        return res.status(404).json({ ok: false, message: e.message });
      if (e instanceof HttpError && e.status === 403)
        return res.status(403).json({ ok: false, message: e.message });
      next(e);
    }
  };

  const getKnowledgeFeed: RequestHandler = async (req, res, next) => {
    try {
      const result = await roomService.getKnowledgeFeed();
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  return { getLobby, createRoom, joinRoom, leaveRoom, closeRoom, getKnowledgeFeed };
}
