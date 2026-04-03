import * as roomService from '../services/roomService.js';

export async function getLobby(req, res, next) {
  try {
    const result = await roomService.getRoomLobby(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function createRoom(req, res, next) {
  try {
    const result = await roomService.createRoom(req.user.id, {
      ...req.body,
      userDisplayName: req.user.display_name,
      userUsername: req.user.username,
    });
    res.status(201).json(result);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ ok: false, message: e.message });
    next(e);
  }
}

export async function joinRoom(req, res, next) {
  try {
    const result = await roomService.joinRoomById(req.user.id, req.params.roomId);
    res.json(result);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ ok: false, message: e.message });
    next(e);
  }
}

export async function leaveRoom(req, res, next) {
  try {
    const { sessionId } = req.body || {};
    const result = await roomService.leaveRoomById(req.user.id, req.params.roomId, sessionId);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function closeRoom(req, res, next) {
  try {
    const result = await roomService.closeRoomById(req.user.id, req.params.roomId);
    res.json(result);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ ok: false, message: e.message });
    if (e.status === 403) return res.status(403).json({ ok: false, message: e.message });
    next(e);
  }
}

export async function getKnowledgeFeed(req, res, next) {
  try {
    const result = await roomService.getKnowledgeFeed();
    res.json(result);
  } catch (e) {
    next(e);
  }
}
