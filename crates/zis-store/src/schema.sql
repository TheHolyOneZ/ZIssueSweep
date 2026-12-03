CREATE TABLE accounts(
  id INTEGER PRIMARY KEY,
  host TEXT NOT NULL,
  user_node_id TEXT NOT NULL,
  login TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]',
  secret_ref TEXT NOT NULL UNIQUE,
  storage TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  status_detail TEXT,
  notifications_ok INTEGER NOT NULL DEFAULT 0,
  notif_last_modified TEXT,
  notif_poll_s INTEGER,
  rate_remaining INTEGER,
  rate_limit INTEGER,
  rate_reset_at INTEGER,
  created_at INTEGER NOT NULL,
  verified_at INTEGER,
  UNIQUE(host, user_node_id)
);

CREATE TABLE users(
  host TEXT NOT NULL,
  login TEXT NOT NULL COLLATE NOCASE,
  avatar_url TEXT NOT NULL DEFAULT '',
  name TEXT,
  PRIMARY KEY(host, login)
) WITHOUT ROWID;

CREATE TABLE repos(
  id INTEGER PRIMARY KEY,
  host TEXT NOT NULL,
  node_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_private INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_fork INTEGER NOT NULL DEFAULT 0,
  has_issues INTEGER NOT NULL DEFAULT 1,
  pushed_at INTEGER,
  sync_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0,
  manual INTEGER NOT NULL DEFAULT 0,
  present INTEGER NOT NULL DEFAULT 1,
  hue INTEGER,
  status TEXT NOT NULL DEFAULT 'ok',
  status_detail TEXT,
  absent_since INTEGER,
  discovered_at INTEGER NOT NULL,
  UNIQUE(host, node_id)
);
CREATE UNIQUE INDEX repos_name ON repos(host, owner COLLATE NOCASE, name COLLATE NOCASE);

CREATE TABLE repo_access(
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  affiliation TEXT NOT NULL,
  permission TEXT,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY(repo_id, account_id)
) WITHOUT ROWID;

CREATE TABLE repo_sync(
  repo_id INTEGER PRIMARY KEY REFERENCES repos(id) ON DELETE CASCADE,
  issues_wm INTEGER,
  prs_wm INTEGER,
  probe_issue_top INTEGER,
  probe_pr_top INTEGER,
  remote_open_issues INTEGER,
  remote_open_prs INTEGER,
  import_state TEXT NOT NULL DEFAULT 'pending',
  last_probe_at INTEGER,
  last_fetch_at INTEGER,
  last_reconcile_at INTEGER,
  backfill_window TEXT,
  backfill_issue_cursor TEXT,
  backfill_pr_cursor TEXT,
  backfill_done_at INTEGER,
  labels_synced_at INTEGER,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE TABLE labels(
  id INTEGER PRIMARY KEY,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  node_id TEXT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'ededed',
  description TEXT,
  UNIQUE(repo_id, name COLLATE NOCASE)
);

CREATE TABLE milestones(
  id INTEGER PRIMARY KEY,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open',
  description TEXT,
  due_on INTEGER,
  open_count INTEGER NOT NULL DEFAULT 0,
  closed_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(repo_id, number)
);

CREATE TABLE items(
  id INTEGER PRIMARY KEY,
  host TEXT NOT NULL,
  node_id TEXT NOT NULL,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  body_html TEXT,
  body_text TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  state_reason TEXT,
  author_login TEXT,
  author_association TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER,
  locked INTEGER NOT NULL DEFAULT 0,
  milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
  issue_type TEXT,
  parent_node_id TEXT,
  parent_ref TEXT,
  sub_total INTEGER NOT NULL DEFAULT 0,
  sub_completed INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  reaction_count INTEGER NOT NULL DEFAULT 0,
  last_comment_at INTEGER,
  last_comment_text TEXT,
  last_actor TEXT,
  last_activity_at INTEGER NOT NULL,
  viewer_can_update INTEGER NOT NULL DEFAULT 0,
  viewer_did_author INTEGER NOT NULL DEFAULT 0,
  involves INTEGER NOT NULL DEFAULT 0,
  last_actor_is_me INTEGER NOT NULL DEFAULT 0,
  significant_at INTEGER NOT NULL,
  seen_at INTEGER,
  seen_updated_at INTEGER,
  seen_comment_count INTEGER,
  unread_kind INTEGER NOT NULL DEFAULT 1,
  snoozed_until INTEGER,
  muted INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  synced_at INTEGER NOT NULL,
  detail_synced_at INTEGER,
  comments_complete INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  pending_ops INTEGER NOT NULL DEFAULT 0,
  UNIQUE(host, node_id)
);
CREATE UNIQUE INDEX items_repo_number ON items(repo_id, number);
CREATE INDEX items_updated ON items(updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX items_repo_state ON items(repo_id, state, updated_at DESC);
CREATE INDEX items_unread ON items(updated_at DESC) WHERE unread_kind != 0 AND deleted_at IS NULL;
CREATE INDEX items_involves ON items(involves, state) WHERE involves != 0;
CREATE INDEX items_snoozed ON items(snoozed_until) WHERE snoozed_until IS NOT NULL;
CREATE INDEX items_created ON items(created_at);
CREATE INDEX items_closed ON items(closed_at) WHERE closed_at IS NOT NULL;
CREATE INDEX items_parent ON items(parent_node_id) WHERE parent_node_id IS NOT NULL;

CREATE TABLE item_labels(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  label_id INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY(item_id, label_id)
) WITHOUT ROWID;
CREATE INDEX item_labels_label ON item_labels(label_id, item_id);

CREATE TABLE item_assignees(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  login TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY(item_id, login)
) WITHOUT ROWID;
CREATE INDEX item_assignees_login ON item_assignees(login, item_id);

CREATE TABLE sub_issues(
  parent_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  child_node_id TEXT NOT NULL,
  child_ref TEXT NOT NULL,
  PRIMARY KEY(parent_id, child_node_id)
) WITHOUT ROWID;

CREATE TABLE pr_meta(
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  is_draft INTEGER NOT NULL DEFAULT 0,
  base_ref TEXT NOT NULL DEFAULT '',
  head_ref TEXT NOT NULL DEFAULT '',
  head_oid TEXT NOT NULL DEFAULT '',
  merged_at INTEGER,
  mergeable TEXT NOT NULL DEFAULT 'unknown',
  merge_state TEXT NOT NULL DEFAULT '',
  review_decision TEXT,
  checks_state TEXT,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  changed_files INTEGER NOT NULL DEFAULT 0,
  commits INTEGER NOT NULL DEFAULT 0,
  auto_merge INTEGER NOT NULL DEFAULT 0,
  viewer_can_merge INTEGER NOT NULL DEFAULT 0,
  merge_methods TEXT NOT NULL DEFAULT '["merge","squash","rebase"]',
  checks_synced_at INTEGER
);
CREATE INDEX pr_meta_checks ON pr_meta(checks_state);

CREATE TABLE pr_review_requests(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reviewer TEXT NOT NULL,
  is_team INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(item_id, reviewer)
) WITHOUT ROWID;

CREATE TABLE pr_reviews(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  author TEXT,
  state TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  submitted_at INTEGER NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(item_id, node_id)
) WITHOUT ROWID;

CREATE TABLE pr_checks(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  state TEXT NOT NULL,
  url TEXT,
  summary TEXT,
  started_at INTEGER,
  completed_at INTEGER,
  PRIMARY KEY(item_id, name)
) WITHOUT ROWID;

CREATE TABLE pr_files(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  head_oid TEXT NOT NULL,
  position INTEGER NOT NULL,
  path TEXT NOT NULL,
  previous_path TEXT,
  status TEXT NOT NULL,
  additions INTEGER NOT NULL,
  deletions INTEGER NOT NULL,
  patch TEXT,
  PRIMARY KEY(item_id, path)
) WITHOUT ROWID;

CREATE TABLE comments(
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  author TEXT,
  author_association TEXT,
  body TEXT NOT NULL,
  body_html TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  edited INTEGER NOT NULL DEFAULT 0,
  minimized TEXT,
  reply_to TEXT,
  viewer_can_update INTEGER NOT NULL DEFAULT 0,
  viewer_can_delete INTEGER NOT NULL DEFAULT 0,
  viewer_did_author INTEGER NOT NULL DEFAULT 0,
  local_state INTEGER NOT NULL DEFAULT 0,
  UNIQUE(item_id, node_id)
);
CREATE INDEX comments_item ON comments(item_id, created_at);

CREATE TABLE reactions(
  subject_node TEXT NOT NULL,
  content TEXT NOT NULL,
  count INTEGER NOT NULL,
  viewer_reacted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(subject_node, content)
) WITHOUT ROWID;

CREATE TABLE timeline_events(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(item_id, node_id)
) WITHOUT ROWID;

CREATE VIRTUAL TABLE items_fts USING fts5(
  title, body, comments,
  content='', contentless_delete=1,
  tokenize='unicode61 remove_diacritics 2',
  prefix='2 3'
);

CREATE TABLE views(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'view',
  scope TEXT NOT NULL DEFAULT 'all',
  position INTEGER NOT NULL
);

CREATE TABLE snippets(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  shortcut TEXT,
  position INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE rules(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  scope TEXT NOT NULL DEFAULT 'all',
  query TEXT NOT NULL,
  trigger TEXT NOT NULL,
  actions TEXT NOT NULL,
  position INTEGER NOT NULL,
  fire_count INTEGER NOT NULL DEFAULT 0,
  last_fired_at INTEGER
);

CREATE TABLE rule_runs(
  rule_id TEXT NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  item_version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY(rule_id, item_id, item_version)
) WITHOUT ROWID;

CREATE TABLE boards(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'issues',
  query TEXT NOT NULL,
  grouping TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE outbox(
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  item_id INTEGER,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  inverse TEXT,
  state TEXT NOT NULL,
  undo_until INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  sent_at INTEGER,
  completed_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX outbox_due ON outbox(state, next_attempt_at);

CREATE TABLE undo_journal(
  token TEXT PRIMARY KEY,
  entries TEXT NOT NULL,
  ops TEXT NOT NULL DEFAULT '[]',
  expires_at INTEGER NOT NULL
);

CREATE TABLE change_log(
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  actor TEXT,
  mentions_me INTEGER NOT NULL DEFAULT 0,
  detail TEXT
);
CREATE INDEX change_log_at ON change_log(at DESC);

CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
