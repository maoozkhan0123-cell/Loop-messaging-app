-- Supports both root and thread history with the stable (created_at, id) cursor.
-- Apply before the app release. The cursor remains correct without this index.
create index if not exists messages_channel_parent_history_idx
  on public.messages (channel_id, parent_id, created_at desc, id desc);
