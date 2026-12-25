-- Rebuild every application table with an integer primary key and integer FKs.
-- Run once, after 0002_roles.sql. Apply as a single D1 migration/batch.
-- rowid preserves a stable ID for rows that previously used a natural key.

PRAGMA defer_foreign_keys = ON;

CREATE TABLE roles_new (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL UNIQUE
);
INSERT INTO roles_new (id, code, label)
SELECT rowid, code, label FROM roles;

CREATE TABLE users_new (
    id INTEGER PRIMARY KEY,
    twitch_id TEXT NOT NULL UNIQUE,
    twitch_login TEXT NOT NULL,
    role_id INTEGER NOT NULL REFERENCES roles_new(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    last_login_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO users_new (id, twitch_id, twitch_login, role_id, created_at, last_login_at)
SELECT u.rowid, u.twitch_id, u.twitch_login, r.id, u.created_at, u.last_login_at
FROM users u JOIN roles_new r ON r.code = u.role_code;

CREATE TABLE user_sessions_new (
    id INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
);
INSERT INTO user_sessions_new (id, token_hash, user_id, created_at, expires_at, revoked_at)
SELECT s.rowid, s.token_hash, u.id, s.created_at, s.expires_at, s.revoked_at
FROM user_sessions s JOIN users_new u ON u.twitch_id = s.twitch_id;

CREATE TABLE oauth_attempts_new (
    id INTEGER PRIMARY KEY,
    state_hash TEXT NOT NULL UNIQUE,
    return_origin TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
INSERT INTO oauth_attempts_new (id, state_hash, return_origin, expires_at)
SELECT rowid, state_hash, return_origin, expires_at FROM oauth_attempts;

CREATE TABLE login_tickets_new (
    id INTEGER PRIMARY KEY,
    ticket_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
    return_origin TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
INSERT INTO login_tickets_new (id, ticket_hash, user_id, return_origin, expires_at)
SELECT t.rowid, t.ticket_hash, u.id, t.return_origin, t.expires_at
FROM login_tickets t JOIN users_new u ON u.twitch_id = t.twitch_id;

CREATE TABLE role_changes_new (
    id INTEGER PRIMARY KEY,
    actor_user_id INTEGER REFERENCES users_new(id) ON DELETE SET NULL,
    subject_user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
    old_role_id INTEGER REFERENCES roles_new(id),
    new_role_id INTEGER NOT NULL REFERENCES roles_new(id),
    changed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO role_changes_new (id, actor_user_id, subject_user_id, old_role_id, new_role_id, changed_at)
SELECT c.id, actor.id, subject.id, old_role.id, new_role.id, c.changed_at
FROM role_changes c
LEFT JOIN users_new actor ON actor.twitch_id = c.actor_twitch_id
JOIN users_new subject ON subject.twitch_id = c.subject_twitch_id
LEFT JOIN roles_new old_role ON old_role.code = c.old_role_code
JOIN roles_new new_role ON new_role.code = c.new_role_code;

CREATE TABLE wheel_modes_new (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL UNIQUE
);
INSERT INTO wheel_modes_new (id, code, label)
SELECT rowid, code, label FROM wheel_modes;

CREATE TABLE user_progress_new (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users_new(id) ON DELETE CASCADE,
    spark_rolls INTEGER NOT NULL DEFAULT 0 CHECK (spark_rolls >= 0),
    spark_claims INTEGER NOT NULL DEFAULT 0 CHECK (spark_claims >= 0),
    start_wheel_completed INTEGER NOT NULL DEFAULT 0 CHECK (start_wheel_completed IN (0, 1)),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO user_progress_new (id, user_id, spark_rolls, spark_claims, start_wheel_completed, revision, updated_at)
SELECT p.rowid, u.id, p.spark_rolls, p.spark_claims, p.start_wheel_completed, p.revision, p.updated_at
FROM user_progress p JOIN users_new u ON u.twitch_id = p.twitch_id;

CREATE TABLE wheel_progress_new (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
    mode_id INTEGER NOT NULL REFERENCES wheel_modes_new(id),
    pity_count INTEGER NOT NULL DEFAULT 0 CHECK (pity_count >= 0),
    UNIQUE (user_id, mode_id)
);
INSERT INTO wheel_progress_new (id, user_id, mode_id, pity_count)
SELECT p.rowid, u.id, m.id, p.pity_count
FROM wheel_progress p
JOIN users_new u ON u.twitch_id = p.twitch_id
JOIN wheel_modes_new m ON m.code = p.mode_code;

CREATE TABLE wheel_removals_new (
    id INTEGER PRIMARY KEY,
    wheel_progress_id INTEGER NOT NULL REFERENCES wheel_progress_new(id) ON DELETE CASCADE,
    removal_no INTEGER NOT NULL CHECK (removal_no > 0),
    entry_text TEXT NOT NULL CHECK (length(entry_text) > 0),
    source TEXT NOT NULL CHECK (source IN ('roll', 'spark')),
    counted_for_pity INTEGER NOT NULL CHECK (counted_for_pity IN (0, 1)),
    pity_before INTEGER NOT NULL DEFAULT -1 CHECK (pity_before >= -1),
    removed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (wheel_progress_id, removal_no),
    UNIQUE (wheel_progress_id, entry_text)
);
INSERT INTO wheel_removals_new (id, wheel_progress_id, removal_no, entry_text, source, counted_for_pity, pity_before, removed_at)
SELECT r.rowid, p.id, r.removal_no, r.entry_text, r.source, r.counted_for_pity, r.pity_before, r.removed_at
FROM wheel_removals r
JOIN wheel_progress_new p
JOIN users_new u ON u.id = p.user_id AND u.twitch_id = r.twitch_id
JOIN wheel_modes_new m ON m.id = p.mode_id AND m.code = r.mode_code;

CREATE TABLE global_modes_new (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL UNIQUE
);
INSERT INTO global_modes_new (id, code, label)
SELECT rowid, code, label FROM global_modes;

CREATE TABLE global_removals_new (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
    mode_id INTEGER NOT NULL REFERENCES global_modes_new(id),
    removal_no INTEGER NOT NULL CHECK (removal_no > 0),
    entry_text TEXT NOT NULL CHECK (length(entry_text) > 0),
    removed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (user_id, mode_id, removal_no),
    UNIQUE (user_id, mode_id, entry_text)
);
INSERT INTO global_removals_new (id, user_id, mode_id, removal_no, entry_text, removed_at)
SELECT r.rowid, u.id, m.id, r.removal_no, r.entry_text, r.removed_at
FROM global_removals r
JOIN users_new u ON u.twitch_id = r.twitch_id
JOIN global_modes_new m ON m.code = r.mode_code;

DROP TABLE wheel_removals;
DROP TABLE global_removals;
DROP TABLE wheel_progress;
DROP TABLE user_progress;
DROP TABLE role_changes;
DROP TABLE user_sessions;
DROP TABLE login_tickets;
DROP TABLE oauth_attempts;
DROP TABLE users;
DROP TABLE wheel_modes;
DROP TABLE global_modes;
DROP TABLE roles;

ALTER TABLE roles_new RENAME TO roles;
ALTER TABLE users_new RENAME TO users;
ALTER TABLE user_sessions_new RENAME TO user_sessions;
ALTER TABLE oauth_attempts_new RENAME TO oauth_attempts;
ALTER TABLE login_tickets_new RENAME TO login_tickets;
ALTER TABLE role_changes_new RENAME TO role_changes;
ALTER TABLE wheel_modes_new RENAME TO wheel_modes;
ALTER TABLE user_progress_new RENAME TO user_progress;
ALTER TABLE wheel_progress_new RENAME TO wheel_progress;
ALTER TABLE wheel_removals_new RENAME TO wheel_removals;
ALTER TABLE global_modes_new RENAME TO global_modes;
ALTER TABLE global_removals_new RENAME TO global_removals;

CREATE INDEX user_sessions_user_idx ON user_sessions(user_id);
CREATE INDEX user_sessions_expiry_idx ON user_sessions(expires_at);
CREATE INDEX role_changes_subject_idx ON role_changes(subject_user_id, changed_at);
