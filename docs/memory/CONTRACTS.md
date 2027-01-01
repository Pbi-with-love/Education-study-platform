# FE ↔ BE contracts
The only place FE and BE meet. Owner: Opus via spec-writer (written in the spec's commit, before dispatch). Workers read only; a change needed → `orca orchestration ask`.

Format per endpoint:

### METHOD /path
- Request: <body / params>
- Response: <status + body>
- Errors: <status + body>
- Status: requested (by <fe|be>, spec NNN) | agreed (spec NNN) | implemented (spec NNN)

The post-merge hook lists every entry not yet `implemented` after each merge.

---

# Baseline API (spec 001, frozen for the TS refactor)
Status of every entry below: implemented (spec 001 baseline). Frozen: spec 001 must not change any path, event, field, status code or message. Only exception: `GET /api/users/metrics` stops returning 500 (bug fix in 001).
Base URL `http://127.0.0.1:4000` (FE: `VITE_API_BASE_URL`). JSON bodies. `undefined` fields are omitted from JSON. Timestamps are ISO strings.

## Shared shapes
- `AuthUser`: `{ id, email, username, displayName, avatarUrl, headline, level }`
- `SessionUser` (implemented, spec 055): `AuthUser & { role: 'user'|'admin' }`, the `user` in the answers of register, login, refresh and `GET /api/auth/me`, and nowhere else. No other answer says that someone is an admin
- `Room`: `{ id, title, slug, description, roomType, difficultyLevel, visibility, status, hostUserId, hostName, topic, participantCount: number, joinedAt?, lastJoinedAt?, coverImageUrl, activeSessionId, createdAt }` (`joinedAt`/`lastJoinedAt` only present in lobby `history`). Spec 016 adds `maxCapacity: number`. Spec 025 (implemented) adds `state: 'focusing'|'break'|'open'` (the live timer is a focus, a break, or there is none), and in lists `participantCount` is the number of people online now (no viewers, nobody who dropped)
- `Participant`: `{ socketId, userId, username, displayName, avatarUrl, headline, level, isMicOn, isCameraOn, isScreenSharing, status: 'coding'|'reading'|'stuck' }`
- `LiveParticipant` (one per user; implemented, spec 017): `{ userId, username, displayName, avatarUrl, headline, level, role: 'host'|'moderator'|'member', connected: boolean, socketId: string|null, isMicOn, isCameraOn, isScreenSharing, status }`. `socketId` is the user's newest socket, for signalling only. While the user is away for up to 30 s: `connected: false`, `socketId: null`, media `false`, status `'reading'`
- `RoomSnapshot` (implemented, specs 017 and 018, except the fields of later specs): `{ roomId, sessionId: string|null (null: only viewers are there), isLurker, phase, timer: PomodoroState|null, participants: LiveParticipant[] (yourself included unless you lurk), viewerCount: number, messages: [{ id, body, messageType, createdAt, senderUserId, senderName, senderAvatarUrl, reactions: [{ reaction, userId, username }] }] (last 50, oldest first), serverTime: number (ms epoch) }`. Spec 018 adds `controllerUserId: string|null` (implemented). Spec 023 adds `goals: [{ userId, goals: Goal[] }]` (everyone with goals in this session, also people who left) (implemented). Spec 024 adds `questions: Question[]` (newest 100 of this session, oldest first), `myQuestions: { askedIds: string[], votedIds: string[] }` (yours only) and `questionId: string|null` in each message (implemented). Spec 033 adds `groupId: string|null` (the group this room belongs to)
- `Question` (implemented, spec 024): `{ id, body, isAnonymous, author: { userId, displayName, avatarUrl } | null, createdAt, voteCount, answerCount, acceptedAnswer: { messageId, body, createdAt, senderUserId, senderName, senderAvatarUrl } | null }`. `author` is always `null` when `isAnonymous`; it is also `null` for a deleted account. The same object goes to everybody
- `Goal` (implemented, spec 023): `{ id, text, done: boolean }`, in the order the user chose
- `PomodoroState`: `{ roomId, cycleType: 'focus'|'short_break'|'long_break', endsAt: number(ms epoch)|null, status: 'running'|'paused', remainingMs: number|null }`
- Bearer auth (`Authorization: Bearer <accessToken>`, JWT 15 min): failures → 401 `{ ok: false, message: 'Access token is required.' | 'User not found.' | 'Invalid or expired access token.' }`
- Unhandled error → 500 `{ ok: false, message }`; a `JsonWebTokenError`/`TokenExpiredError` reaching the error handler → 401 `{ ok: false, message }`.
- Refresh cookie `refresh_token`: httpOnly, sameSite lax, path `/api/auth`, maxAge 7 days, `secure` only when `NODE_ENV=production`. Rotated on every login/register/refresh.

- Deleted accounts (implemented, spec 026b): their messages stay with `senderUserId: null`, `senderName: 'Deleted user'`, `senderAvatarUrl: null`, also in `acceptedAnswer`; a room without a host has `hostUserId: null`, `hostName: 'Deleted user'`
- Every HTTP response has the header `X-Request-Id` (implemented, spec 026b); show it with an unexpected error so it can be found in the logs

## Error codes
Clients branch on `code`, never on `message`. `packages/contracts` exports the union as `ErrorCode`. HTTP body: `{ ok: false, code, message }`. Socket: the failed ack below. Existing messages and HTTP statuses stay as listed per endpoint.

### Codes used by sockets
| Code | When |
|---|---|
| `INVALID_INPUT` | payload fails its schema |
| `NOT_IN_ROOM` | the socket has not joined `payload.roomId` |
| `NOT_A_MEMBER` | `room:join` without an active `room_members` row (`POST /api/rooms/:roomId/join` creates it); spec 025: not with `lurk: true` |
| `ROOM_NOT_FOUND` / `ROOM_CLOSED` | `room:join`: no such room / not active or no open session |
| `READ_ONLY` | a lurker sent something only participants may send |
| `NOT_HOST` | a host-only event from someone else |
| `CHAT_LOCKED` | `chat:send` while the phase is `PROBLEM`, for everyone including the host; spec 025: not during a break, and never in an open chill room |
| `MESSAGE_NOT_FOUND` | reaction to a message that is not in this room, or is deleted; spec 024: accepting a message that is not an answer to that question |
| `PEER_NOT_FOUND` | signalling target is not a socket in the same room |
| `INVALID_STATE` | pause, resume or cancel when the timer cannot do it; spec 018: also start while a timer is live, and start or `room:phase:set` without an open session; spec 023: a goal command after the session ended |
| `GOAL_NOT_FOUND` | a goal id that is not the sender's own in the current session (implemented, spec 023) |
| `QUESTION_NOT_FOUND` | a question that is not in the room's current session (implemented, spec 024) |
| `OWN_QUESTION` | voting on your own question (implemented, spec 024) |
| `NOT_ASKER` | `question:accept` from someone who neither asked nor controls the room now (implemented, spec 024) |
| `NOT_CONTROLLER` | a phase or pomodoro event from someone who does not control the room now; message `'Someone else controls the room right now.'` (implemented, spec 018) |
| `RATE_LIMITED` | over 5 chat messages per 5 s per user, or 500 events per 10 s per socket; spec 024: over 5 questions per 60 s per user |
| `NOT_YOUR_MESSAGE` / `NOT_YOUR_QUESTION` | `message:delete` / `question:delete` from someone who is not its author, the host or a moderator, also when they control the room for now (implemented, spec 026) |
| `INTERNAL` | unexpected error (logged on the server, details never sent) |
- Status: implemented (specs 015, 018, 025, 026; notes that name another later spec are not covered)

### Codes used by HTTP
| Code | Status | Message |
|---|---|---|
| `INVALID_INPUT` | 400 (413 if the body is too large) | the endpoint's 400 message, else one naming the bad field |
| `UNAUTHENTICATED` | 401 | every 401 except the next row |
| `INVALID_CREDENTIALS` | 401 | `'Invalid credentials.'` |
| `NOT_HOST` | 403 | `'Only the room creator can close this room.'` |
| `ROOM_NOT_FOUND`, `USER_NOT_FOUND` | 404 | `'Room not found.'`, `'User not found.'` |
| `ROOM_CLOSED` | 409 | `'This room is closed.'` |
| `EMAIL_TAKEN`, `USERNAME_TAKEN` | 409 | as today |
| `RATE_LIMITED` | 429 | `'Too many failed logins. Try again later.'`; else `'Too many requests. Try again later.'` |
| `INTERNAL` | 500 | `'Something went wrong.'` (never the raw error) |

Input limits (over them: 400 `INVALID_INPUT`, was 500): `:roomId` and `sessionId` are UUIDs; `title` 160, `topic` 100, `username` 50, `displayName` 100, `headline` 150 characters; `roomType` `focus|discussion|mixed|private` (spec 025 also `chill`); `difficultyLevel` `beginner|intermediate|advanced`. Malformed JSON: 400.
- Status: implemented (spec 015b)

### Codes for room access
Used by HTTP with the status shown, and by the `room:join` ack where marked.

| Code | Status | Message | Socket | Spec |
|---|---|---|---|---|
| `BANNED` | 403 | `'You are banned from this room.'` | yes | 016 |
| `INVITE_REQUIRED` | 403 | `'You need an invite to join this room.'` | yes | 016 |
| `ROOM_FULL` | 409 | `'This room is full.'` | yes | 016 |
| `INVITE_INVALID` | 403 | `'This invite is no longer valid.'` (expired, revoked, unknown or another room's) | no; spec 025: yes, `room:join` with `lurk: true` (implemented) | 016b |
| `NOT_MODERATOR` | 403 | `'Only the host or a moderator can do this.'` | no | 016b |
| `INVALID_TARGET` | 403 | `'You cannot do this to the host or to yourself.'` | no | 016b |
| `MEMBER_NOT_FOUND` | 404 | `'This user is not a member of the room.'` | no | 016b |
| `INVITE_NOT_FOUND` | 404 | `'Invite not found.'` | no | 016b |

`SESSION_NOT_FOUND` is 404 `'Session not found.'`, the same for an unknown session and one the caller did not attend (implemented, spec 023).

`NOT_HOST` on a role change has the message `'Only the host can change roles.'` (016b).
- Status: implemented (specs 016, 016b; notes that name a later spec are not covered)

## HTTP

### GET /health
- Request: none (no auth)
- Response: 200 `{ ok: true, service: 'education-online-backend', timestamp }`
- Status: implemented (spec 001 baseline)

### GET /health/db
- Request: none (no auth)
- Response: 200 `{ ok: true, database, time }`
- Errors: 500
- Status: implemented (spec 001 baseline)

### POST /api/auth/register
- Request: `{ email, password, username?, displayName? }`
- Response: 201 `{ ok: true, accessToken, user: AuthUser }` + Set-Cookie `refresh_token`
- Errors: 400 `'Email and password are required.'` | `'Password must be at least 8 characters.'`; 409 `'Email is already registered.'` | `'Username is already taken.'`; 429 `RATE_LIMITED` `'Too many requests. Try again later.'` when too many passwords wait to be checked (spec 024b)
- Status: implemented (specs 001, 024b)

### POST /api/auth/login
- Request: `{ email, password }`
- Response: 200 `{ ok: true, accessToken, user: AuthUser }` + Set-Cookie `refresh_token`
- Errors: 400 `'Email and password are required.'`; 401 `'Invalid credentials.'`; 429 `RATE_LIMITED` after 10 failed logins in 15 min from one IP, also for a correct password (spec 015b), also while Redis is down (spec 024b); 429 `RATE_LIMITED` `'Too many requests. Try again later.'` when too many passwords wait to be checked (spec 024b)
- If Redis is down: still 200, without the refresh cookie (spec 015b)
- Status: implemented (specs 001, 015b, 024b)

### POST /api/auth/refresh
- Request: cookie `refresh_token`
- Response: 200 `{ ok: true, accessToken, user: AuthUser }` + new cookie (old token revoked)
- Errors: 401 `'Refresh token is required.'` | `'Refresh session is no longer valid.'` | `'User not found.'` | JWT error message; cookie cleared on every 401. A 500 keeps the cookie (spec 015b; was cleared)
- Spec 018b: for 10 s after it was replaced, the old token still answers 200, with the same new cookie as the first time, unless that one was already used. So a lost answer can simply be repeated
- Status: implemented (specs 001, 015b, 018b)

**Time zone on login, register and refresh** (implemented, spec 026): each takes `timeZone?: string` in the body, from `Intl.DateTimeFormat().resolvedOptions().timeZone`. Send it every time. An invalid one is ignored. After a change, study days and streak follow about 1 s later.

### GET /api/auth/me
- Request: Bearer
- Response: 200 `{ ok: true, user: AuthUser }`
- Status: implemented (spec 001 baseline)

### POST /api/auth/logout
- Request: cookie `refresh_token` (optional, invalid ignored)
- Response: 200 `{ ok: true, message: 'Logged out successfully.' }`, cookie cleared
- Status: implemented (spec 001 baseline)

### GET /api/rooms
- Request: Bearer
- Response: 200 `{ ok: true, publicRooms: Room[] (public+active, ≤12, by participantCount desc then createdAt desc), history: Room[] (rooms the user is a member of, ≤8, by lastJoinedAt desc) }`. Spec 016: `history` only has rooms where the user is an active member (not removed or banned)
- Spec 095 (agreed, not implemented yet): `publicRooms` leaves out rooms the viewer is banned from, on every page and filter; `hasMore` counts only what the viewer may see
- Spec 025: query, all optional and combined: `topic` (slug), `level` (`difficultyLevel`), `state`, `q` (1-100 characters, in title, description or topic name), `page` (1-100, default 1; 12 per page). The response adds `hasMore: boolean` for `publicRooms`; `history` is not filtered or paged. Counts move, so a room can appear on two pages: drop repeated ids
- Spec 026: `sort?: 'popular' | 'for_you' = 'popular'`; `for_you` puts rooms with one of my onboarding topics first
- Errors: 400 `INVALID_INPUT`
- Status: implemented (specs 001, 016, 025, 026)

### GET /api/rooms/:slugOrId/preview
- Request: Bearer; query `inviteCode?`
- Response: 200 `{ ok: true, roomId, join: { allowed: boolean, code: ErrorCode|null }, silent: { allowed, code }, preview: { slug, title, description, topic, difficultyLevel, roomType, visibility, hostName, maxCapacity, participantCount, state, phase: Phase|null, timer: PomodoroState|null, serverTime } | null }`
- `join` is entering visibly, `silent` watching (never `ROOM_FULL`). `preview` is `null` when `silent.allowed` is false: closed, banned, or private without a valid invite. Never contains chat, or names other than the host's
- Errors: 400 `INVALID_INPUT` (`inviteCode` over 64); 404 `ROOM_NOT_FOUND`
- Status: implemented (spec 025)

### POST /api/rooms
- Request: Bearer; `{ title, description?, topic?, roomType? = 'focus', difficultyLevel? = 'intermediate' }`; spec 016: `visibility?: 'public' | 'private' = 'public'`, `maxCapacity?: integer 2-20 = 10`; spec 025: `roomType` also `chill`, and a `topic` equal to an existing topic's name (ignoring case) uses that topic
- Response: 201 `{ ok: true, room: Room }` (`participantCount: 1`, `activeSessionId` = new session; creator is host member and session participant)
- Errors: 400 `'Room title is required.'`
- Status: implemented (specs 001, 016, 025)

### GET /api/rooms/knowledge-feed
- Request: Bearer
- Response: 200 `{ ok: true, feed: [{ id, body, createdAt, messageType: 'text', roomId, roomTitle, senderName, reactionCount: number }] }` (≤10, messages with ≥1 reaction). Spec 018b: the old AI messages are deleted, so none is in the feed. Spec 015: only messages of rooms with `visibility = 'public'` and `status` `active` or `archived`; the 10 are picked after that filter
- Status: implemented (specs 015, 018b)

### POST /api/rooms/:roomId/join
- Request: Bearer; body optional: `{ inviteCode?: string (≤64) }` (spec 016b; ignored when the user may enter without it)
- Response: 200 `{ ok: true, room: Room (participantCount: 0), sessionId, unlockedAchievement: { name, description, code, rarity } | null, messages: [{ id, body, messageType, createdAt, senderUserId, senderName, senderAvatarUrl }] }` (last 50, oldest first; opens a session if none is open). Spec 024: each message has `questionId: string|null` (implemented)
- Errors: 404 `'Room not found.'`; 409 `'This room is closed.'` when the room's `status` is not `'active'` (archived or paused; no member row, session or session row is written) (spec 010). Spec 016, first match wins, nothing is written: 404 `ROOM_NOT_FOUND`, 409 `ROOM_CLOSED`, 403 `BANNED`, 403 `INVITE_REQUIRED` (room not public, caller neither host nor active member; with a bad code `INVITE_INVALID`, spec 016b), 409 `ROOM_FULL` (never for the host or someone already inside)
- Joining never changes an existing role (spec 016)
- Spec 033: a member of the group that the room belongs to never needs an invite, here, in the preview, in `room:join` and for messages
- Spec 025: `silent?: boolean` in the body. `true`: checks entry without `ROOM_FULL`, writes nothing, makes nobody a member; `sessionId` is `null` if no session is open. Then send `room:join` with `lurk: true`
- Spec 019b: `unlockedAchievement` is deprecated and always `null`; listen to the socket event `achievement:unlocked`
- Status: implemented (specs 001, 010, 016, 016b, 019b, 024, 025, 033)

### GET /api/rooms/:roomId/messages
- Request: Bearer; query `before?`: id of a message in this room
- Response: 200 `{ ok: true, messages: [as RoomSnapshot.messages] (the 50 just before it, or the newest 50; oldest first), hasMore: boolean }`. To fill a gap after a reconnect, start at the first message of the snapshot and go back until you meet a message you know
- Errors: 400 `INVALID_INPUT`; the refusals of `POST /api/rooms/:roomId/join` except `ROOM_FULL`; 404 `MESSAGE_NOT_FOUND` `'Message not found.'`
- Spec 025: whoever may watch the room may read (no `NOT_A_MEMBER`); query `inviteCode?` for a viewer of a private room
- Status: implemented (specs 018b, 024, 025; messages have `questionId`)

### POST /api/rooms/:roomId/invites
- Request: Bearer (host or moderator); no body
- Response: 201 `{ ok: true, invite: { id, code, expiresAt } }` (valid 7 days, for any number of people)
- Errors: 404 `ROOM_NOT_FOUND`; 409 `ROOM_CLOSED`; 403 `NOT_MODERATOR`
- Status: implemented (spec 016b)

### DELETE /api/invites/:inviteId
- Request: Bearer (host or moderator of the invite's room)
- Response: 200 `{ ok: true }` (also when already revoked)
- Errors: 404 `INVITE_NOT_FOUND`; 409 `ROOM_CLOSED`; 403 `NOT_MODERATOR`
- Status: implemented (spec 016b)

### GET /api/rooms/:roomId/access
- Request: Bearer (host or moderator)
- Response: 200 `{ ok: true, invites: [{ id, code, expiresAt }] (not expired or revoked, newest first), moderators: Person[], banned: Person[] }`, `Person` = `{ userId, username, displayName, avatarUrl }`
- Errors: 404 `ROOM_NOT_FOUND`; 409 `ROOM_CLOSED`; 403 `NOT_MODERATOR`
- Status: implemented (spec 016b)

### GET /api/rooms/:roomId/reports
- Request: Bearer (host or moderator)
- Response: 200 `{ ok: true, reports: [{ id, targetType: 'message'|'question'|'user', targetId, reason, content: string|null (the text when it was reported), isAnonymous, reportedUser: Person|null, createdAt }] }` (newest first, ≤100). Reports about the caller are left out. The reporter is never shown; `reportedUser` is `null` for an anonymous question
- Errors: as `GET /api/rooms/:roomId/access`
- Status: implemented (spec 026)

### POST /api/reports
- Request: Bearer; `{ roomId, targetType: 'message'|'question'|'user', targetId, reason (1-500 characters) }`
- Response: 201 `{ ok: true }`, or 200 `{ ok: true }` if I reported this before (the first report stays)
- Works for whoever may watch the room, and for anyone who was ever a member, also when banned or after closing
- Spec 055: admins read every report, beside the host and moderators; nobody sees who sent it
- Spec 034: `groupId` instead of `roomId` (exactly one of them) reports a `message` or `user` of a group; members only, else 404 `GROUP_NOT_FOUND`
- Spec 036: `{ noteId, reason }`, without `targetType` and `targetId`, reports the message of a public note; else 404 `NOTE_NOT_FOUND`
- Spec 044: `{ boardQuestionId, reason }` or `{ boardAnswerId, reason }`, without the other targets, reports something on the question board; else 404 `QUESTION_NOT_FOUND` | `ANSWER_NOT_FOUND`. Only admins read these reports
- Spec 045: `{ postId, reason }`, without the other targets, reports a post; else 404 `POST_NOT_FOUND`. Only admins read these reports
- Errors: 400 `INVALID_INPUT`; the entry refusals of the join; 404 `MESSAGE_NOT_FOUND` | `QUESTION_NOT_FOUND` (`'Question not found.'`) | `MEMBER_NOT_FOUND`; 403 `INVALID_TARGET` (myself or my own text); 429 `RATE_LIMITED` `'Too many reports. Try again later.'` (10 per 10 minutes)
- Status: implemented (specs 026, 034, 044, 045)

### PATCH /api/rooms/:roomId/members/:userId
- Request: Bearer; exactly one of `{ role: 'moderator' | 'member' }` (host only) or `{ action: 'kick' | 'ban' | 'unban' }` (host or moderator)
- Response: 200 `{ ok: true, member: { userId, role, status: 'active' | 'banned' | 'left' } }`. Kick and ban close the user's attendance and send `member:removed` to their sockets in the room
- Errors: 400 `INVALID_INPUT`; 404 `ROOM_NOT_FOUND`; 409 `ROOM_CLOSED`; 403 `NOT_HOST` | `NOT_MODERATOR` | `INVALID_TARGET`; 404 `MEMBER_NOT_FOUND`
- Status: implemented (spec 016b)

### POST /api/rooms/:roomId/leave
- Request: Bearer; `{ sessionId }`
- Response: 200 `{ ok: true, message: 'Left room successfully.' }`
- Spec 017: closes the user's attendance in the room's open session only if none of their sockets is still in the room; the value of `sessionId` is ignored. When the last attendance closes, the session ends
- Status: implemented (specs 001, 017)

### POST /api/rooms/:roomId/close
- Request: Bearer (host only)
- Response: 200 `{ ok: true, roomId, message: 'Room closed successfully.' }` (room archived, open sessions ended, participants left). Spec 006: after the DB work, sockets in the room get `room:closed` (same payload as the socket `room:close` path, `closedByUserId` = caller) and are removed from the room.
- Errors: 404 `'Room not found.'`; 403 `'Only the room creator can close this room.'`
- Status: implemented (spec 006)

### GET /api/sessions/:sessionId/summary
- Request: Bearer
- Response: 200 `{ ok: true, summary: { sessionId, startedAt, endedAt: string|null (null: still live), room: { id, title, goalsDone, goalsTotal }, me: { studyMinutes, focusMinutes, goals: Goal[] }, participants: [{ userId, username, displayName, avatarUrl, focusMinutes }] } }`. `participants`: everyone who attended, the caller included, in order of first arrival. Minutes are measured, for this session only; a running stay counts up to about 10 s ago. Other people's goals appear only as counts. Spec 024 adds `questions: { total, answered }` to `summary`, for the whole session; answered = has at least one answer
- Attended = was visibly in the room; a viewer has not attended and is not listed
- Errors: 400 `INVALID_INPUT`; 404 `SESSION_NOT_FOUND`; 403 `BANNED` (attended, but banned from the room now)
- The session id comes from `RoomSnapshot.sessionId`, later from `entity_id` in `GET /api/users/feed`
- Status: implemented (specs 023, 024)

### GET /api/users/profile
- Request: Bearer
- Response: 200 `{ ok: true, user: { id, email, username, displayName, avatarUrl, bio, headline, level, reputationScore (numeric string, e.g. '0.00') }, stats: { roomsJoined, messagesSent, achievementCount }, achievements: [{ code, name, description, rarity, earned_at }] }`
- Errors: 404 `'User not found.'`
- Status: implemented (spec 001 baseline)

### PUT /api/users/profile
- Request: Bearer; `{ displayName?, bio?, headline?, username? }` (empty/missing fields keep the old value)
- Response: 200 `{ ok: true, user: { userId, username, displayName, bio, headline, avatarUrl, level, reputationScore } }`
- Errors: 404 `'User not found.'`; 409 `'Username is already taken.'`
- Status: implemented (spec 001 baseline)

### GET /api/users/onboarding
- Request: Bearer
- Response: 200 `{ ok: true, onboarding: { done: boolean, topics: [{ id, slug, name }] (my order), level: 'beginner'|'intermediate'|'advanced'|null, goal: string|null, timeZone: string|null } }`
- Status: implemented (spec 026)

### PUT /api/users/onboarding
- Request: Bearer; `{ topicIds: UUID[] (1-5, no repeats, from GET /api/topics), level, goal?: string (≤300), timeZone? }`, or `{ skip: true, timeZone? }`. Can be called again to edit; `skip` changes no answer
- Response: 200, as `GET /api/users/onboarding`
- Errors: 400 `INVALID_INPUT` (also an unknown topic or time zone; nothing is saved)
- Status: implemented (spec 026)

### GET /api/users/me/export
- Request: Bearer
- Response: 200, a JSON file (`Content-Disposition: attachment; filename="nexus-data.json"`): `{ identity, groups (spec 032), rooms, sessions, discussion, progress, notifications (spec 035), social (spec 042), moderation (spec 055) }`, only the caller's own data. For saving, not for display; the inner shape may grow
- Status: implemented (spec 026b)

### DELETE /api/users/me
- Request: Bearer; `{ password }`
- Response: 200 `{ ok: true }`, refresh cookie cleared, all sockets of the user disconnected. Cannot be undone. Messages and questions stay without a name; hosted rooms go to a moderator or someone present, else they close
- Errors: 400 `INVALID_INPUT`; 403 `WRONG_PASSWORD` `'The password is not correct.'`; 429 `RATE_LIMITED` (shared with login); 409 `LAST_ADMIN` (spec 055)
- Status: implemented (spec 026b)

### GET /api/users/metrics
- Request: Bearer; query `days?`: whole number 1-90, default 7 (spec 019)
- Response: 200 `{ ok: true, weeklyMinutes: [{ date: 'YYYY-MM-DD', minutes }], totalMinutes, focusMinutes, roomsJoined, currentStreak, messagesSent }` (`messagesSent` = the same count as `GET /api/users/profile` `stats.messagesSent`)
- Spec 019: all numbers are measured, 0 without data. `weeklyMinutes` has exactly `days` entries, oldest first, the last one is today in the user's time zone (UTC if none is set). `totalMinutes` and `focusMinutes` are all-time; focus is the time present while a focus timer ran. `currentStreak` stays until the end of today when today has no completed focus cycle yet. Before 019: up to 7 days with data, and `focusMinutes` could be an estimate
- Numbers follow about 1 s after someone leaves or a cycle ends; a running stay is included up to about 10 s ago
- Errors: 400 `INVALID_INPUT` (bad `days`)
- Status: implemented (specs 006, 019)

### GET /api/users/skill-tree
- Request: Bearer
- Response: 200 `{ ok: true, skills: [{ name, category, slug, proficiencyScore, confidenceScore, sessionsJoined, totalMinutes }] }`
- Spec 019b: one entry per topic studied, by `totalMinutes` descending, then name. `sessionsJoined` and `totalMinutes` are measured. `proficiencyScore` and `confidenceScore` are deprecated and always 0, because nothing measures them; show minutes instead
- Status: implemented (specs 001, 019b)

### GET /api/users/feed
- Request: Bearer
- Response: 200 `{ ok: true, feed: [{ id, activity_type, entity_type, summary, metadata, created_at, actor_name, actor_avatar }] }` (≤20, newest first, snake_case rows, only the caller's own)
- Spec 019b, `activity_type`: `session_studied` (`metadata: { roomId, studyMinutes, focusMinutes }`, one per session, updated when the user returns to it) and `achievement_earned` (`metadata: { code, rarity }`)
- Spec 023: each row also has `entity_id: string|null`; for `session_studied` it is the session id, for the summary
- Status: implemented (specs 001, 019b, 023)

### GET /api/users/last-session
- Request: Bearer
- Response: 200 `{ ok: true, room: { id, title, slug, description, roomType, status, lastJoinedAt, hostName, topic, activeSessionId } | null }` (only rooms with `status = 'active'`; an archived/closed room is never returned). Spec 016: only rooms where the user is an active member
- Spec 025: `room` also has `state`, `participantCount` (online now) and `join: { allowed: boolean, code: ErrorCode|null }`. Silent visits do not count as a last session
- Status: implemented (specs 001, 016, 025)

### GET /api/users/achievements
- Request: Bearer
- Response: 200 `{ ok: true, achievements: [{ code, name, description, icon_name, rarity, earned_at }] }`
- Spec 051: also `open: [{ code, name, description, rarity }]`, the achievements I have not earned; `description` says what it takes. There is no progress number
- Status: implemented (specs 001, 051)

### GET /api/topics
- Request: Bearer
- Response: 200 `{ ok: true, topics: [{ id, slug, name, category, levelHint }] }` (active, most used by public rooms first, then by name, ≤100; a topic used only by non-public rooms is not listed)
- Status: implemented (spec 025)

### GET /api/topics/trending
- Request: Bearer
- Response: 200 `{ ok: true, topics: [{ id, name, category, slug, levelHint, roomCount, learnerCount }] }` (active topics, ≤12). Spec 016: counts only public rooms; a topic used only by non-public rooms is not listed
- Status: implemented (specs 001, 016)

## Socket.IO (same origin/port, FE uses `transports: ['websocket']`)
Status of every event: implemented (spec 001 baseline); the spec 006 notes below are implemented (spec 006). Handlers that fail a guard (missing field, not host, not in room, invalid value) emit nothing. Spec 006: a handler that hits a DB error logs it and emits nothing; the socket stays connected.

### Handshake
- Client: `io(url, { auth: { token: accessToken } })`
- Failure → `connect_error` with message `'Access token is required.'` | `'User not found.'` | `'Socket authentication failed.'`
- Implemented (spec 055b): a suspended account gets `connect_error` with message `'This account is suspended.'` and `error.data = { code: 'SUSPENDED', until: string|null }`. Do not try again before `until`

### Ack and checks for every client → server event
- Optional last argument `ack(result)`: `{ ok: true, data? }` or `{ ok: false, code, message }` (`AckResult` in `packages/contracts`). A client that passes no callback works as before. Only `room:join` returns `data`, a `RoomSnapshot` (spec 017), and `chat:send`, the message as in `chat:new` (spec 018b).
- Order: event cap → payload schema → the socket is in `payload.roomId` → role → chat limit → handler → ack. A refused event changes nothing and emits nothing, except `room:close:error`. The socket stays connected.
- Events of one socket run one after the other in the order sent, so an event sent right after `room:join` is handled once the join has finished.
- `sessionId` stays in the payloads but its value is ignored; the server uses the room's open session.
- IDs are UUIDs (`targetSocketId`: string up to 64); `chat:send.body` up to 4000 characters after trim; `durationMinutes` up to 180; every `mediaState` field is optional.
- Who may send:

| Events | Allowed | Otherwise |
|---|---|---|
| `room:join` | active member of an active room; with `lurk: true` whoever may watch (spec 025) | `NOT_A_MEMBER`, `ROOM_NOT_FOUND`, `ROOM_CLOSED` |
| `room:leave`, `webrtc:*`, `screen-share:*` | anyone in the room, lurkers included; the signalling target must be in the same room (it may be a lurker) | `NOT_IN_ROOM`, `PEER_NOT_FOUND` |
| `participant:*`, `chat:send`, `reaction:*`, `goal:*` (spec 023), `question:*` (spec 024) | anyone in the room except lurkers | `NOT_IN_ROOM`, `READ_ONLY` |
| `room:close` | the host, in the room (also while lurking) | `NOT_IN_ROOM`, `NOT_HOST` |
| `room:phase:set`, `pomodoro:*` | whoever controls the room now (see "Timer, phase and control") | `NOT_IN_ROOM`, `NOT_CONTROLLER` |
- `room:join` for another room, or with another `lurk` value, first leaves the current one with the effects of `room:leave`.
- `room:close:error` goes only to a non-host who is in the room.
- `room:join` applies the same entry rule as `POST /api/rooms/:roomId/join`, so it can also ack `BANNED`, `INVITE_REQUIRED` or `ROOM_FULL`; it opens an attendance row if the user has none (agreed, spec 016). Spec 017: it also opens a session if none is open. With `lurk: true` it opens neither, needs no place (never `ROOM_FULL`), and closes the user's attendance if they have no other visible socket. Spec 025: with `lurk: true` it needs no member row (never `NOT_A_MEMBER`) and takes `inviteCode?` for a private room, sent again on every reconnect (`INVITE_INVALID` if it has expired); `sessionId` is optional.
- Known limit: the server does not inspect SDP. That a lurker only receives media is kept by the client.
- Status: implemented (specs 015, 016, 017, 018, 025; other notes that name a later spec are not covered)

### Presence and snapshot
- `room:join` also takes `status?: 'coding'|'reading'|'stuck'`, so a returning client keeps its status.
- After joining, the socket gets `room:snapshot` with the same object as the ack. On every reconnect: send `room:join` again and replace the room state with the snapshot; merge messages by `id`.
- **Client rule:** queue events that arrive between sending `room:join` and its snapshot, and apply them after the snapshot.
- One entry per user, however many tabs. A user who drops stays in the list with `connected: false`; after 30 s (up to 40 s) comes `participant:left`. Coming back earlier gives `participant:updated`.

| Server → client | Payload | When |
|---|---|---|
| `room:snapshot` | `RoomSnapshot` | to the joining socket |
| `participant:joined` | `{ roomId, participant: LiveParticipant }` | a user appears; not sent to the joining socket |
| `participant:updated` | `{ roomId, participant: LiveParticipant }` | any change of an existing entry, to the whole room |
| `participant:left` | `{ roomId, userId }` | the user left, was away too long, was kicked or banned (not when the room closes) |
| `room:viewers` | `{ roomId, count }` | the number of silent viewers changed; never who they are |

- **Deprecated, still sent for today's frontend, removed by a clean-up spec after 022:** `room:joined`, `room:user-joined`, `room:presence`, `room:user-left`, and server → client `participant:status`, `participant:media`, `participant:screen-share`, and `sessionId` in the `room:join` payload. Their lists hold connected users only, one entry per user.
- Status: implemented (spec 017)

### Timer, phase and control
- Both live in the database: they survive a server restart and a room that drops for a moment. They end with the session; a new one starts with phase `PROBLEM` and no timer.
- Count down from `endsAt`, corrected by `serverTime - Date.now()` taken when the snapshot arrives. The end is announced by `pomodoro:ended`, up to about 1 s after `endsAt`.
- Control: the host if in the room or away for less than 2 minutes; else the moderator who has been there longest; else the person who has been there longest. Only connected people count. `room:close` stays with the host.
- Server → client `room:controller` `{ roomId, controllerUserId: string|null }`: after people or roles change, and every 10 s. It may repeat the same value.
- When the session ends while viewers stay: `pomodoro:ended { roomId }` if a timer was cancelled, and `room:phase:changed` with `PROBLEM`.
- Status: implemented (spec 018)

### Chat lock, phases and room types
- Phases (spec 025): `PROBLEM`, `DISCUSSION`, `SOLUTION`, `SUMMARY`, in any order.
- Chat is locked only when the phase is `PROBLEM` and the live timer is not a break. During `short_break` and `long_break`, running or paused, chat is open in every phase. A focus timer does not lock chat.
- A room with `roomType: 'chill'` has no phase: `phase` is `null` in `RoomSnapshot` and the preview, `room:phase:changed` never comes, `room:phase:set` acks `INVALID_STATE`, chat is never locked. The timer works.
- Status: implemented (spec 025)

### Reliable chat
- `chat:send` also takes `clientMessageId?: UUID`, new for each message the user writes. `chat:new` has `clientMessageId: string|null`.
- No ack, or a drop before it: send the same message again with the same `clientMessageId`, as often as needed. If it was saved the first time, the ack returns that first message and nobody receives it twice. This works also while chat is locked. The chat limit counts retries.
- `INVALID_INPUT`: the id was used in another room. `MESSAGE_NOT_FOUND`: the first message has been deleted since.
- Status: implemented (spec 018b)

### Goals
| Client → server | Payload | Effect |
|---|---|---|
| `goal:set` | `{ roomId, goals: [{ id?, text }] }`, 1 to 3 goals, text 1 to 200 characters | replaces your whole list. Send the `id` of a goal you keep (its tick stays); without `id` it is new; one you leave out is deleted |
| `goal:toggle` | `{ roomId, goalId, done: boolean }` | sets your goal to `done` (the wanted value, not a flip) |

| Server → client | Payload | When |
|---|---|---|
| `goal:updated` | `{ roomId, userId, goals: Goal[] }` | that user's list changed; full list, to the whole room, you included. Replace, do not merge |
| `session:ended` | `{ roomId, sessionId }` | the session ended but the room is still open (only viewers are left): drop goals and questions. Not sent with `room:closed` |

- Goals belong to one session. They survive leaving and returning to it; the next session starts without goals, and after the end they cannot change.
- Status: implemented (spec 023)

### Questions
| Client → server | Payload | Effect |
|---|---|---|
| `question:ask` | `{ roomId, body (1 to 1000 characters), isAnonymous: boolean (required) }` | asks in the current session |
| `question:vote` | `{ roomId, questionId, vote: boolean }` | adds or removes your vote (the wanted value, not a flip); one per user, not on your own |
| `chat:send` | `{ ..., questionId? }` | the message is an answer to that question |
| `question:accept` | `{ roomId, questionId, messageId }` | accepts that answer, in place of an earlier one; the asker or whoever controls the room |

| Server → client | Payload | When |
|---|---|---|
| `question:updated` | `{ roomId, question: Question }` | a new or changed question, to the whole room, you included. Add or replace by `id` |
| `question:mine` | `{ roomId, askedIds, votedIds }` | your own full lists, only to your own sockets in the room, after you asked or voted |

- Asking, voting and accepting work in every phase and during focus. Answers follow the chat rule (`CHAT_LOCKED` in `PROBLEM`, chat limit).
- **Anonymity:** the server never sends who asked an anonymous question, who voted, or who accepted. Clients know their own questions only from `askedIds`. In a small room people may still guess; the UI should say so, and also that an answer to your own question shows your name.
- Answers are chat messages: `chat:new` has `questionId: string|null`. After a reconnect only answers among the last 50 messages come back; `answerCount` and `acceptedAnswer` are always complete.
- Questions belong to one session; drop them on `session:ended`.
- Status: implemented (spec 024)

### Deleting messages and questions
- Client → server `message:delete` `{ roomId, messageId }`: the sender, the host or a moderator; controlling the room is not enough. Lurkers `READ_ONLY`, others `NOT_YOUR_MESSAGE`, not in this room `MESSAGE_NOT_FOUND`. Repeating it acks ok.
- Server → client `message:deleted` `{ roomId, messageId }`, to the whole room: remove it by `id`. If it was an answer, `question:updated` follows.
- Client → server `question:delete` `{ roomId, questionId }`: the asker, the host or a moderator. Lurkers `READ_ONLY`, others `NOT_YOUR_QUESTION`, not in the current session `QUESTION_NOT_FOUND`. Repeating it acks ok.
- Server → client `question:deleted` `{ roomId, questionId }`, to the whole room: remove the question with its votes and accepted answer, also from your own `askedIds` and `votedIds`. Its answers stay as ordinary messages (`questionId` becomes `null`). It never says who removed it.
- Status: implemented (spec 026)

### Achievements
- Server → client `achievement:unlocked` `{ code, name, description, rarity }`: to every connected socket of the user who earned it, in a room or not, about 1 s after the event that earned it. It can rarely come twice; ignore a repeated `code`. Not sent later to someone who was offline.
- Status: implemented (spec 019b)

### Client → server
The Guard column is the spec 001 baseline; the section above adds to it and wins where they differ (spec 015).

| Event | Payload | Guard | Server emits |
|---|---|---|---|
| `room:join` | `{ roomId, sessionId, mediaState?: { isMicOn, isCameraOn, isScreenSharing }, lurk? }` | roomId, sessionId; room exists with `status = 'active'` (spec 010, implemented: otherwise emits nothing, also for lurkers; a DB error is logged as `[socket room:join]`) | self `room:joined`; if not lurk: others `room:user-joined`, room `room:presence` (no AI message since spec 004) |
| `room:leave` | `{ roomId }` | roomId | lurker: nothing; else others `room:presence` (if anyone left) and `room:user-left` |
| `room:phase:set` | `{ roomId, phase: 'PROBLEM'\|'DISCUSSION'\|'SOLUTION' }` | host | room `room:phase:changed` |
| `participant:status` | `{ roomId, status: 'coding'\|'reading'\|'stuck' }` | in room | room `participant:status` |
| `participant:media` | `{ roomId, isMicOn, isCameraOn }` | in room | room `participant:media` |
| `participant:screen-share` | `{ roomId, isScreenSharing }` | in room | room `participant:screen-share` |
| `chat:send` | `{ roomId, sessionId, body }` | non-empty trimmed body, DB insert ok | room `chat:new` (spec 006: emitted after the row is inserted; nothing on insert failure; no AI message since spec 004) |
| `reaction:send` | `{ roomId, messageId, reaction: '👍'\|'🤯'\|'❓'\|'🔥'\|'💯' }` | valid reaction, DB insert ok | room `reaction:new` |
| `reaction:remove` | `{ roomId, messageId, reaction }` | — | room `reaction:removed` |
| `pomodoro:start` | `{ roomId, sessionId?, cycleType?, durationMinutes? }` (defaults focus, 25) | host | room `pomodoro:sync` (running); at end room `pomodoro:ended { roomId, cycleType }` |
| `pomodoro:pause` | `{ roomId }` | host, running | room `pomodoro:sync` (paused, `endsAt: null`, `remainingMs`) |
| `pomodoro:resume` | `{ roomId }` | host, paused | room `pomodoro:sync` (running) |
| `pomodoro:cancel` | `{ roomId }` | host, a cycle exists | room `pomodoro:ended { roomId }` |
| `webrtc:offer` / `webrtc:answer` / `screen-share:offer` / `screen-share:answer` | `{ targetSocketId, roomId, description }` | — | target: same event `{ roomId, sourceSocketId, description }` |
| `webrtc:ice-candidate` / `screen-share:ice-candidate` | `{ targetSocketId, roomId, candidate }` | — | target: same event `{ roomId, sourceSocketId, candidate }` |
| `room:close` | `{ roomId }` | host | non-host: self `room:close:error { roomId, message: 'Only the room creator can close this room.' }`; host: room `room:closed`, then everyone is removed from the room (spec 006: also sets `left_at` on the room's open `session_participants`, same DB effect as `POST /api/rooms/:roomId/close`) |
| `disconnect` | — | was in a room | same as `room:leave` |

### Server → client payloads
- `room:joined`: `{ roomId, sessionId, participants: Participant[] (others, before self joined; for a lurker: all), selfSocketId, phase, pomodoroState: PomodoroState | null, isLurker }` (exactly these keys since spec 004)
- `room:user-joined`: `{ roomId, participant: Participant }`
- `room:presence`: `{ roomId, participants: Participant[] }`
- `room:user-left`: `{ roomId, socketId }`
- `room:phase:changed`: `{ roomId, phase }`
- `participant:status`: `{ roomId, socketId, userId, status }`
- `participant:media` / `participant:screen-share`: `{ roomId, participant: Participant }`
- `room:authors-cleared` (059 backend implemented, 060 frontend implemented): after account deletion commits, send only to the affected room `{ roomId, messageIds: string[] }` with 1–100 distinct IDs of retained visible room messages per batch. For matching messages and accepted answers clear senderUserId and senderAvatarUrl to null and set senderName to 'Deleted user'. Keep text. No user ID, name, question ID or anonymous asker information.
- `chat:new`: `{ id: <room_messages uuid> (spec 006; was a temp 'msg-…' id), roomId, sessionId, body, createdAt, senderUserId, senderName, senderAvatarUrl, messageType: 'text' }`
- `reaction:new`: `{ roomId, messageId, reaction, userId, username }`
- `reaction:removed`: `{ roomId, messageId, reaction, userId }`
- `pomodoro:sync`: `PomodoroState`
- `pomodoro:ended`: `{ roomId, cycleType? }`
- `room:closed`: `{ roomId, closedByUserId, message: 'The room host has closed this room.' }`. Closed by an admin (implemented, spec 055): `closedByUserId: null`, message `'An admin has closed this room.'`; show the message
- `room:close:error`: `{ roomId, message }`
- `member:removed`: `{ roomId, userId, reason: 'kicked' | 'banned' | 'left_group' }` (`left_group`: they left the group this room belongs to, or were removed from it, spec 033), only to the removed user's sockets in that room, which are then out of the room but still connected; the others get `room:presence` and `room:user-left` (implemented, spec 016b), and `participant:left` (spec 017)

# Release R2: groups, group chat, notifications, notes

## Shapes and codes (R2)
- `Person`: `{ userId, username, displayName, avatarUrl }`
- `GroupIcon`: `book|code|brain|rocket|flask|calculator|globe|leaf|music|puzzle|star|coffee`. `GroupColor`: `lilac|blue|green|amber|red|pink|teal|gray`. Keys only; the client draws them
- `GroupRole`: `'owner'|'moderator'|'member'`
- `GroupSummary`: `{ id, name, icon, color, memberCount, role: GroupRole (mine) }`
- `Group`: `{ id, name, icon, color, timeZone, ownerUserId, maxMembers: 12, members: [Person & { joinedAt, role: GroupRole }] (longest first), inviteLink: { code, expiresAt } | null, invitations: [{ person: Person, createdAt }] }`. `inviteLink` is `null` and `invitations` is `[]` for ordinary members

| Code | Status | When |
|---|---|---|
| `GROUP_NOT_FOUND` | 404 | unknown group, or the caller is not a member (same body) |
| `NOT_OWNER` | 403 | a moderator or member uses a command of the owner |
| `NOT_MODERATOR` | 403 | a member uses a command of the owner and the moderators (`'Only the owner or a moderator can do this.'`) |
| `GROUP_FULL` | 409 | the group has 12 members |
| `ALREADY_MEMBER` | 409 | inviting someone who is a member |
| `OWNER_MUST_HAND_OVER` | 409 | the owner leaves while others are in the group |
| `INVITE_INVALID` | 403 | the group link is expired, withdrawn, unknown or another group's |

- Status: implemented (spec 032)

## Groups
All need Bearer. Every path with `:groupId` answers 404 `GROUP_NOT_FOUND` to a non-member, unless noted.

### GET /api/groups
- Response: 200 `{ ok: true, groups: GroupSummary[] (by name), invitations: [{ group: { id, name, icon, color, memberCount }, invitedBy: Person | null, createdAt }] }` (invitations waiting for me)
- Status: implemented (spec 032)

### POST /api/groups
- Request: `{ name (1-60), icon: GroupIcon, color: GroupColor }`
- Response: 201 `{ ok: true, group: Group }`; the caller is the owner. The time zone is the caller's, and stays
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 032)

### GET /api/groups/:groupId
- Response: 200 `{ ok: true, group: Group }`
- Status: implemented (spec 032)

### PATCH /api/groups/:groupId
- Request: any of `{ name, icon, color }` (owner)
- Response: 200 `{ ok: true, group: Group }`
- Errors: 400; 403 `NOT_OWNER`
- Status: implemented (spec 032)

### GET /api/groups/:groupId/preview
- Request: query `inviteCode?`. For holders of a valid link, invited people and members
- Response: 200 `{ ok: true, group: { id, name, icon, color, memberCount, ownerName }, isMember, isFull }`
- Errors: with a bad code 403 `INVITE_INVALID`; without a code 404 `GROUP_NOT_FOUND`
- Status: implemented (spec 032)

### POST /api/groups/:groupId/join
- Request: `{ inviteCode? }`; not needed with a personal invitation
- Response: 200 `{ ok: true, group: Group }`, also if already a member
- Errors: 403 `INVITE_INVALID`; 404 `GROUP_NOT_FOUND` (no code, no invitation); 409 `GROUP_FULL`
- Status: implemented (spec 032)

### POST /api/groups/:groupId/leave
- Response: 200 `{ ok: true }`. The last member leaving deletes the group
- Errors: 409 `OWNER_MUST_HAND_OVER`
- Status: implemented (spec 032)

### PUT /api/groups/:groupId/owner
- Request: `{ userId }` (owner)
- Response: 200 `{ ok: true, group: Group }`
- Errors: 403 `NOT_OWNER`; 404 `MEMBER_NOT_FOUND`
- Status: implemented (spec 032)

### DELETE /api/groups/:groupId/members/:userId
- Request: owner or moderator. Also withdraws the invite link
- Response: 200 `{ ok: true }`
- Errors: 403 `NOT_MODERATOR` | `INVALID_TARGET` (yourself, the owner, or a moderator about another moderator); 404 `MEMBER_NOT_FOUND`
- Status: implemented (spec 032)

### PATCH /api/groups/:groupId/members/:userId
- Request: owner; `{ role: 'moderator' | 'member' }`. A moderator of a group may invite, remove ordinary members, delete messages and read reports in this group; it is no right in the group's room
- Response: 200 `{ ok: true, group: Group }`, also when nothing changes
- Errors: 400 `INVALID_INPUT`; 403 `NOT_OWNER` | `INVALID_TARGET` (yourself); 404 `MEMBER_NOT_FOUND`
- Status: implemented (spec 032)

### POST /api/groups/:groupId/invite-link
- Request: owner or moderator; no body. Replaces an older link
- Response: 201 `{ ok: true, inviteLink: { code, expiresAt } }` (7 days, any number of people)
- Errors: 403 `NOT_MODERATOR`
- Status: implemented (spec 032)

### DELETE /api/groups/:groupId/invite-link
- Response: 200 `{ ok: true }`, also when there is none (owner or moderator)
- Errors: 403 `NOT_MODERATOR`
- Status: implemented (spec 032)

### POST /api/groups/:groupId/invitations
- Request: `{ username }` (owner or moderator)
- Response: 201 `{ ok: true }`, or 200 if already invited
- Errors: 403 `NOT_MODERATOR`; 404 `USER_NOT_FOUND`; 409 `ALREADY_MEMBER` | `GROUP_FULL`; 429 `RATE_LIMITED` (20 per 10 minutes)
- Status: implemented (spec 032)

### DELETE /api/groups/:groupId/invitations/:userId
- Request: the owner or a moderator (take back) or the invited person (decline)
- Response: 200 `{ ok: true }`, also when repeated
- Errors: 403 `NOT_MODERATOR` (a member, about someone else)
- Status: implemented (spec 032)

### GET /api/groups/:groupId/room
- Response: 200 `{ ok: true, room: Room | null }` (the group's active room, with `state` and `participantCount` as in lists)
- Status: implemented (spec 033)

### POST /api/groups/:groupId/room
- Request: any member; no body
- Response: 201 `{ ok: true, room: Room }`, or 200 if it is open already. Private, 12 places, host = the owner of the group. It opens no session; go on with `POST /api/rooms/:roomId/join`
- Status: implemented (spec 033)

### GET /api/groups/:groupId/last-session
- Response: 200 `{ ok: true, lastSession: { sessionId, startedAt, endedAt, goalsDone, goalsTotal, questions: { total, answered }, participants: [Person & { focusMinutes }] (group members who attended, by arrival), guestCount } | null }`. The newest ended session of the group's room with at least 1 minute of study; measured, never written by anyone
- Status: implemented (spec 033)

### GET /api/groups/:groupId/streak
- Response: 200 `{ ok: true, streak: { weeks: number, thisWeek: boolean, timeZone } }`. A week (Monday to Sunday in the group's time zone) counts when, in one session of the group's room, at least two members were there together for 10 minutes. `weeks` stays until the end of this week if `thisWeek` is false. It moves about 1 s after someone leaves or a focus timer completes
- Status: implemented (spec 033)

### Weekly goal and challenge
- **What is measured:** the time a completed focus timer ran in the group's room while at least two members were there. Time on the clock, not added up per person; no answer holds one person's minutes. It moves about 1 s after a timer completes, without a live event: load again on focus. Say "timer time together", not "effort"
- `GroupWeek`: `{ startsAt, endsAt, timeZone, minutes, goalMinutes: number | null }` (Monday to Sunday in the group's time zone)
- `GroupChallenge`: `{ startsAt, endsAt (7 days later), state: 'running'|'ended'|'stopped', asOf, us: { minutes }, them: { name, icon, color, minutes }, ourMinutesNow: number | null (only while running), outcome: 'won'|'lost'|'tie'|null (only when ended) }`
- Both `minutes` are as of `asOf`, the end of the last finished block of 24 hours, at first the start with 0 and 0. Compare only these two and show `asOf`; `ourMinutesNow` is ahead of the other side. At most 240 minutes count per block. `ended` comes one minute after `endsAt`
- The owner passes the code on outside the app. Who does not want to play leaves it unopened; nobody is told
- `group:changed` comes when the goal, the code or the challenge changes
- `CHALLENGE_INVALID`: 403, the code is expired, withdrawn, used or unknown. `CHALLENGE_RUNNING`: 409, my group is in a challenge. `INVALID_TARGET` here: 403, my group's own code
- Status: implemented (spec 049)

### GET /api/groups/:groupId/week
- Response: 200 `{ ok: true, week: GroupWeek }`
- Status: implemented (spec 049)

### PUT /api/groups/:groupId/weekly-goal
- Request: owner; `{ minutes: whole number 30-2400 | null }`. Stays for the following weeks; `null` is no goal
- Response: 200 `{ ok: true, week: GroupWeek }`
- Errors: 400 `INVALID_INPUT`; 403 `NOT_OWNER`
- Status: implemented (spec 049)

### GET /api/groups/:groupId/challenge
- Response: 200 `{ ok: true, challenge: GroupChallenge | null, link: { code, expiresAt } | null }`. The newest challenge, until 7 days after it is over. `link` is `null` for everyone but the owner
- Status: implemented (spec 049)

### POST /api/groups/:groupId/challenge/link
- Request: owner; no body. Replaces an older code
- Response: 201 `{ ok: true, link: { code, expiresAt } }` (7 days, for one group)
- Errors: 403 `NOT_OWNER`; 409 `CHALLENGE_RUNNING`
- Status: implemented (spec 049)

### DELETE /api/groups/:groupId/challenge/link
- Response: 200 `{ ok: true }`, also when there is none (owner)
- Errors: 403 `NOT_OWNER`
- Status: implemented (spec 049)

### GET /api/groups/:groupId/challenge/preview
- Request: owner; `:groupId` is **my** group, the one that would take part; query `code`
- Response: 200 `{ ok: true, from: { name, icon, color } }`
- Errors: 403 `NOT_OWNER` | `CHALLENGE_INVALID` | `INVALID_TARGET`; 409 `CHALLENGE_RUNNING`
- Status: implemented (spec 049)

### POST /api/groups/:groupId/challenge/accept
- Request: owner; `:groupId` is my group; `{ code }`. It starts at once. My group's name, icon, colour and total become visible to the other group: say so before
- Response: 201 `{ ok: true, challenge: GroupChallenge }`
- Errors: as the preview; 400 `INVALID_INPUT`
- Status: implemented (spec 049)

### POST /api/groups/:groupId/challenge/stop
- Request: the owner of either group; no body. Ends it for both, without a winner
- Response: 200 `{ ok: true, challenge: GroupChallenge }`
- Errors: 403 `NOT_OWNER`; 409 `INVALID_STATE` (none is running)
- Status: implemented (spec 049)

### Live changes of a group
- Server → client `group:changed` `{ groupId }`, to every connected socket of all members and of the person it is about, in a room or not: load the group and the list again. A 404 then means: you are no longer in it
- Status: implemented (spec 032)

## Group chat and mentions
- `Mention`: `{ userId, username }`. Every message, in rooms and groups, has `mentions: Mention[]` (spec 034): in `chat:new` and its ack, `RoomSnapshot.messages`, the join response and message pages
- `GroupMessage`: `{ id, groupId, body, createdAt, senderUserId, senderName, senderAvatarUrl, mentions: Mention[] }`; a deleted account as in rooms
- **Sending a mention:** `mentionIds?: UUID[]` (≤10) in `chat:send` and in `POST /api/groups/:groupId/messages`. The text must contain `@<username>` of each one (case does not matter). The server silently drops ids of people who cannot read that place, of yourself, and of names that are not in the text; `mentions` in the answer shows who is left. Can be mentioned: in a group its members; in a room its active members, and the members of the group it belongs to
- Status: implemented (spec 034)

### GET /api/groups/:groupId/messages
- Request: query `before?`: id of a message in this group
- Response: 200 `{ ok: true, messages: GroupMessage[] (50, oldest first), hasMore }`. Paging as in `GET /api/rooms/:roomId/messages`
- Errors: 400; 404 `GROUP_NOT_FOUND` | `MESSAGE_NOT_FOUND`
- Status: implemented (spec 034)

### POST /api/groups/:groupId/messages
- Request: `{ body (1-4000), clientMessageId: UUID, mentionIds? }`
- Response: 201 `{ ok: true, message: GroupMessage }`; 200 with the first message when the `clientMessageId` was used here before, so an unanswered request can simply be repeated
- Errors: 400 `INVALID_INPUT` (also an id used in another place); 404 `GROUP_NOT_FOUND` | `MESSAGE_NOT_FOUND` (the first message was deleted); 429 `RATE_LIMITED` (5 per 5 s, together with room chat)
- Status: implemented (spec 034)

### DELETE /api/groups/:groupId/messages/:messageId
- Request: the sender, or the owner or a moderator of the group
- Response: 200 `{ ok: true }`, also when repeated
- Errors: 403 `NOT_YOUR_MESSAGE`; 404 `GROUP_NOT_FOUND` | `MESSAGE_NOT_FOUND`
- Status: implemented (spec 034)

### GET /api/groups/:groupId/reports
- Request: the owner or a moderator of the group
- Response: 200 `{ ok: true, reports }`, as `GET /api/rooms/:roomId/reports`
- Errors: 403 `NOT_MODERATOR`
- Status: implemented (spec 034)

### Live group chat
- Server → client `group:message` `{ groupId, message: GroupMessage, clientMessageId }` and `group:message:deleted` `{ groupId, messageId }`, to every connected socket of the members, the sender included, in a room or not. Add or remove by `id`. After a reconnect load the pages again; events are not repeated
- Status: implemented (spec 034)

## Notifications
- `NotificationType`: `mention|question_answered|answer_accepted|group_session_started|group_invited`; spec 036 adds `note_public_asked` (someone asks to make my words public; `noteId` is set); spec 044 adds `board_question_answered` (someone answered my question on the board; `boardQuestionId` is set, `room` is `null`)
- `Notification`: `{ id, type, createdAt, isRead, actor: Person | null, room: { id, slug, title } | null, group: { id, name, icon, color } | null, messageId: string | null, questionId: string | null, noteId: string | null (spec 036), boardQuestionId: string | null (spec 044) }`. It never holds text of a message
- `actor` is always `null` for `answer_accepted`: do not guess who accepted. For the other types `null` means a deleted account. `room` and `group` are `null` when I can no longer enter them
- **Private to me.** `question_answered` and `board_question_answered` show that I am the asker, also of an anonymous question. Never show it where others can see my screen without my click (no toast)
- Status: implemented (spec 035)

### GET /api/notifications
- Request: Bearer; query `before?`: id of one of my notifications
- Response: 200 `{ ok: true, notifications: Notification[] (20, newest first), hasMore, unread: number }`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 035)

### POST /api/notifications/read
- Request: Bearer; `{ ids: UUID[] (1-100) }` or `{ all: true }`
- Response: 200 `{ ok: true, unread: number }`; ids that are not mine are ignored
- Status: implemented (spec 035)

### GET /api/notifications/settings
- Request: Bearer
- Response: 200 `{ ok: true, settings: Record<NotificationType, boolean> }` (all `true` at first)
- Status: implemented (spec 035)

### PUT /api/notifications/settings
- Request: Bearer; any part of `settings`, e.g. `{ mention: false }`. Off: new ones of this type are not made at all
- Response: 200, as the `GET`
- Errors: 400 `INVALID_INPUT` (unknown type)
- Status: implemented (spec 035)

### Live notifications
- Server → client `notification:new` `{ notification: Notification, unread }` and `notification:read` `{ unread }`, only to my own sockets, in a room or not. Put `notification` into the list by `id` and do not load again because of it: it is sent just before it is saved. Load the list after a reconnect
- Status: implemented (spec 035)

## Notes
- `Contributor`: `{ userId: string | null, displayName, avatarUrl: string | null }`; a deleted account is `userId: null`, `displayName: 'Deleted user'`
- `Note`: `{ id, body, saidAt, createdAt, contributor: Contributor, pinnedBy: Person, question: { body } | null, group: { id, name } | null (where it is or could be shared), share: 'private'|'group', publicStatus: 'none'|'asked'|'agreed'|'declined', post: { id, title } | null (spec 045: the post it is attached to) }`. For everyone but the pinner `publicStatus` is `'none'` and `post` is `null`, also when the note is in a post
- `PublicNote`: `{ id, body, saidAt, contributor: Contributor, pinnedBy: Person }`, never the question, room or group
- **Who asked the question of an answer is never sent,** for named questions either. Do not show that it is missing
- A note points to a message. When the message is deleted, the note is gone from every list
- Spec 045: a note can be a quote in one post. It is then shown publicly only there, and its `publicStatus` is about that post
- `NOTE_NOT_FOUND` is 404 `'Note not found.'`, the same for an unknown note and one the caller may not use
- Status: implemented (spec 036)

### POST /api/notes
- 059 (implemented): leaving or being removed clears the pinner's group share for that group. Rejoining requires explicit sharing again.
- Request: Bearer; `{ messageId, share?: 'private'|'group' = 'private' }`. A text message or answer that I can read now; `group` only for a message of a group's chat or room, as a member of that group
- Response: 201 `{ ok: true, note: Note }`, or 200 with the existing note if I pinned it before
- Errors: 400 `INVALID_INPUT`; 404 `MESSAGE_NOT_FOUND`
- Status: implemented (spec 036)

### GET /api/notes
- Request: Bearer; query `before?`: id of the last note I have
- Response: 200 `{ ok: true, notes: Note[] (mine, 20, newest first), hasMore }`
- Status: implemented (spec 036)

### GET /api/groups/:groupId/notes
- Request: members; query `before?`
- Response: 200 `{ ok: true, notes: Note[] (shared by current members, 20, newest first), hasMore }`
- Errors: 404 `GROUP_NOT_FOUND`
- Status: implemented (spec 036)

### GET /api/notes/public
- Request: Bearer; query `before?`
- Response: 200 `{ ok: true, notes: PublicNote[] (20, last agreed first), hasMore }`
- Status: implemented (spec 036)

### GET /api/notes/about-me
- Request: Bearer
- Response: 200 `{ ok: true, notes: [{ id, body, saidAt, pinnedBy: Person, publicStatus: 'asked'|'agreed'|'declined', post: { id, title, version } | null (spec 045: the post it would be quoted in; let me read it before I agree) }] }`: my words that someone wants to make public, or did (newest first, ≤100)
- Status: implemented (spec 036)

### PATCH /api/notes/:noteId
- Request: the pinner; exactly one of `{ share: 'private'|'group' }` or `{ public: boolean }`. `public: true` asks the contributor; for my own words it is public at once
- Response: 200 `{ ok: true, note: Note }`
- Errors: 400; 404 `NOTE_NOT_FOUND`; 409 `INVALID_STATE` (the contributor said no, or has no account any more); 429 `RATE_LIMITED` (20 requests a day)
- Status: implemented (spec 036)

### PUT /api/notes/:noteId/consent
- Request: the contributor; `{ agree: boolean, postVersion?: number }`, at any time, also to take it back. Spec 045: to agree to a note with a `post`, send the `version` I read
- Response: 200 `{ ok: true, publicStatus: 'agreed'|'declined' }`
- Errors: 404 `NOTE_NOT_FOUND`; 409 `POST_CHANGED` (spec 045: the post was edited since; load `about-me` again)
- Status: implemented (spec 036)
- Status: requested (by fe, spec 048): optional `postId?: string` beside `postVersion`, so the consent applies only to the post I read

### DELETE /api/notes/:noteId
- Request: the pinner
- Response: 200 `{ ok: true }`
- Errors: 404 `NOTE_NOT_FOUND`
- Status: implemented (spec 036)

# Release R3: community

## Following and the study feed
All need Bearer.
- `ActivityKind`: `sessions|goals|achievements|notes`. `Sharing`: `Record<ActivityKind, boolean>`, all `false` at first
- `FeedItem`: `{ id, at, person: Person }` plus, by `kind`:
  - `{ kind: 'sessions', studyMinutes, focusMinutes, topic: { id, name } | null }`
  - `{ kind: 'goals', count }` (goals reached in one session)
  - `{ kind: 'achievements', code, name, rarity }`
  - `{ kind: 'notes', note: PublicNote | null, post: PostCard | null }`: exactly one of them is set (`post`: spec 045)
- `SocialProfile`: `{ person: Person, isMe, isFollowing, followsMe, canFollow, isRemoved (I removed them), counts: { followers, following } | null, desk: Slots | null }` (`desk`: spec 051, see "Study desk"; `null` has more than one reason, so show nothing in its place)
- `FollowEntry`: `{ person: Person, since }`
- **Paging in this section:** 20 per page, newest first. Send the received `nextCursor` as `before`; `null` means the last page. Do not read or build a cursor. A bad one is 400 `INVALID_INPUT`
- **Sharing** is off until its owner switches a kind on, and shows only what happens from then on. Anyone signed in can follow a person who shares something, so say that at the switches. Off: gone from every feed with the next request; followers stay
- Sessions and goals appear after the session has ended, and only from public rooms. Do not name a room, and do not say or guess that something is missing
- `canFollow: false` with `counts: null` has more than one reason; the UI says only "You can't follow this person right now."

| Code | Status | When |
|---|---|---|
| `CANNOT_FOLLOW` | 403 | the person shares nothing, or removed me (same body, `'You cannot follow this person right now.'`) |
| `FOLLOW_LIMIT` | 409 | I follow 500 people |

- `INVALID_TARGET` here: 403, myself. `USER_NOT_FOUND`: 404, no such account
- Status: implemented (spec 042)

### GET /api/social/sharing
- Response: 200 `{ ok: true, sharing: Sharing }`
- Status: implemented (spec 042)

### PUT /api/social/sharing
- Request: any part of `Sharing`, at least one key
- Response: 200, as the `GET`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 042)

### GET /api/social/people/:userId
- Response: 200 `{ ok: true, profile: SocialProfile }`
- Errors: 400; 404 `USER_NOT_FOUND`
- Status: implemented (spec 042)

### PUT /api/social/following/:userId
- Response: 200 `{ ok: true }`, also when I follow them already
- Errors: 400; 403 `CANNOT_FOLLOW` | `INVALID_TARGET`; 404 `USER_NOT_FOUND`; 409 `FOLLOW_LIMIT`; 429 `RATE_LIMITED` (20 tries per 10 minutes)
- Status: implemented (spec 042)

### DELETE /api/social/following/:userId
- Response: 200 `{ ok: true }`, also when repeated
- Status: implemented (spec 042)

### GET /api/social/following
- Request: query `before?`
- Response: 200 `{ ok: true, people: FollowEntry[], nextCursor: string | null }` (people I follow; only mine)
- Status: implemented (spec 042)

### GET /api/social/followers
- Request and response: as `GET /api/social/following`, for people who follow me
- Status: implemented (spec 042)

### DELETE /api/social/followers/:userId
- Response: 200 `{ ok: true }`. They stop following me and cannot follow me again until I allow it. Also works before they ever followed. They are not told
- Errors: 400; 403 `INVALID_TARGET`; 404 `USER_NOT_FOUND`
- Status: implemented (spec 042)

### GET /api/social/removed
- 059 (implemented): suspension does not change this private list or its pagination.
- Request and response: as `GET /api/social/following`, for people I removed
- Status: implemented (spec 042)

### DELETE /api/social/removed/:userId
- Response: 200 `{ ok: true }`, also when repeated. They may follow me again, but do not yet
- Status: implemented (spec 042)

### GET /api/social/feed
- Request: query `before?`
- Response: 200 `{ ok: true, items: FeedItem[], nextCursor: string | null }`: what the people I follow share, never my own. No live event; load again on focus. Drop an item whose `id` you already have
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 042)

## Study buddies
All need Bearer.
- `DayPart`: `morning` (05-12) `|afternoon` (12-17) `|evening` (17-22) `|night` (22-05), on my own clock
- `Buddy`: `{ person: Person, topics: [{ id, name }] (at least 1), level: 'beginner'|'intermediate'|'advanced'|null, dayPart: DayPart | null }`: only what we have in common, `null` if we do not share it. Best match first; say it in words ("You both study Graphs", "You both usually study in the evening")
- `Buddies`: `{ on: boolean, reason: 'off'|'not_sharing'|'no_topics'|'none'|null, people: Buddy[] (≤5), nextAt: string | null }`. `reason` is `null` when there are people. `not_sharing`: switch on a kind in `Sharing` first. `no_topics`: fill in onboarding. `none`: nobody to suggest right now; do not guess why. `nextAt`: when a new list can be made, `null` if I have none yet
- Off until I switch it on. Say at the switch: other people who take part can see my name and the topics, level and part of the day we share; the part of the day comes only from public rooms, from now on
- A list stays for a week (a day if it is empty) and can get shorter. There is no next page and no refresh
- To act on one: follow (`PUT /api/social/following/:userId`), dismiss, or invite to my group by username (`POST /api/groups/:groupId/invitations`)

### GET /api/social/buddies
- Response: 200 `{ ok: true, buddies: Buddies }`
- Status: implemented (spec 043)

### PUT /api/social/buddies
- Request: `{ on: boolean }`. Off hides me from everyone with their next request
- Response: 200 `{ ok: true, on }`; load the list again
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 043)

### DELETE /api/social/buddies/:userId
- Response: 200 `{ ok: true }`, for any id, also when repeated. The person is never suggested to me again and is not told; the place stays empty until `nextAt`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 043)

## Ranking among friends
All need Bearer.
- Friends are two people who follow each other. Only those who switched the ranking on see it and are in it; off at first
- `Ranking`: `{ on: boolean, week: { startsAt, endsAt }, me: { minutes, place: 1|2|3|null } | null, top: [{ person: Person, isMe, minutes, place: 1|2|3 }] }`. `me` is `null` when off. Equal minutes share a place, so `top` can be longer than 3; it is empty with fewer than two people to compare
- `me.place: null`: show my minutes and no place. Do not say "last" or guess how many others there are
- Minutes: completed focus timers in all rooms (public, unlisted, private and group rooms), after the session has ended, since I switched it on, at most 240 a UTC day. One total: nothing says or hints which part was private. The week starts on Monday 00:00 UTC for everyone. Say all this at the switch, and that friends who take part can see my name and that total, never where, and can tell from it that I studied, also in private
- The export key `social` gains `ranking` (since when it is on)

### GET /api/social/ranking
- Response: 200 `{ ok: true, ranking: Ranking }`. No live event; load again on focus
- Status: implemented (spec 050)

### PUT /api/social/ranking
- Request: `{ on: boolean }`. Off takes me out of everyone's ranking with their next request; on again starts at 0
- Response: 200 `{ ok: true, on }`; load the ranking again
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 050)

## Study desk
All need Bearer. Six places for items I earned by studying. Items are decoration: they cannot be bought and give nothing.
- `DeskItem`: `{ key, name, emoji }`. `Slots`: exactly 6 entries, `DeskItem | null`
- `Desk`: `{ slots: Slots, isVisible, badgeItems: [DeskItem & { badgesNeeded, isMine }], surprises: { on, oneIn: 3, found: [DeskItem & { foundAt }] (newest first), left: number } }`
- `isVisible` is off at first. On: `SocialProfile.desk` shows the six places to everyone who can see my two counts, so only while I share something. Say so at the switch; dates and items that are not placed are never shown
- **Surprise items:** once a day (my own day), when I have completed a focus timer, there is a 1 in `oneIn` chance to find one of the items I do not have yet. Say this in words next to the switch, with `left`. No countdown, no "almost", no "come back tomorrow", and no word about a day without a find: the API does not report one
- No live event: load the desk again after a session. The export key `progress` gains `desk` (places, switches, all draws)

### GET /api/users/desk
- Response: 200 `{ ok: true, desk: Desk }`
- Status: implemented (spec 051)

### PUT /api/users/desk
- Request: any part of `{ slots: (key | null)[6], isVisible: boolean, surprisesOn: boolean }`; `slots` is always all six places
- Response: 200, as the `GET`
- Errors: 400 `INVALID_INPUT` (also an item I do not have, or one placed twice; nothing is saved)
- Status: implemented (spec 051)

## Share links
A link that shows one badge, or some badges and numbers, to anyone who has it. The first three endpoints need Bearer, the last one does not.
- `Share`: `{ name: string | null, badges: [{ name, description, rarity }], studyMinutes: number | null, focusMinutes: number | null, streakDays: number | null, asOf: 'YYYY-MM-DD' (UTC) }`. `null`: not ticked, so show nothing in its place. `name` is the display name, also `null` if I have none; plain text
- `ShareLink`: `{ code, createdAt, share: Share }`: `share` is exactly what a visitor sees
- Numbers and choice are those of the day it was made and never change; only `name` follows my display name. Minutes include private rooms, as one total: say so at the tick
- Say before making one: anyone with the link can see this without an account, until I take it back; a copy or screenshot stays. The page that shows a share needs its own `noindex`
- The export key `progress` gains `shares`. Deleting the account ends all links

| Code | Status | When |
|---|---|---|
| `SHARE_NOT_FOUND` | 404 | unknown, malformed or taken back, or the account is gone (`'This link does not work.'`); do not guess which |
| `SHARE_LIMIT` | 409 | I have 10 links |

### GET /api/users/shares
- Response: 200 `{ ok: true, shares: ShareLink[] (≤10, newest first) }`
- Status: implemented (spec 052)

### POST /api/users/shares
- Request: `{ showName: boolean, badges: string[] (codes of badges I earned, no repeats), studyMinutes: boolean, focusMinutes: boolean, streakDays: boolean }`, all fields, with at least one badge or number
- Response: 201 `{ ok: true, link: ShareLink }`
- Errors: 400 `INVALID_INPUT`; 409 `SHARE_LIMIT`
- Status: implemented (spec 052)

### DELETE /api/users/shares/:code
- Response: 200 `{ ok: true }`, for any code, also when repeated. The link stops working with the next request
- Status: implemented (spec 052)

### GET /api/shares/:code
- Request: no account needed; a token or cookie is ignored
- Response: 200 `{ ok: true, share: Share }`. Headers on every answer: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`
- Errors: 404 `SHARE_NOT_FOUND`; 429 `RATE_LIMITED` (60 per minute and IP)
- Status: implemented (spec 052)

## Question board
All need Bearer. Questions that found no answer in their room, put here by the person who asked.
- `BoardQuestion`: `{ id, body, topic: { id, name }, isAnonymous, author: Contributor | null, publishedAt, answerCount, acceptedAnswer: BoardAnswer | null, isMine, isCovered }`
- `BoardAnswer`: `{ id, body, author: Contributor, createdAt, isAccepted, isMine, isCovered }`. An answer always shows who wrote it, also when I answer my own anonymous question: say so there
- `author` is `null` for every anonymous question, also for its asker; only `isMine` tells me that it is mine. Never show `isMine` of an anonymous question where others can see my screen without my click
- `isCovered`: several people reported it. Show a cover ("Reported by several people. Show anyway") and the text only after a click
- The board never says which room or group a question came from. Do not guess, and do not say that something is missing
- Before publishing, show the text to edit and say: everyone signed in can read it; take out names; people from the room may recognise it; withdraw it before you delete your account, because it stays afterwards without your name
- Paging and `nextCursor` as in "Following and the study feed". No live event; load again on focus

| Code | Status | When |
|---|---|---|
| `ANSWER_NOT_FOUND` | 404 | not an answer on this question or on the board now |
| `NOT_YOUR_ANSWER` | 403 | I neither wrote the answer nor asked the question |
| `ALREADY_ANSWERED` | 409 | I cannot add another answer to this question (`'You cannot add another answer to this question.'`; do not guess why) |

- `QUESTION_NOT_FOUND` here: 404 `'Question not found.'`
- Status: implemented (spec 044)

### GET /api/board/publishable
- Response: 200 `{ ok: true, questions: [{ questionId, body, isAnonymous, askedAt, answerCount, topic: { id, name } | null (a suggestion), room: { id, slug, title } | null (null if I can no longer enter it) }] }`: my own questions without an accepted answer, from ended sessions, not on the board (newest first, ≤50). Only for me
- Status: implemented (spec 044)

### GET /api/board/questions
- Request: query `topicId?`, `unanswered?=true` (no answer yet), `mine?=true`, `before?`
- Response: 200 `{ ok: true, questions: BoardQuestion[] (20, newest first), nextCursor: string | null }`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 044)

### POST /api/board/questions
- Request: the asker; `{ questionId (from publishable), body (1-1000 characters, as I want it shown), topicId (from GET /api/topics or the suggestion) }`. Anonymous if it was asked so in the room; this cannot be changed
- Response: 201 `{ ok: true, question: BoardQuestion }`, or 200 with the unchanged one if it is on the board already
- Errors: 400; 404 `QUESTION_NOT_FOUND` (also for someone else's); 409 `INVALID_STATE` (the session still runs, or an answer was accepted); 429 `RATE_LIMITED` (5 a day)
- Status: implemented (spec 044)

### GET /api/board/questions/:id
- Request: query `before?` (pages of answers)
- Response: 200 `{ ok: true, question: BoardQuestion, answers: BoardAnswer[] (20, newest first; the accepted one is among them and also in `question`), nextCursor: string | null }`
- Errors: 400; 404 `QUESTION_NOT_FOUND`
- Status: implemented (spec 044)

### DELETE /api/board/questions/:id
- Request: the asker. Withdraws the question and erases all its answers; say how many. To change the text, withdraw and publish again
- Response: 200 `{ ok: true }`
- Errors: 403 `NOT_YOUR_QUESTION`; 404 `QUESTION_NOT_FOUND`
- Status: implemented (spec 044)

### POST /api/board/questions/:id/answers
- Request: `{ body (1-4000 characters) }`. One answer per person; to change it, delete it and answer again
- Response: 201 `{ ok: true, answer: BoardAnswer }`
- Errors: 400; 404 `QUESTION_NOT_FOUND`; 409 `ALREADY_ANSWERED`; 429 `RATE_LIMITED` (10 per 10 minutes)
- Status: implemented (spec 044)

### PUT /api/board/questions/:id/accepted
- Request: the asker; `{ answerId }`, in place of an earlier one
- Response: 200 `{ ok: true, question: BoardQuestion }`
- Errors: 400; 403 `NOT_ASKER`; 404 `QUESTION_NOT_FOUND` | `ANSWER_NOT_FOUND`
- Status: implemented (spec 044)

### DELETE /api/board/answers/:id
- Request: who wrote it, or the asker of the question. Removed by the asker, its author cannot answer that question again and is not told
- Response: 200 `{ ok: true }`
- Errors: 403 `NOT_YOUR_ANSWER`; 404 `ANSWER_NOT_FOUND`
- Status: implemented (spec 044)

## Posts
All need Bearer. A title and the author's own text, with notes as quotes.
- `PostCard`: `{ id, title, excerpt (the first 300 characters of the text), author: Person, publishedAt, editedAt: string | null, helpfulCount, isCovered }`
- `Post`: `{ id, title, body, version, author: Person, publishedAt, editedAt: string | null, quotes: PublicNote[], notes: Note[] | null, helpfulCount, isMarked, canMark, isCovered }`. `notes` is there only for the author: all attached notes, also those not shown, with `publicStatus`
- `title` and `body` are plain text: never render them as HTML or markdown; keep the line breaks
- **Other people's words appear only while they agree.** Quotes can come and go. Do not say to readers that one is missing, and never name a room, group or question
- Before making a post, say: everyone signed in can read it at once; each quoted person is asked first. Before saving a new title or text, say: the people quoted are asked again, and their words are hidden until they agree
- `isCovered` as in "Question board". `helpfulCount` counts marks from accounts that were at least 7 days old. Paging and `nextCursor` as in "Following and the study feed". No live event; load again on focus

| Code | Status | When |
|---|---|---|
| `POST_NOT_FOUND` | 404 | no such post (`'Post not found.'`) |
| `NOT_YOUR_POST` | 403 | I am not its author |
| `POST_CHANGED` | 409 | I agree to a version that is no longer the current one |

- Status: implemented (spec 045)

### GET /api/posts
- Request: query `mine?=true`, `before?`
- Response: 200 `{ ok: true, posts: PostCard[] (20, newest first), nextCursor: string | null }`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 045)

### GET /api/posts/notable
- Response: 200 `{ ok: true, posts: PostCard[] (≤5) }`: published in the last 7 days, marked helpful by at least 5 people, most marks first, one per author. Empty when nothing qualifies: show no section, or the newest posts under the name "Newest"
- Status: implemented (spec 045)

### POST /api/posts
- Request: `{ title (1-120 characters), body (1-10000), noteIds (1-10 of my notes) }`. Public at once
- Response: 201 `{ ok: true, post: Post }`
- Errors: 400; 404 `NOTE_NOT_FOUND`; 409 `INVALID_STATE` (a note whose contributor said no or has no account, or that is in another post); 429 `RATE_LIMITED` (5 a day)
- Status: implemented (spec 045)

### GET /api/posts/:id
- Response: 200 `{ ok: true, post: Post }`
- Errors: 400; 404 `POST_NOT_FOUND`
- Status: implemented (spec 045)

### PATCH /api/posts/:id
- Request: the author; any of `{ title, body, noteIds (the full new set, 1-10) }`
- Response: 200 `{ ok: true, post: Post }`
- Errors: as for making one; 403 `NOT_YOUR_POST`; 404 `POST_NOT_FOUND`; 429 `RATE_LIMITED` (20 a day)
- Status: implemented (spec 045)

### DELETE /api/posts/:id
- Request: the author. The notes stay in my notes and are no longer public
- Response: 200 `{ ok: true }`
- Errors: 403 `NOT_YOUR_POST`; 404 `POST_NOT_FOUND`
- Status: implemented (spec 045)

### PUT /api/posts/:id/helpful
- Response: 200 `{ ok: true, isMarked: true, isCounted, helpfulCount }`, also when repeated. `isCounted: false`: my account was younger than 7 days
- Errors: 403 `INVALID_TARGET` (my own post, or one with my words attached); 404 `POST_NOT_FOUND`; 429 `RATE_LIMITED` (30 a day)
- Status: implemented (spec 045)

### DELETE /api/posts/:id/helpful
- Response: 200 `{ ok: true, isMarked: false, helpfulCount }`, also when repeated
- Errors: 404 `POST_NOT_FOUND`
- Status: implemented (spec 045)

# Administration
All need Bearer. An admin is a user with `role: 'admin'` (`SessionUser`). For everyone else every path under `/api/admin` is 403 `NOT_ADMIN`, unknown ones and bad input too. The role is read anew for each request: after a `NOT_ADMIN`, load `GET /api/auth/me` and leave the admin pages.
- Every command needs a `reason` (or `note`) of 1 to 500 characters. It is written to the log, which all admins can read. A command that changes nothing answers 200 and writes no log line.
- `AdminReport`: `{ id, status: 'open'|'resolved'|'dismissed', targetType: 'message'|'question'|'user' (044: 'board_question'|'board_answer', 045: 'post'), targetId, reason, content: string|null (the text when it was reported), contentState: 'visible'|'hidden'|'gone'|null (null for a user), isAnonymous, reportedUser: Person|null, room: { id, slug, title, visibility, status }|null, group: { id, name }|null (034), createdAt, handledBy: Person|null, handledAt: string|null, note: string|null }`
- The reporter is never shown. For an anonymous question `reportedUser` is `null` and nothing leads to the author, for admins too: do not offer to suspend anyone there. Otherwise `null` is a deleted account
- Reports about me are not in my list, and their ids are 404. Say so on the page
- `AdminUser`: `{ person: Person, role: 'user'|'admin', createdAt, suspension: { until: string|null }|null (055b) }`. Never an email
- `AdminAction`: `{ id, action, actor: Person|null (a deleted account or the server's command line), targetType: 'user'|'room'|'report'|<a content type above>, targetId: string|null, targetUser: Person|null, reportId: string|null, reason, createdAt, expiresAt: string|null (055b) }`; `action`: `role.grant|role.revoke|report.resolve|report.dismiss|content.hide|content.restore|room.close`, spec 055b adds `user.suspend|user.lift|room.enter`

| Code | Status | When |
|---|---|---|
| `NOT_ADMIN` | 403 | I am not an admin (any more) (`'Only admins can do this.'`) |
| `REPORT_NOT_FOUND` | 404 | unknown, or about me |
| `REPORT_HANDLED` | 409 | another admin has resolved or dismissed it: load it again |
| `LAST_ADMIN` | 409 | the only admin gives up the role or deletes the account (`'Make someone else an admin first.'`) |
| `SUSPENDED` | 403 | see "Suspended accounts" |

- `INVALID_TARGET` here: 403, not possible for this target (a suspension of an admin or of myself)
- Status: implemented (specs 055, 055b, 045)

### GET /api/admin/reports
- Request: query `status?='open'`, `before?`: id of the last report I have
- Response: 200 `{ ok: true, reports: AdminReport[] (20, newest first), hasMore }`
- Errors: 400 `INVALID_INPUT`; 404 `REPORT_NOT_FOUND` (`before`)
- Status: implemented (spec 055)

### PATCH /api/admin/reports/:reportId
- Request: `{ status: 'resolved'|'dismissed', note }`. Final; the content is not touched
- Response: 200 `{ ok: true, report: AdminReport }`
- Errors: 400; 404 `REPORT_NOT_FOUND`; 409 `REPORT_HANDLED`
- Status: implemented (spec 055)

### PUT /api/admin/reports/:reportId/content
- Request: `{ hidden: boolean, reason }`, for the reported text, open report or not. Hidden looks to everyone like deleted, to its author too; nobody is told who did it. A restored question comes back without its votes, its accepted answer and the link to its answers: say so before hiding a question
- Response: 200 `{ ok: true, report: AdminReport }`. The room gets `message:deleted` or `question:deleted` (a group `group:message:deleted`); a restored text comes with the next load, without an event
- Errors: 400 (a report about a person); 404 `REPORT_NOT_FOUND`, or `MESSAGE_NOT_FOUND` | `QUESTION_NOT_FOUND` (044 `ANSWER_NOT_FOUND`, 045 `POST_NOT_FOUND`) when `contentState` is `gone`
- Status: implemented (spec 055)

### GET /api/admin/users
- Request: query, exactly one of `q` (1-50 characters, in username or display name), `role=admin`, `suspended=true` (055b)
- Response: 200 `{ ok: true, users: AdminUser[] (≤50, by username) }`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 055)

### PATCH /api/admin/users/:userId
- Request: `{ role: 'admin'|'user', reason }`
- Response: 200 `{ ok: true, user: AdminUser }`
- Errors: 400; 404 `USER_NOT_FOUND`; 409 `LAST_ADMIN` | `INVALID_STATE` (a suspended account cannot become admin)
- Status: implemented (spec 055)

### GET /api/admin/rooms
- Request: query `q?` (1-100, in the title), `status?='active'` (`active|closed`), `page?` (1-100, 20 per page)
- Response: 200 `{ ok: true, rooms: Room[] (every visibility; newest first), hasMore }`
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 055)

### POST /api/admin/rooms/:roomId/close
- Request: `{ reason }`
- Response: 200 `{ ok: true }`. As when the host closes it; people get `room:closed` with `closedByUserId: null`
- Errors: 400; 404 `ROOM_NOT_FOUND`; 409 `ROOM_CLOSED`
- Status: implemented (spec 055)

### POST /api/admin/rooms/:roomId/entry
- Request: `{ reason }`. Needed for a room I could not watch like anyone else: private, unlisted, or I am banned there
- Response: 201 `{ ok: true, slug, expiresAt }` (2 hours). Until then the preview, `POST /api/rooms/:roomId/join` with `silent: true`, `room:join` with `lurk: true` and `GET /api/rooms/:roomId/messages` let me in as a viewer, also after a reconnect. Not visibly: that needs what everyone needs
- I am one of the viewers in `room:viewers`, without a name, and have no controls. The people inside see the true number
- Tell users where they create or enter a private room or a group that admins can look into any room, as a viewer, and that each time is written down with a reason
- Errors: 400; 404 `ROOM_NOT_FOUND`; 409 `ROOM_CLOSED`
- Status: implemented (spec 055b)

### PUT /api/admin/users/:userId/suspension
- Request: `{ until: ISO time in the future | null (until lifted), reason, reportId? }`. Replaces an earlier end. `reportId` only links the log line; the report of an anonymous question is refused with 400, whoever `:userId` is
- Response: 200 `{ ok: true, user: AdminUser }`
- Errors: 400; 403 `INVALID_TARGET` (an admin, myself: take the role away first); 404 `USER_NOT_FOUND` | `REPORT_NOT_FOUND`
- Status: implemented (spec 055b)

### DELETE /api/admin/users/:userId/suspension
- Request: `{ reason }`
- Response: 200 `{ ok: true, user: AdminUser }`, also when there is none
- Errors: 400; 404 `USER_NOT_FOUND`
- Status: implemented (spec 055b)

### GET /api/admin/actions
- Request: query `before?`: id of the last entry I have
- Response: 200 `{ ok: true, actions: AdminAction[] (50, newest first), hasMore }`. Lines that belong to a report about me are left out
- Errors: 400 `INVALID_INPUT`
- Status: implemented (spec 055)

### Suspended accounts
- Body everywhere: 403 `{ ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: string|null }`; `until: null` means until an admin lifts it. It comes from login (only after the right password), refresh (the cookie stays) and every request with a Bearer token; for the socket see "Handshake", and `room:join` can ack `SUSPENDED`
- When it starts, all sockets of the person are disconnected at once, without an event. Refresh then answers `SUSPENDED`: stop trying, and show the date
- It ends by itself at `until`
- Status: implemented (spec 055b)

## Removed (spec 004)
Status of every item below: removed (spec 004). The server no longer registers or emits these, and the FE removes its use in spec 005. They will be redesigned later.
- Client → server events: `question:ask` (back with a new payload in spec 024, see "Questions"), `question:upvote`, `ai:room:ask`, `ai:private:ask` (now get no response)
- Server → client events: `question:new`, `question:upvoted`, `ai:room:new` (AI warm-up, welcome, inactivity hint, debate challenge, host AI question and reply), `ai:private:new`
- Field `room:joined.questions`, and the shape `AiRoomMessage`

## R2 062/063 — additive room study presence
Status: implemented (BE 062 at 5938455). FE 063 implemented at 60c3aa1. Live integration pending.

Keep all existing status fields and legacy events. Extend Participant (including LiveParticipant), room:join input and participant:status input with optional `studyPresence`. On participant:status a supplied object replaces the previous object in full. On room:join apply the 067 precedence rule below. Shape is `{ availability: 'focusing' | 'available' | 'need_help' | 'break' | 'away', activity?: string }`. Trim activity, require 1–80 UTF-16 units after trimming and reject control characters. Omitting activity clears it. Activity is visible to the room, never required. Do not persist it. No status-only update should invent an activity. For old peers send legacy status stuck for need_help, coding for Coding otherwise, reading for the rest. On legacy-only clients display stuck as Need help and otherwise Focusing, with no inferred activity. Omission on join inherits an existing live entry for the same room and user if present. A legacy status-only change clears stale studyPresence. Authoritative snapshots and participant:joined/updated carry studyPresence when set. Do not change the deprecated participant:status outbound shape.

### 067 — room:join precedence (implemented at 37d9bef)
After validation, if another ready participant socket exists for the same member in this room and session, its status and studyPresence win together over both join fields, including when studyPresence is absent. Otherwise keep 062 join behaviour, including solo recovery. A deliberate participant:status update still replaces or clears presence across tabs. No wire shape change.

## R2 068/069 — private study plan
Status: implemented (BE 068 at 1d6a4d8, FE 069 at d3ca78f). Authenticated GET and PUT /api/users/study-plan. Owner is always the authenticated caller. No room, public profile, share link, feed or socket exposure. Private data export includes the plan. Account deletion removes it.
- Both return 200 JSON `{ ok: true, plan: { version: number, items: [{ id: string, text: string, done: boolean }], currentId: string | null } }`. Empty initial state is version 0, items [], currentId null.
- PUT sends the complete plan object directly, including last confirmed version. Strict fields. Ordered 0–30 items, distinct client-generated lowercase UUID v4 ids, trimmed single-line text 1–160 UTF-16 units with no control characters, boolean done. currentId must be null or refer to an unfinished item. Version is a nonnegative safe integer. Each successful write increments it exactly once. Clearing a list keeps its version history. No client-supplied owner or timestamps.
- Reject invalid data with 400 INVALID_INPUT. Atomic version check even for simultaneous first writes. Stale version returns 409 INVALID_STATE with a plan-specific reload message. Existing auth errors apply. No silent overwrite. No automatic replay on conflict.

## R3 step 2 · approved 082–087 · supersedes the R2 media rows only at cutover

One backend, existing authenticated room socket and pipeline, existing AckResult envelope. No library endpoints. Apply 083 before 084–085. One coordinated release with 087. Old clients reload to call.

### 083 · Watch
- Status: implemented (BE 083 at 7f38d36). Watch admission, preview control and socket presence only. SFU enforcement and client integration remain pending.
- Keep the current preview and silent entry defaults. Add a persisted host switch defaulting to enabled. Authenticated host room socket sends `room:preview:set {roomId,requestId,enabled:boolean}` → data `{enabled,revision,pending:boolean}` (pending means SFU removal unconfirmed). Add `previewEnabled:boolean, previewRevision:number` to RoomSnapshot. Emit `room:preview {roomId,enabled,revision,pending}` on change and confirmation. Rechecking on reconnect must recover pending status (snapshot also includes `previewPending:boolean`). Only current host may change it (NOT_HOST). Disabled denies ordinary silent entry (including preview.silent and HTTP join) and ejects ordinary watchers via `room:watch-ended {roomId}` without reason. Preserve existing audited admin inspection separately, no media or identity disclosure for that path.
- Keep `room:viewers {roomId,count}` and viewerCount for everyone. Only current host receives `room:watchers {roomId,revision,watchers:[{userId,displayName}]}` after join, reload and every change, including empty. Send empty to former host. Deduplicate ordinary viewers by account. No identities in shared events, SDK metadata, logs or other snapshots. Watch independent of joining video, never a seat. Public enabled room and live session required for Watch media. Existing private invite access to non-media content stays subject to room policy. Becoming private ends active Watch.
- All new client commands take strict objects, existing room ID format, requestId UUID. Bind retries to account, socket, action and target with identical payload, recheck access on replay, conflicting reuse INVALID_STATE. Bound sizes and rate, reject stale replies after rejoin. Revisions monotonic per stream within room connection, reset from authoritative state on reconnect.

### 082 · Revocation proof for 084, 085 and final live integration

1. Initial room-bound JWTs set `canSubscribe=false` and `canPublish=false` explicitly. On SFU join the backend checks the active grant against authenticated tab, participant instance, session, role, access revision and epoch before `UpdateParticipant` enables permitted subscriptions. Keep publish disabled until a separate 085 grant. Fail closed on races, unknown joins and stale callbacks. Remove unauthorized connections even if a refreshed JWT bypasses initial restrictions.
2. 082 selected B. Use separate AV and screen rooms with LiveKit `room.auto_create=false`. On kick, ban or preview lock invalidate affected grants and immediately delete all rooms accessible to the revoked participant. Confirm deletion of all affected rooms before creating any replacement with a fresh random name. Quarantine uncertain rooms. Advance mediaEpoch and reauthorize only remaining eligible callers. Preserve unrelated rooms, seats, timers and chat. If a grant is cancelled during UpdateParticipant, immediately initiate removal or deletion without waiting for that call. The three rotation reasons always require deletion. In 084B and 085B independently verify kick versus ban semantics and that a join immediately before deletion cannot carry access into the next epoch.
3. On rotation send private `media:rejoin {roomId,grantId,mediaEpoch,nextMediaEpoch}` to surviving current call tabs only. Match old grant and epoch, stop capture, disconnect and renew via media:join with fresh request ID within the existing call only. Never auto-enable devices, rejoin after leave or admit an ejected user. Ignore stale events and clear old sources. No credentials in broadcasts.
4. For each revoked grant, replay both original and actual SFU-refreshed unexpired tokens from independent clients. From the first packet, require **0 inbound audio and video payload bytes**, **no successful publication** and **server disconnect or admission refusal**. Record actual admission separately. A temporary transport connection is allowed locally. No client filtering, voluntary disconnect, token expiry or test timeout as evidence. Run this same proof at 082, 084, 085 and final integration.
5. Cloud-only `revoke_token_ts` verification remains mandatory before release. It does not gate local implementation. No Cloud access in this flow.

### 084–085 · Media
Status: 084 join, leave, revocation and renewal implemented. 085 publication and source state implemented.
- User-approved option B (2026-12-30, spec 085 Decisions) applies only to a withdrawn source while the call grant remains active. An older credential may briefly restore that source and exceed the source cap until reconciliation. The backend must revoke the offending grant, delete the affected room and issue media:rejoin to remaining callers. Local acceptance limit is 2 s, not a guaranteed runtime bound. Watch never receives a screen.
- Kick, ban, leaving the call and every other full revocation still require zero audio/video bytes and no publication. Locking preview immediately revokes Watch access.
- `media:join {roomId,requestId}` → private ack data `{url,token,expiresAt,mediaEpoch,grantId}`. UTC ISO expiry, opaque UUID grant, positive integer epoch per session generation. Same live grant and deadline on retry. Include `screen:{url,token,expiresAt}` for seated clients only, same grant lifecycle. No persistent client credentials.
- `media:leave {roomId,requestId,grantId,mediaEpoch}` → `{status:'pending'|'stopped',revision}`, repeat safely even after grant closure on that socket. Private `media:revoked {roomId,grantId,mediaEpoch,pending:boolean}` stops capture immediately, false confirms removal. No seat changes.
- `media:source {roomId,requestId,grantId,mediaEpoch,source,enabled:boolean}` → `{status:'pending'|'active'|'stopped',revision}`. Source = microphone | camera | screen_share. No screen audio. For enable, pending means the SFU has already granted the source and the client may now publish, with a 15 s deadline from reservation. Never publish before that ack. Only confirmed tracks are active. Private `media:source-status {roomId,grantId,mediaEpoch,source,status,revision}` confirms active or stopped, including expiry and cancellation. For disable, pending means removal unconfirmed, stop capture immediately. Ignore stale revisions.
- `POST /api/media/webhook` is called only by LiveKit, not by clients. Mounted when LiveKit is configured. Raw `application/webhook+json` body with the LiveKit signature in `Authorization`. 200 `{ok:true}`, 401 for a missing or wrong signature, 413 over 100 kB. `participant_joined` and `track_published` start an immediate check of that room against the SFU. Nothing else in the notice is trusted, so repeats and reordering are harmless and notices are not deduplicated by ID. The 1 s job stays for lost notices.
- Status: implemented (backend 087B, f4720f57), consumer spec 087. Server-only `media:call-count {roomId: string, sessionId: string, mediaEpoch: number | null, revision: number, count: number}` replaces the in-call total for authorized ready room sockets. Replay including zero on readiness and media join. Epoch is null before a board exists. Revision increases per session across epochs on changes, independent of source revisions. Count distinct seated accounts with a valid grant and confirmed current main attachment, including silent callers. Exclude Watch, screen duplicates and pending withdrawals. No identities. Watch count and host names unchanged.
- `media:state {roomId,sessionId,mediaEpoch,revision,userId,identity,screenIdentity?,sources}` is a full replacement for one seated publisher. identity is its random AV participant ID. Include screenIdentity only for seated recipients while a confirmed screen share is present. It identifies the separate screen participant and is absent on clears and for Watch. Neither ID is a credential. sources is an array of active source names, empty clears. Snapshot via replay on socket readiness and media join, then deltas including clears. Compare revision per user within session and epoch. Filter screen for Watch. Never project viewer identity. Server owns existing Participant flags and snapshots.
- Errors use existing codes including NOT_IN_ROOM, READ_ONLY, INVALID_STATE and RATE_LIMITED plus MEDIA_IN_USE (other tab), SOURCE_FULL (stay listening), MEDIA_UNAVAILABLE (retry). Never include provider diagnostics. Remove client participant:media, participant:screen-share, room:join.mediaState and both directions of webrtc:* and screen-share:* signaling. No relay or mutation from legacy traffic. Remove obsolete server media deltas in favor of media:state.

## R3 step 3 · seated hall, appearance and Friends

**Status: shared wire schemas implemented in 089 (fbfb87f1).** 090 implements owner preferences and sync. 091 implements seat admission, entry recovery, room seating, preview.previewEnabled and cutover (migration 0033). 092 implements public projections (hall rooms, hall seating, Friends locations), table and Friends invalidations, and seven-day table placement (migration 0034). Use [plan v2](../design/r3/README.md) over the older multiplayer draft, [experience](../design/r3/experience.md) for user flows, and [088](../specs/088-fe-threejs-hall.md), [088A](../specs/088A-fe-hall-scene.md), [088B](../specs/088B-fe-avatar-editor.md) and [088C](../specs/088C-fe-hall-overlay.md) for integration boundaries. Step 3 reuses authenticated HTTP and the existing Socket.IO pipeline. 088D depends on these BE changes, 083/087 and A–C. Full integration retains the device measurement and approval gates in 088. Colyseus movement is step 4.

### Room identity, placement and seat capacity

- `tableId = roomId = study_rooms.id`. Slug is for navigation. `mapVersion: 2` (spec 095, agreed; the code has version 1 with `T1`-`T8` until 095 and 096 are merged) identifies the production hall geometry in `frontend/public/hall/probes.json`. Its anchors are `L1` through `L10`, with ten ordered chair transforms at each. Migration 0035 moves `T1`-`T8` to `L1`-`L8`, and waiting rooms get `L9` and `L10`. Only public, active, non-group rooms can hold a table, at most one each. Placement is stored with a hall key (today only `library`) and is unique per hall, map version and anchor. The hall key is not on the wire. A room without a table has `anchorId: null`. Search, paging, popularity and restarts never move a table.
- **Seven-day rule (user, 2026-12-31; 092).** A room is active when a confirmed stay is live or ended within the last 7 days; a new room counts from its creation. Pending holds and Watch do not count. Free tables go to waiting rooms by most recent study, then creation time, then id. When none is free, an active waiting room takes the table of the room that has been idle longest. An idle room keeps its table while no active room waits, and a room with a live hold never loses it. A room that lost its table waits like any other. Tables are reassigned under one allocation lock, within about 10 s, and each move sends a `tables` invalidation. So `anchorId` can change, or become null, between two reads.
- **For later specs, not built.** Choosing the ten drawn people by who joined first instead of by chair: inside a room each learner sees themself and pinned people, then the earliest to join. From the hall everyone sees the first 10 and a "+N". Join order is stored (`session_participants.joined_at`, then `id`) but not sent: seats come in chair order, and chairs are reused.
- `seatId` is a stable room-local key `s01` through `s20`. Its zero-based index 0-9 is the chair at the room's table, in the order of `seats` in `probes.json`. Index 10-19 has no chair: these people are not drawn and count as "+N" on the tag, in Preview and in the seated view (specs 095, 096). Unanchored tables stay in List, search and Preview. An unknown map version also uses List. Never map two rooms to the same anchor or remap a seat to an occupied chair. Wire data carries keys, never coordinates or fixture table names.
- Preserve existing nominal capacities (2–20) for public, private and group rooms. Allocate the lowest free in-range seat or return the existing seat for the same stay. Pending and disconnected holds consume capacity. Hosts use the same capacity and uniqueness checks, including on rejoin to a full room. Existing host and membership permissions survive independently of a seat. `participantCount` remains distinct connected seated accounts. A client gets availability from `preview.join` and the admission result, never by subtracting online count.

### Entry, attachment and release on existing routes

**Status: implemented (091, 67401c15).**

- Apply one admission rule to `POST /api/rooms` (host's initial seat), visible `POST /api/rooms/:roomId/join`, direct visible `room:join`, and reconnect. This includes entry from 2D, 3D, history, links, invites, groups and saved membership. Group-room creation or lookup still opens no stay by itself. A group entrant claims a seat on join. The audited admin inspection path remains read-only. Creating a room with an initial seat is atomic, including the room, host membership, open session and seat; a conflict leaves none of those writes.
- PostgreSQL enforces a unique live hold per account and a unique live hold per `(roomId, seatId)`, including pending and disconnected holds, with one matching open attendance in the current room session. Existing uniqueness on `(sessionId, userId)` alone is insufficient. Use one transaction for admission, capacity, membership, seat, attendance and revision. Serialize per account and lock the affected room and session in a consistent order shared by entry, cleanup and revocation. Acquire same-kind locks in ID order when more than one is needed. Use the transaction handle for all writes and checks under a database lock. Run media work and broadcasts after commit. Check target access using the existing account, room, ban, membership, invite and group policies before revealing entry conflicts. Reap expired holds in the target room and the caller's prior room before checking capacity and uniqueness. Handle database uniqueness conflicts using the same domain errors after rechecking current state.
- Reuse the process-wide 083 claim for all entry paths, including room creation. A pending or attached Watch visit and a pending, attached or grace-period seat are mutually exclusive. Watch in another tab cannot race an HTTP, socket or host claim into both roles. Watch checks PostgreSQL for existing seat holds even after a process restart. A silent HTTP request stays a preflight: it checks conflicts and creates no durable hold, session or attendance. Hold the RAM claim from socket admission through attachment and cleanup. Same-room, same-role tabs share the account's role and seat if seated. Another room or role requires explicit Leave and confirmation. Closing or dropping one tab cannot release another tab's visit. The audited reader shares admission exclusion but keeps its current separate permissions. Keep Watch preview and host-only watcher names under 083, including existing invite-based read-only access. The hall offers ordinary Watch only for public, non-group rooms with preview enabled and `silent.allowed`. Media admission and revocation remain under 082–087.
- Existing visible create and join bodies accept optional non-nil, non-max UUID `requestId`. Visible HTTP success keeps the existing envelope and adds `entry: { state: 'pending'|'seated', roomId, sessionId, seatId, seatRevision }`. It is omitted on silent success. Preserve 201 for create, 200 for join. Modern clients omit `requestId` for Watch. A pending hold alone gives no seated avatar, live presence or media grant. A same-stay request can report `seated` when another tab already confirmed it. The calling tab still needs its own accepted room snapshot. An HTTP response never counts as socket readiness.
- Visible `room:join` accepts optional `requestId` with the same format, using the same ID for the HTTP handoff. A direct socket entry for a currently eligible member may start and confirm a hold itself. Existing fields and membership checks apply. An initial handoff retry may reuse that ID while the attempt is current. The server selects the session. Recovery after an accepted room snapshot uses `room:join` with the known room and role and omits the original entry ID. Reuse an unexpired hold and take a fresh snapshot. A new session or seat after expiry requires fresh admission and a new authoritative snapshot. View switches keep the existing RoomProvider, attachment, timer and media; they send no join.
- Subscribe to the room pipeline before the final readiness check. Recheck account, entry permission, visit generation, session, hold and request binding before marking the tab ready. The socket receives `room:snapshot` and its matching ack from the same authoritative state. Only then expose the ready seat to other recipients and allow media admission for this socket. If a kick, close, cancel or disconnect won before readiness, discard the stale operation and send no accepted snapshot. Pre-ready sockets receive no protected room broadcasts. An existing ready tab's repeated join resyncs without creating a visit, attendance or media grant.
- A lost final tab drops its public projection immediately. Keep its previously confirmed hold for 30 seconds from its last verified presence, using a generation-checked disconnect stamp when observed and the durable last-seen stamp after an unobserved crash. The 10 s heartbeat only renews current ready seated visits. Unconfirmed HTTP holds expire 30 seconds after creation. Retrying or replaying HTTP never extends that deadline. Expiry is enforced on reads of current state and admission even if the sweep has not run. Sweep expired holds before the first heartbeat on restart or after database recovery. An unconfirmed hold adds no study minutes. Close a timed-out confirmed stay at the last verified stamp.
- Explicit socket `room:leave` ends only that visit; it releases the hold immediately when no current ready or admitting peer for the same stay remains. Return ack data `{ state: 'released'|'still_seated'|'still_watching' }`. With no seat or Watch visit left for that account in the target visit, return `released`; a stale leave never closes a replacement visit. Capture and check the visit, session and hold generations at mutation time, including disconnect callbacks and delayed heartbeat work. If an admitting peer was the only reason to retain the hold and then aborts, recheck and settle the requested release. On losing the leave ack, show the result as unconfirmed, check the owned entry when available and let subsequent explicit admission recheck conflicts. Never rejoin the table to confirm a leave. Show “Still seated in another tab” on `still_seated`, stop reconnecting the leaving tab, and wait for release before offering a different room or role.
- Keep the existing HTTP leave route and response for legacy teardown. A bare HTTP leave is a guarded, idempotent fallback and does not close a current or replacement hold on the strength of the room/session IDs alone. The new flow uses socket Leave for a ready visit and the owned DELETE below for a pending operation. An uncorrelated legacy cancellation may leave a hold until grace expires.
- Kick, ban, loss of eligibility (including group departure), suspension, deletion, room/session close and forced moderation release the affected hold and revoke attachment and media through the existing access paths. A public room becoming private immediately clears its external projection and ends ordinary Watch. A seated member who still has room access keeps the seat. A preview lock ends ordinary Watch; it also hides the external seated projection. Losing a render context or a media grant by itself leaves seat authority with the room.

Preserve entry error precedence for unauthorized targets. For a permitted target, check account/role conflicts before seat capacity. Return HTTP 409 or the equivalent failed ack `ALREADY_SEATED` for a hold in another room, `INVALID_STATE` for incompatible role or a conflicting/stale entry request, and `ROOM_FULL` for a different account winning the last seat. The legacy Watch lock denial keeps its existing code and status. Errors carry no details about another room, session, tab or occupant. `preview.join` and `preview.silent` are independent advisory decisions for the caller, including current conflicts and unexpired holds. Keep the existing access-based null redaction of `preview`; a role or seat conflict by itself does not redact room metadata already permitted by that access policy. Add `preview.previewEnabled:boolean` when `preview` is non-null to support the overlay's Watch control. A full race requires a fresh Preview and a new explicit action; never auto-Watch.

### GET /api/library/entries/:requestId and DELETE /api/library/entries/:requestId

- Request: Bearer, own visible entry attempt UUID. Bind the key to account, original operation and target. HTTP replay requires the same normalized inputs. Socket confirmation is the next phase of the same visible operation, allowed only for its bound room, hold and session. The create action binds its original create body and resulting room. Recheck current authorization on replay. A foreign or unknown GET is 404 `ENTRY_NOT_FOUND`. Reusing an ID with different inputs is 409 `INVALID_STATE`. Pending retries reuse the current hold without extending expiry. An HTTP or socket entry command that replays a released attempt fails with `INVALID_STATE` after the normal access checks and never allocates a new stay. Use GET here to resolve an uncertain outcome.
- Response: 200 `{ok:true, entry:{requestId, state:'pending'|'seated', roomId, sessionId, seatId, seatRevision}}` while an owned attempt still has the matching hold and access. Otherwise a known attempt with a released hold or lost access returns `{ok:true,entry:{requestId,state:'released'}}`, with no room metadata. `seated` reports a confirmed account hold, which can still be in grace; it does not authorize the requesting tab or prove it is online.
- DELETE cancels only the named unconfirmed operation. Release its pending hold only if no other live attempt or visit owns that hold. If socket confirmation already won, return the existing `seated` result. Leave through the calling tab's authorized room socket if it is still attached. A missing socket does not authorize kicking other tabs or shortening grace. An unknown key can be cancelled before any delayed join reaches the server: return `released` and retain an account-bound tombstone. Keep terminal attempt state across restart so a delayed retry or duplicate cancel cannot reopen a stay or mutate a replacement. Rate-limit writes and unknown-ID cancellations. A second attempt can adopt a same-room hold under the same account lock, but its cancellation never releases another attempt's claim. Late replies to a superseded client action are discarded.
- Errors: 400 `INVALID_INPUT`, 401 `UNAUTHENTICATED`, 403 `SUSPENDED` where applicable, 404 `ENTRY_NOT_FOUND` (GET), 409 `INVALID_STATE` on conflicting key use, 429 `RATE_LIMITED`, 500 `INTERNAL`. Return `Cache-Control: private, no-store`.
- Status: implemented (091, 67401c15).

### room:snapshot, room:join ack and room:seating

- Add `seating: RoomSeating|null` to `RoomSnapshot`. `RoomSeating = {roomId,sessionId,seatRevision,seats:[{seatId,userId,connected,look:AvatarLook}]}`. The room list includes one confirmed holder per occupied seat, including `connected:false` during grace. Pending holds are absent. Resolve names with the authorized room roster. Use a confirmed matching self row and `connected:true` for the local seated transition. `seating:null` for Watch and audited readers. Keep their existing room payloads and viewer-count rules.
- `room:seating` delivers a full replacement `RoomSeating` after committed changes to currently authorized, ready seated sockets in the matching room/session. Revalidate authorization before sending. Never emit this payload to the raw adapter room including lurkers or to an account channel. Enrollment, snapshot and changes share a baseline: buffer in-flight events and apply the newest matching replacement after accepting the snapshot. No membership, moderation, attendance or private look data goes to a hall channel.
- `seatRevision` is a non-negative safe integer persisted per room, increasing across sessions. Advance it for reservation, confirmation, release, disconnect/reconnect changing account presence, and room seating changes such as a saved look. A tab-only change that leaves the projection invariant can share the prior revision. Skip revisions safely for full replacements. Check account, connection/visit, room and session first, then ignore revisions at or below the accepted revision. A different session requires a fresh `room:snapshot`. Ack and event copies of the same snapshot are idempotent. Include the entry `requestId` as `entryRequestId` in both snapshot copies when supplied on `room:join`; correlate other joins with the socket generation and current client action.
- On disconnect, removal, closure, new session or lost authority clear seating immediately. On reconnect or uncertain seating, use `room:join` on the existing pipeline for a new snapshot, then accept buffered replacements. A failed resync supplies no usable seat data. Existing participant, timer, goal, question, chat and 083/087 media events retain their own scopes and revisions. The p95 from Sit to an accepted matching snapshot is at most 2 s in the integration measurement, with failures reported separately.
- Status: implemented (091, 67401c15).

### GET /api/rooms/hall-rooms

- Request: Bearer, no parameters. For a client that does not know the ids of the placed rooms: `GET /api/rooms` is paged by popularity and can miss them.
- Response: 200 `{ok:true, rooms: Room[]}` (`HallRoomsResponse`), the same `Room` as in `GET /api/rooms.publicRooms`. Holds the public, active, non-group rooms that have a table now, without those the caller is banned from, in hall and anchor order; never more than there are anchors. A room with preview locked is included, as in the public list. No anchors, seats or occupants: read those from hall-seating. Read again after a `tables` invalidation. `Cache-Control: private, no-store`.
- Errors: 401 `UNAUTHENTICATED`, 403 `SUSPENDED` where applicable, 429 `RATE_LIMITED`, 503 `HALL_UNAVAILABLE`.
- Status: implemented (092, 2ace838b).

### GET /api/rooms/hall-seating

- Request: Bearer, repeated `roomId` query parameter (1–24 UUIDs, deduplicated). Source IDs from `GET /api/rooms.publicRooms`, `GET /api/rooms/hall-rooms` or a permitted Friends table. Keep existing list/search/filter paging, deduplication and Preview routes; batch active results, with no polling per table. Never source IDs or seats from history for the public scene.
- Response: 200 `{ok:true,stamp:HallStamp,mapVersion:2,tables:[{roomId,anchorId,seats:[{seatId,displayName:string|null}]}]}`. Include only requested active public non-group rooms the caller may discover, excluding banned access. `anchorId` is one of `L1`–`L10` or null (spec 095). A room with preview locked can retain its placement with `seats:[]`. An omitted room means remove its whole current hall projection, including any selection overlays and stale public preview. An empty seat list means clear the room's projected seats. Unknown and ineligible IDs are omitted identically. A response replaces only its requested set and never reveals unrelated rooms.
- Project only confirmed, currently connected seated accounts with current permission and valid presence. When the account has confirmed Public consent, include its current permitted display name; otherwise send `displayName:null` and render the same neutral avatar as other hall seats. Public data includes no occupant identifiers, custom appearance, session ID, viewer count, watcher identity, pending or grace status, recent location, or other room-private state. A room host's existing listing attribution is independent of seated presence. Never present it as a label on a chair. Keep ordinary authorized room Preview for deep links, including private invites. Preview itself never supplies seat identities, looks or Watch names.
- Errors: 400 `INVALID_INPUT`, 401 `UNAUTHENTICATED`, 403 `SUSPENDED` where applicable, 429 `RATE_LIMITED`, 503 `HALL_UNAVAILABLE` when the required current state cannot be verified. No cached fallback on failure.
- Status: implemented (092, 2ace838b).

### GET /api/social/friends

- Request: Bearer. No friend name query, activity filters, or target-user parameter.
- Response: 200 `{ok:true,stamp:HallStamp,friends:[{userId,displayName,table:{roomId,title}|null}]}`. Return the caller's full mutual list, bounded by the existing 500-follow limit and ordered by display name then user ID. Select both active follow edges (`removed_at IS NULL`) between existing, unsuspended accounts. Independence from ranking opt-in, study feed, activity-sharing settings, buddy suggestions and history is required. Search the returned list locally and keep friend terms out of URLs and public room queries.
- A table ref requires the same current public eligibility, viewer access, preview permission, ready seated presence and confirmed Public consent as a hall name. Overflow is permitted. Private, group, Watch, pending, disconnected, no consent and all other ineligible locations return identical `table:null` for an otherwise valid friend. Ineligible friendships or profiles are omitted without a reason. No status, seat, session, coordinates or last location. The client maps a non-null ref to the overlay's permitted table shape and opens the existing Preview, which rechecks access.
- Errors: same read errors as hall seating. Return no cached friend locations on failure. Profile navigation for an eligible friend with no location uses the existing profile route.
- Status: implemented (092, 2ace838b).

### GET /api/users/hall-preferences

- Request: Bearer, caller only.
- Response: 200 `HallPreferences = {ok:true,stamp:HallStamp,visibility:HallVisibility,look:AvatarLook}`. Both PUTs return this same full projection. `HallVisibility = {value:'public'|'private'|null,revision:number}`. Null means unset and is effective private for every external read. Revision 0 is the initial unset state. The first-seat disclosure offers Public preselected, explains that any eligible signed-in learner can find the person's public table, and offers Private. Public requires an explicit confirmation of that disclosure and a committed server write. Until a current committed preference can be verified, the server publishes no name. An omitted or failed preference, a legacy entry, or a stale UI default never creates consent. If a preference is already confirmed, each later public seat uses the current stored setting. First-seat entry may proceed with unset visibility, with no external name. Inside the authorized room the normal roster applies.
- Errors: same read errors as hall seating. On inability to verify, show the setting as unconfirmed, hide external labels and do not infer applied changes.
- Status: implemented (090, b3607907).

### PUT /api/users/hall-visibility

- Request: Bearer, strict `{value:'public'|'private',expectedRevision:number}`. The user can set it in Profile or at the table. Send a write for Public on the first-seat flow only after the learner confirms the disclosed choice. The server persists the explicit selection per account. A fresh row starts at revision 0; a first explicit selection or changed value increments it. Check the revision under the account lock before writing. A matching no-op returns the same revision.
- Response: 200 `HallPreferences`, including on a matching no-op. The request's `expectedRevision` compares only with `visibility.revision`. Commit before updating other tabs. Apply the current stored preference to all seats and tabs. If a different tab changed the preference, 409 `INVALID_STATE`; reload, display the confirmed result, and require a fresh choice before writing again. A lost response also calls for a read before retry. A delayed Public write from an older revision cannot undo a later Private selection.
- Errors: same read errors as hall seating, plus 409 `INVALID_STATE` for stale expected revision, including conflicting saves.
- Status: implemented (090, b3607907).

### PUT /api/users/hall-appearance

- Request: Bearer, strict `{catalogVersion:1,expectedRevision:number,appearance:AvatarAppearance}`. Full replacement of the caller's own account setting. Optional fields omitted on Save use the defaults below. Revision 0 is the initial fallback. Changed canonical values increment it after the same account-locked compare-and-set as visibility. A matching no-op keeps the revision.
- Response: 200 `HallPreferences`, including on a matching no-op. The request's `expectedRevision` compares only with `look.revision`. `AvatarLook = {catalogVersion:1,revision:number,appearance:AvatarAppearance}`. Keep the last confirmed appearance in other consumers until commit. On a failure leave the editor draft retryable and reconcile with GET before retrying an uncertain write. Cancel discards the draft. Reload on another tab's saved change and keep the open draft distinct from the latest confirmed value. Save is independent of profile image and the existing owned-object desk.
- Errors: 400 `INVALID_INPUT` on unapproved keys or values, 409 `INVALID_STATE` on a stale revision or unsupported catalog version, otherwise the same read errors as hall seating. Validation failure writes nothing.
- Status: implemented (090, b3607907).

#### AvatarAppearance catalog v1

The allowed values are case-sensitive. Use the approved [wardrobe](../../frontend/src/features/hall-avatar/wardrobe.ts), [render rules](../../frontend/src/features/hall-avatar/rules.ts), [production palette](../../frontend/public/hall/palette.json) and [approved reference cast](../design/r3/preview/preview/src/cast.json). The wire stores choices from this catalog, including dormant base clothes and accessories when a set hides them. It accepts neither arbitrary palette tokens nor asset paths, uploaded textures, URLs or renderer parameters.

| Field | Allowed values and defaults |
|---|---|
| `skin`, `face`, `body?` | Skin tone integer 1–5, face `A`, `B`, `C`; body `Slim`, `Regular` (default), `Broad`. |
| `hair` | `Tousled`, `Curly`, `Bob`, `Bun`, `Long`, `Crop`, `Ponytail`, `Braids`, `Afro`, `TwoBlock`, `Wolf`, `HalfBun`. |
| `hairColor?`, `tips?` | `hair_black`, `hair_brown`, `hair_chest`, `hair_ginger`, `hair_blonde`, `hair_grey`, `hair_cherry`, `hair_rose`, `hair_violet`, `hair_ocean`, `hair_mint`, `hair_snow`. Default hair color `hair_black`; omit `tips` for no dye. |
| `top`, `topColor` | `Sweater`, `Hoodie`, `Vest`, `Cardigan`; `rust`, `sage`, `forest`, `ecru`, `mustard`, `blue`, `berry`. |
| `bottom`, `bottomColor` | `Trousers`, `Wide`; `charcoal`, `taupe`, `denim`, `olive`. |
| `acc` | Unique array, zero to four of `Glasses`, `Beanie`, `Headphones`, `Backpack`, returned in that order. |
| `shoes?`, `packColor?`, `hatColor?` | Shoes `shoe_green` (default) or `shoe_grey`; pack `pack` (default) or `forest`; hat `beanie` (default). |
| `set?`, `way?`, `cut?` | Omit set for base clothes. With a set, way is integer 0–2 (default 0); cut is integer 0 (default) or 1 only for Academy. Canonical responses omit cut and way for base clothes and include them for a set. As the editor can keep dormant variant values when removing a set, accept in-range dormant values and discard them during normalization. |

| Set key / asset basename | Ways 0, 1, 2 | Head and accessories suppressed while worn |
|---|---|---|
| `AoDai` / `skin_AoDai` | Indigo, School white, Lotus pink | Hat hair, Beanie |
| `Academy` / `skin_Academy` | Navy, Wine, Forest | Cut 0 trousers and tie, cut 1 skirt and bow (`AcademySkirt` mesh in same GLB) |
| `Scholar` / `skin_Scholar` | Teal, Plum, Ink blue | Backpack |
| `Astronaut` / `skin_Astronaut` | Orange trim, Sky blue, Lilac | Hood hair, Beanie, Headphones, Backpack |
| `Cat` / `skin_Cat` | Ginger, Grey tabby, Night | Hood hair, Beanie, Headphones |
| `Raincoat` / `skin_Raincoat` | Sunny yellow, Sea blue, Poppy red | Hood down, no suppression |
| `Gardener` / `skin_Gardener` | Denim, Olive, Berry | Hat hair, Beanie, Headphones |
| `Winter` / `skin_Winter` | Ice blue, Forest, Berry | No suppression |

Canonical default appearance has `skin:1,face:'A',hair:'Tousled',hairColor:'hair_black',top:'Sweater',topColor:'rust',bottom:'Trousers',bottomColor:'charcoal',acc:['Headphones'],body:'Regular',shoes:'shoe_green',packColor:'pack',hatColor:'beanie'`. Omit set, way, cut and tips. An absent, corrupt or unrecognized saved value reads as the default in the supported catalog and does not create a write. Retain the actual row revision for repair by the owner. Only the owner and currently authorized seated room recipients receive saved looks, including any last-confirmed occupant still in the room roster during grace. Hall seats use the common neutral fallback independently of the named/unnamed label. Saved choices also work with the 2D preview. For a known catalog with an optional GLB still loading or unavailable, use base clothes and the authored near-hair fallbacks: Ponytail → Bun, Braids → Long, Afro → Curly, TwoBlock → Crop, Wolf → Tousled, HalfBun → Long. The hood pack and extra hair packs are renderer details. A fallback never writes over a confirmed look. My desk remains six owned-object slots with its existing privacy and persistence.

#### Preferences snapshots across tabs

- Serialize appearance and visibility writes for one account. Assemble the visibility, look and shared `preferences` stamp from one consistent state on GET and from the write's serialized result on PUT. Send a PUT success only after commit. The changed field increments its own revision and the shared preferences revision. The other field retains its revision. A matching no-op returns both current fields and the current shared revision without advancing any revision. A successful response advances only the client's preferences watermark. Advance table or friend revisions separately only when the corresponding authorized projection changes or loses verification.
- Apply a valid full preferences response atomically. Check account, connection, epoch and expiry, then accept the response only at or above the latest preferences watermark from sync, accepted responses and invalidations. A matching-revision response can restore confirmation after invalidation. Older replies never restore either field or close a draft as saved. A preferences invalidation above the latest watermark advances it, marks both fields unconfirmed and starts a fresh GET. Ignore older or duplicate invalidations, including one already covered by an accepted snapshot. Clear table and Friends data on their own invalidations; a preferences stamp cannot satisfy either scope's watermark.
- Keep pending editor drafts and visibility choices separate from the confirmed projection. An accepted complete response can refresh confirmed state during either draft. Only an accepted success for the still-current action can confirm that action. A stale response, a response for a cancelled or superseded action, or any error cannot mark a draft saved. A late error cannot clear a newer verified snapshot. Keep the draft and its original field revision when a background refresh changes the confirmed baseline. On a conflict or uncertain result, reconcile with GET and use the reconciled field revision only after the learner explicitly reviews and retries the draft. If the current result is uncertain and no newer snapshot has been accepted, mark the affected setting unconfirmed until reconciliation. A pending draft conveys no saved appearance or consent.

In each delivery order below, the tab starts at preferences revision 10 with Public and the old look. The two saves commit in revision order. A delayed revision-11 response cannot overwrite either value once revision 12 is accepted.

| Committed writes | Delivery to the tab | Required result |
|---|---|---|
| 11 Private, 12 new look | Full reply 12, then invalidation 11 | Apply Private and the new look together. Invalidation 11 is already covered. |
| 11 Private, 12 new look | Invalidation 11, then full reply 12 | Clear confirmation of both fields at 11. Reply 12 confirms Private and the new look. |
| 11 new look, 12 Private | Full reply 12, then invalidation 11 | Apply Private and the new look together. Invalidation 11 is already covered. |
| 11 new look, 12 Private | Invalidation 11, then full reply 12 | Clear confirmation of both fields at 11. Reply 12 confirms Private and the new look. |

### hall:sync, hall:invalidate and projection freshness

- `hall:sync {scopes:HallScope[]}` runs on authenticated Socket.IO via the existing pipeline without joining a study room; `HallScope = 'tables'|'friends'|'preferences'`. The strict list has up to three unique values and replaces this socket's subscriptions; empty unsubscribes. Ack data is `{epoch:string,revisions:{tables:number,friends:number,preferences:number}}`. Install the event listener before syncing. The ack captures watermarks after registration. Room-attached sockets can use the same event without changing role. Use normal auth, input and rate-limit errors and `HALL_UNAVAILABLE` for failed verification.
- `HallStamp = {epoch,revision,serverTime,validUntil}`. Times are UTC ISO strings; `validUntil` is at most 30 s after `serverTime`. Epoch is opaque and changes on process restart or projection authority reset. Revisions are non-negative safe integers scoped to account, epoch and read scope, shared by that account's tabs. Hall seating uses `tables`, Friends uses `friends`, and preference reads and writes use `preferences`. These versions are independent of seat, media and individual preference revisions.
- `hall:invalidate {epoch,scope,revision}` goes only to subscribed sockets of affected accounts on the existing authenticated delivery path. It carries no affected room, user, position or reason. Advance only scopes whose authorized view has changed or become unverifiable. Where a projection was visible before revocation, deliver the clear even though the recipient can no longer read it. A change at a public table affects the `tables` scope of every account, since all viewers see the same hall. A friend's location affects only that person's mutual friends. Friends relationship changes affect both accounts. Seat readiness, leave, last disconnect, expiry, consent change, display-name change, room visibility/preview/title/status, moderation and lost authorization invalidate affected table or friend views after commit or the verified presence transition. Appearance saves invalidate owner preferences and publish seating to eligible room members without signaling appearance changes in the hall. Store authority and mutation state before notification so lost invalidations can be repaired.
- Produce each read and its watermark from a consistent verified state. A concurrent change makes the read old or forces a reread; it must never stamp old data with the new revision. Serialize authorization changes with final payload assembly or use a checked revision fence. On verification failure return `HALL_UNAVAILABLE` and invalidate affected live scopes. New named data always requires an authorized read after sync. Neither an ack watermark nor an invalidation can grant any permission.
- On a newer invalidation, clear that scope's affected derived data before requesting replacements. For `tables`, clear seating, public selection detail and names and revalidate the visible list and selected Preview. For `friends`, clear stale locations and any Preview sourced only from them. For `preferences`, mark both fields unconfirmed and get the full snapshot as described above. Remove stale links and labels from the canvas, List, search results and accessibility tree. Old/equal invalidations are idempotent. Skipped revisions trigger the same full re-read for that scope.
- Discard responses from an older account, connection, epoch, query/selection generation or revision below the latest watermark. Equal-revision responses for different requested table batches can be merged by requested IDs; after advancing the watermark, older batches are stale too. Hide when the socket disconnects, a fetch fails, the stamp expires or authority becomes uncertain. After reconnect, focus return with stale data or a missed event, reopen the scopes and replace from fresh HTTP; never replay saved names or friend locations. Revalidate active scopes on the 30 s freshness boundary in batches, allowing for request time and clock offset using the server stamp. A replacement failure leaves protected fields hidden. Keep hall and preference reads `Cache-Control: private, no-store`, including command results and reads of pending entries. A hall read failure leaves the existing study room available if its own socket and access remain valid.
- Status: implemented for sync and owner preferences (090, b3607907). Table and Friends invalidations implemented in 092 (2ace838b).

### Cutover and consumer notes

**Status: implemented (091, 67401c15).**

- Migrate with old seat writers quiesced. Reconcile open attendance before enforcing uniqueness or accepting new traffic. Keep at most one eligible, unexpired hold per account. Prefer the most recently verified confirmed stay, then the most recent pending stay, breaking ties by room ID and attendance ID. Assign chairs by original join time and attendance ID; close excess stays at their last verified stamp so the legacy host overflow cannot overfill a table. Retain past attendance, study totals, roles and membership. End sessions that have no remaining hold under the existing session cleanup and revoke outgoing media as required. A migrated hold is never publicly projected until a socket confirms current presence. Initialize room revisions, map assignments and absent preferences without granting consent. Include new account settings in the existing account export and deletion lifecycle. Do not mix old and new BE seat writers after migration.
- Keep existing create, join, preview and socket payloads readable by older clients. Add fields and domain errors without changing silent join envelope or requiring `requestId` of older clients. Legacy callers still obey one role/seat and current access. Existing preview lock, Watch counts and host-only identities remain room-scoped. The coordinated 088D change teaches RoomProvider and the 2D routes to await Leave/entry recovery and handle the stricter capacity, conflict and cancellation rules. The 088C `LAST_SEAT_TAKEN` state maps from `ROOM_FULL` at commit time, never from a separate server code. Add `ALREADY_SEATED`, `ENTRY_NOT_FOUND` and `HALL_UNAVAILABLE` to shared error types before consumer wiring. An older backend supplies no seating, names, friend location or confirmed avatar persistence to 088D; normal List and room entry remain available.
- Wire example: Mira sends the same UUID as `requestId` in visible HTTP join and socket `room:join`. The HTTP `entry.state` is `pending` at `s07`. The accepted socket snapshot returns the UUID, the matching room/session and Mira's connected self seat `s07`. That is chair 6 (counted from 0) at the room's table. A seat from `s11` on is not drawn; the same accepted stay stays usable. If the socket result is lost, GET on the entry returns the current hold; it cannot substitute for the socket snapshot.
- Privacy example: Mira has confirmed Public and is ready at a public table, so an eligible hall response can include `{seatId:"s07",displayName:"Mira"}`. Her mutual friend can receive `table:{roomId,title}`. A second tab saves Private, triggering scoped clears. The next hall response has the same occupied seat with `displayName:null`, Friends has `table:null`, and seated members keep their room roster and authorized appearance. A last-tab drop removes the seat from the hall projection entirely, while its 30 s hold is still shown as disconnected inside the authorized room.
- Race example: Two accounts try the last seat. The first pending hold wins in PostgreSQL and the second gets `ROOM_FULL` even if the room's online count has yet to change. The winner's Watch attempt in another tab fails with `INVALID_STATE`. If that account cancels before socket confirmation, only its own attempt can release the reservation. After expiry or release, a new attempt can win the seat. A delayed request with the old ID cannot reclaim it.
