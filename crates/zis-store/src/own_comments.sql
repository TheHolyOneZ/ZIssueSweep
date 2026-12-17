UPDATE items SET seen_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000, seen_updated_at = significant_at,
  seen_comment_count = comment_count, unread_kind = 0
WHERE last_actor_is_me = 1 AND unread_kind = 2;
