import type {RoomSocket,RoomServer} from '../platform/socket.ts'
import type {RoomService} from '../services/roomService.ts'
export type HandlerDeps={socket:RoomSocket,io:RoomServer,realtime:RoomService}
