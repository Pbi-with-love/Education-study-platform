BEGIN;

DROP TABLE IF EXISTS
  whiteboards,
  whiteboard_events,
  user_weekly_summaries,
  user_contributions,
  user_connections,
  topic_relations,
  shared_notes,
  shared_note_revisions,
  room_invites,
  room_daily_metrics,
  pomodoro_participants,
  notifications,
  event_logs,
  direct_messages,
  direct_conversations,
  direct_conversation_members,
  auth_accounts,
  ai_user_insights,
  ai_stuck_signals,
  ai_room_summaries,
  ai_interactions
CASCADE;

COMMIT;
