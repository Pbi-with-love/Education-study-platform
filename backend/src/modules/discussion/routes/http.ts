import { createPostSchema, updatePostSchema, postsQuerySchema, boardParamsSchema, boardPublishSchema, boardQuerySchema, boardAnswerSchema, boardAcceptSchema, socialQuerySchema } from '@nexus/contracts';
import type { createBoardService } from '../services/board.ts';
import { Router } from 'express';
import { noteConsentSchema, noteParamsSchema, notesQuerySchema, pinNoteSchema, updateNoteSchema, groupParamsSchema, groupMessageSchema, groupMessageParamsSchema, emptyBodySchema, messagesQuerySchema, roomParamsSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import type { DiscussionService } from '../services/service.ts';
import type { groupChat } from '../services/groupChat.ts';
import type { NoteService } from '../services/notes.ts';
import type { PostService } from '../services/posts.ts';
export function createRoomRoutes(service: DiscussionService) {
  const router = Router();
  router.get(
    '/knowledge-feed',
    route(async (_req, res) => res.json(await service.getKnowledgeFeed())),
  );
  router.get(
    '/:roomId/messages',
    validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => {
      const query = messagesQuerySchema.safeParse(req.query);
      if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
      res.json(await service.history(String(req.params.roomId), req.user.id, query.data.before, query.data.inviteCode));
    }),
  );
  return router;
}

function before(query: unknown) {
  const parsed = notesQuerySchema.safeParse(query);
  if (!parsed.success) throw new AppError('INVALID_INPUT');
  return parsed.data.before;
}

export function createNoteRoutes(notes: NoteService) {
  const router = Router();
  router.get('/', route(async (req, res) => res.json(await notes.mine(req.user.id, before(req.query)))));
  router.post('/', validate(pinNoteSchema), route(async (req, res) => {
    const { isNew, note } = await notes.pin(req.user.id, req.body);
    res.status(isNew ? 201 : 200).json({ ok: true, note });
  }));
  router.get('/public', route(async (req, res) => res.json(await notes.everyone(before(req.query)))));
  router.get('/about-me', route(async (req, res) => res.json(await notes.aboutMe(req.user.id))));
  router.patch('/:noteId', validate(updateNoteSchema, noteParamsSchema), route(async (req, res) =>
    res.json(await notes.update(req.user.id, String(req.params.noteId), req.body))));
  router.put('/:noteId/consent', validate(noteConsentSchema, noteParamsSchema), route(async (req, res) =>
    res.json(await notes.consent(req.user.id, String(req.params.noteId), req.body.agree, req.body.postVersion))));
  router.delete('/:noteId', validate(emptyBodySchema, noteParamsSchema), route(async (req, res) =>
    res.json(await notes.remove(req.user.id, String(req.params.noteId)))));
  return router;
}

export function createGroupRoutes(chat: ReturnType<typeof groupChat>, notes: NoteService) {
  const router = Router();
  router.get('/:groupId/notes', validate(emptyBodySchema, groupParamsSchema), route(async (req, res) =>
    res.json(await notes.ofGroup(req.user.id, String(req.params.groupId), before(req.query)))));
  const path = '/:groupId/messages';
  router.get(path,validate(emptyBodySchema,groupParamsSchema),route(async (req,res)=>{
    const query = messagesQuerySchema.pick({before:true}).safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT');
    res.json(await chat.history(req.params.groupId,req.user.id,query.data.before));
  }));
  router.post(path,validate(groupMessageSchema,groupParamsSchema),route(async (req,res)=>{
    const {message,isNew} = await chat.send(req.params.groupId,req.user.id,req.body);
    res.status(isNew?201:200).json({ok:true,message});
  }));
  router.delete(path+'/:messageId',validate(emptyBodySchema,groupMessageParamsSchema),route(async (req,res)=>{
    await chat.remove(req.params.groupId,req.user.id,req.params.messageId);
    res.json({ok:true});
  }));
  return router;
}

export function createBoardRoutes(board: ReturnType<typeof createBoardService>) {
  const router = Router();
  const question = '/questions/:id';
  const byId = validate(emptyBodySchema,boardParamsSchema);
  router.get('/publishable',route(async (req,res) =>
    res.json({ok:true,questions:await board.publishable(req.user.id)})));
  router.get('/questions',route(async (req,res) => {
    const query = boardQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT');
    res.json({ok:true,...await board.list(req.user.id,query.data)});
  }));
  router.post('/questions',validate(boardPublishSchema),route(async (req,res) => {
    const result = await board.publish(req.user.id,req.body);
    res.status(result.created ? 201 : 200).json({ok:true,question:result.question});
  }));
  router.get(question,byId,route(async (req,res) => {
    const query = socialQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT');
    res.json({ok:true,...await board.detail(req.user.id,req.params.id,query.data.before)});
  }));
  router.delete(question,byId,route(async (req,res) => {
    await board.withdraw(req.user.id,req.params.id);
    res.json({ok:true});
  }));
  router.post(question+'/answers',validate(boardAnswerSchema,boardParamsSchema),route(async (req,res) =>
    res.status(201).json({ok:true,answer:await board.answer(req.user.id,req.params.id,req.body.body)})));
  router.put(question+'/accepted',validate(boardAcceptSchema,boardParamsSchema),route(async (req,res) =>
    res.json({ok:true,question:await board.accept(req.user.id,req.params.id,req.body.answerId)})));
  router.delete('/answers/:id',byId,route(async (req,res) => {
    await board.remove(req.user.id,req.params.id);
    res.json({ok:true});
  }));
  return router;
}

export function createPostRoutes(posts: PostService) {
  const router = Router();
  const byId = validate(emptyBodySchema, boardParamsSchema);
  router.get('/', route(async (req, res) => {
    const query = postsQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT');
    res.json({ ok: true, ...await posts.list(req.user.id, query.data) });
  }));
  router.post('/', validate(createPostSchema), route(async (req, res) =>
    res.status(201).json({ ok: true, post: await posts.create(req.user.id, req.body) })));
  router.get('/notable', route(async (_req, res) => res.json({ ok: true, posts: await posts.notable() })));
  router.get('/:id', byId, route(async (req, res) =>
    res.json({ ok: true, post: await posts.read(req.user.id, String(req.params.id)) })));
  router.patch('/:id', validate(updatePostSchema, boardParamsSchema), route(async (req, res) =>
    res.json({ ok: true, post: await posts.edit(req.user.id, String(req.params.id), req.body) })));
  router.delete('/:id', byId, route(async (req, res) => {
    await posts.erase(req.user.id, String(req.params.id));
    res.json({ ok: true });
  }));
  router.put('/:id/helpful', byId, route(async (req, res) =>
    res.json({ ok: true, ...await posts.mark(req.user.id, String(req.params.id)) })));
  router.delete('/:id/helpful', byId, route(async (req, res) =>
    res.json({ ok: true, ...await posts.unmark(req.user.id, String(req.params.id)) })));
  return router;
}
