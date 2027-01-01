import { z } from 'zod';

const entityId = z.uuid();
const revision = z.int().nonnegative();
const epoch = z.string().min(1);
export const entryRequestIdSchema = entityId.toLowerCase().refine(
  value => value !== '00000000-0000-0000-0000-000000000000' && value !== 'ffffffff-ffff-ffff-ffff-ffffffffffff',
);
export const seatIdSchema = z.enum([
  's01', 's02', 's03', 's04', 's05', 's06', 's07', 's08', 's09', 's10',
  's11', 's12', 's13', 's14', 's15', 's16', 's17', 's18', 's19', 's20',
]);
export const anchorIdSchema = z.enum(['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10']);
export type SeatId = z.infer<typeof seatIdSchema>;
export type AnchorId = z.infer<typeof anchorIdSchema>;

const utcTime = z.iso.datetime();
export const hallStampSchema = z.strictObject({
  epoch,
  revision,
  serverTime: utcTime,
  validUntil: utcTime,
}).refine(({ serverTime, validUntil }) => {
  const age = Date.parse(validUntil) - Date.parse(serverTime);
  // Date.parse truncates to milliseconds. Compare the remaining fraction at the two boundaries.
  const fraction = (time: string) => (time.match(/\.\d{3}(\d+)Z$/)?.[1] ?? '').replace(/0+$/, '');
  if (age === 0) return fraction(validUntil) >= fraction(serverTime);
  if (age === 30_000) return fraction(validUntil) <= fraction(serverTime);
  return age > 0 && age < 30_000;
}, { path: ['validUntil'], message: 'Expected expiration within 30 seconds of serverTime.' });
export type HallStamp = z.infer<typeof hallStampSchema>;

const hairColor = z.enum([
  'hair_black', 'hair_brown', 'hair_chest', 'hair_ginger', 'hair_blonde', 'hair_grey',
  'hair_cherry', 'hair_rose', 'hair_violet', 'hair_ocean', 'hair_mint', 'hair_snow',
]);
const accessory = z.enum(['Glasses', 'Beanie', 'Headphones', 'Backpack']);
export const avatarAppearanceSchema = z.strictObject({
  skin: z.int().min(1).max(5),
  face: z.enum(['A', 'B', 'C']),
  body: z.enum(['Slim', 'Regular', 'Broad']).default('Regular'),
  hair: z.enum(['Tousled', 'Curly', 'Bob', 'Bun', 'Long', 'Crop', 'Ponytail', 'Braids', 'Afro', 'TwoBlock', 'Wolf', 'HalfBun']),
  hairColor: hairColor.default('hair_black'),
  tips: hairColor.optional(),
  top: z.enum(['Sweater', 'Hoodie', 'Vest', 'Cardigan']),
  topColor: z.enum(['rust', 'sage', 'forest', 'ecru', 'mustard', 'blue', 'berry']),
  bottom: z.enum(['Trousers', 'Wide']),
  bottomColor: z.enum(['charcoal', 'taupe', 'denim', 'olive']),
  acc: z.array(accessory).max(4)
    .refine(items => new Set(items).size === items.length, 'Duplicate accessory.')
    .transform(items => accessory.options.filter(item => items.includes(item))),
  shoes: z.enum(['shoe_green', 'shoe_grey']).default('shoe_green'),
  packColor: z.enum(['pack', 'forest']).default('pack'),
  hatColor: z.literal('beanie').default('beanie'),
  set: z.enum(['AoDai', 'Academy', 'Scholar', 'Astronaut', 'Cat', 'Raincoat', 'Gardener', 'Winter']).optional(),
  way: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  cut: z.union([z.literal(0), z.literal(1)]).optional(),
}).refine(({ set, cut }) => set === undefined || set === 'Academy' || cut !== 1, {
  path: ['cut'], message: 'Cut 1 requires Academy.',
}).transform(({ set, way, cut, ...base }) => (
  set === undefined ? base : { ...base, set, way: way ?? 0, cut: cut ?? 0 }
));
export type AvatarAppearance = z.infer<typeof avatarAppearanceSchema>;

const catalogVersion = z.literal(1);
const visibilityValue = z.enum(['public', 'private']);
export const avatarLookSchema = z.strictObject({ catalogVersion, revision, appearance: avatarAppearanceSchema });
export const hallVisibilitySchema = z.strictObject({ value: visibilityValue.nullable(), revision });
export const hallVisibilityUpdateSchema = z.strictObject({ value: visibilityValue, expectedRevision: revision });
export const hallAppearanceUpdateSchema = z.strictObject({
  catalogVersion,
  expectedRevision: revision,
  appearance: avatarAppearanceSchema,
});
export const hallPreferencesSchema = z.strictObject({
  ok: z.literal(true),
  stamp: hallStampSchema,
  visibility: hallVisibilitySchema,
  look: avatarLookSchema,
});
export type AvatarLook = z.infer<typeof avatarLookSchema>;
export type HallVisibility = z.infer<typeof hallVisibilitySchema>;
export type HallVisibilityUpdate = z.input<typeof hallVisibilityUpdateSchema>;
export type HallAppearanceUpdate = z.input<typeof hallAppearanceUpdateSchema>;
export type HallPreferences = z.infer<typeof hallPreferencesSchema>;

export const entryParamsSchema = z.strictObject({ requestId: entryRequestIdSchema });
export const roomEntrySchema = z.strictObject({
  state: z.enum(['pending', 'seated']),
  roomId: entityId,
  sessionId: entityId,
  seatId: seatIdSchema,
  seatRevision: revision,
});
export const entryStatusSchema = z.discriminatedUnion('state', [
  roomEntrySchema.extend(entryParamsSchema.shape),
  entryParamsSchema.extend({ state: z.literal('released') }),
]);
// GET status and DELETE cancellation share this response.
export const entryStatusResponseSchema = z.strictObject({ ok: z.literal(true), entry: entryStatusSchema });
export const roomLeaveResultSchema = z.strictObject({
  state: z.enum(['released', 'still_seated', 'still_watching']),
});
export type EntryParams = z.infer<typeof entryParamsSchema>;
export type RoomEntry = z.infer<typeof roomEntrySchema>;
export type EntryStatus = z.infer<typeof entryStatusSchema>;
export type EntryStatusResponse = z.infer<typeof entryStatusResponseSchema>;
export type RoomLeaveResult = z.infer<typeof roomLeaveResultSchema>;

const maxHallTables = 24;
const maxRoomSeats = 20;
const roomQueryId = entityId.toLowerCase();
export const hallSeatingQuerySchema = z.strictObject({
  roomId: z.union([roomQueryId.transform(id => [id]), z.array(roomQueryId).min(1).max(maxHallTables)])
    .transform(ids => [...new Set(ids)]),
});
export type HallSeatingQuery = z.infer<typeof hallSeatingQuerySchema>;

const hallSeatSchema = z.strictObject({ seatId: seatIdSchema, displayName: z.string().nullable() });
const hallTableSchema = z.strictObject({
  roomId: entityId,
  anchorId: anchorIdSchema.nullable(),
  seats: z.array(hallSeatSchema).max(maxRoomSeats)
    .refine(seats => new Set(seats.map(seat => seat.seatId)).size === seats.length, 'Duplicate seat.'),
});
export const hallSeatingResponseSchema = z.strictObject({
  ok: z.literal(true),
  stamp: hallStampSchema,
  mapVersion: z.literal(2),
  tables: z.array(hallTableSchema).max(maxHallTables)
    .refine(tables => new Set(tables.map(table => table.roomId.toLowerCase())).size === tables.length, 'Duplicate room.')
    .refine(tables => {
      const anchors = tables.flatMap(table => table.anchorId ?? []);
      return new Set(anchors).size === anchors.length;
    }, 'Duplicate anchor.'),
});
const friendSchema = z.strictObject({
  userId: entityId,
  displayName: z.string(),
  table: z.strictObject({ roomId: entityId, title: z.string() }).nullable(),
});
export const hallFriendsResponseSchema = z.strictObject({
  ok: z.literal(true),
  stamp: hallStampSchema,
  friends: z.array(friendSchema).max(500),
});
export type HallSeatingResponse = z.infer<typeof hallSeatingResponseSchema>;
export type HallFriendsResponse = z.infer<typeof hallFriendsResponseSchema>;

const roomSeatSchema = z.strictObject({
  seatId: seatIdSchema,
  userId: entityId,
  connected: z.boolean(),
  look: avatarLookSchema,
});
export const roomSeatingSchema = z.strictObject({
  roomId: entityId,
  sessionId: entityId,
  seatRevision: revision,
  seats: z.array(roomSeatSchema).max(maxRoomSeats)
    .refine(seats => new Set(seats.map(seat => seat.seatId)).size === seats.length, 'Duplicate seat.')
    .refine(seats => new Set(seats.map(seat => seat.userId.toLowerCase())).size === seats.length, 'Duplicate occupant.'),
});
export type RoomSeating = z.infer<typeof roomSeatingSchema>;

export const hallScopeSchema = z.enum(['tables', 'friends', 'preferences']);
export const hallSyncSchema = z.strictObject({
  scopes: z.array(hallScopeSchema).max(3)
    .refine(scopes => new Set(scopes).size === scopes.length, 'Duplicate hall scope.'),
});
export const hallSyncResultSchema = z.strictObject({
  epoch,
  revisions: z.strictObject({ tables: revision, friends: revision, preferences: revision }),
});
export const hallInvalidateSchema = z.strictObject({ epoch, scope: hallScopeSchema, revision });
export type HallScope = z.infer<typeof hallScopeSchema>;
export type HallSync = z.infer<typeof hallSyncSchema>;
export type HallSyncResult = z.infer<typeof hallSyncResultSchema>;
export type HallInvalidate = z.infer<typeof hallInvalidateSchema>;
