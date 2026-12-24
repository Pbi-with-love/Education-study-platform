import {Router} from 'express'
import {route} from '../platform/http.ts'
import type {RoomService} from '../services/roomService.ts'
export function createRoomRoutes(service:RoomService){
const router=Router()
router.get('/knowledge-feed',route(async(_req,res)=>res.json(await service.getKnowledgeFeed())))
return router
}
