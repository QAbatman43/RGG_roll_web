-- Server data only. Game lists and media remain in the static site.
-- Production schema was created in the D1 console on 2026-12-24.
-- Keep this migration idempotent so Wrangler can record it later.

CREATE TABLE IF NOT EXISTS roles (
    code TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE
);

INSERT OR IGNORE INTO roles (code, label) VALUES
    ('super_admin', 'Суперадмин'),
    ('admin', 'Админ'),
    ('participant', 'Участник'),
    ('viewer', 'Зритель');

CREATE TABLE IF NOT EXISTS users (
    twitch_id TEXT PRIMARY KEY,
    twitch_login TEXT NOT NULL,
    role_code TEXT NOT NULL DEFAULT 'viewer' REFERENCES roles(code),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    last_login_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash TEXT PRIMARY KEY,
    twitch_id TEXT NOT NULL REFERENCES users(twitch_id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions(twitch_id);
CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON user_sessions(expires_at);

CREATE TABLE IF NOT EXISTS oauth_attempts (
    state_hash TEXT PRIMARY KEY,
    return_origin TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_tickets (
    ticket_hash TEXT PRIMARY KEY,
    twitch_id TEXT NOT NULL REFERENCES users(twitch_id) ON DELETE CASCADE,
    return_origin TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS role_changes (
    id INTEGER PRIMARY KEY,
    actor_twitch_id TEXT REFERENCES users(twitch_id) ON DELETE SET NULL,
    subject_twitch_id TEXT NOT NULL REFERENCES users(twitch_id) ON DELETE CASCADE,
    old_role_code TEXT REFERENCES roles(code),
    new_role_code TEXT NOT NULL REFERENCES roles(code),
    changed_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS role_changes_subject_idx ON role_changes(subject_twitch_id, changed_at);

CREATE TABLE IF NOT EXISTS wheel_modes (
    code TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE
);

INSERT OR IGNORE INTO wheel_modes (code, label) VALUES
    ('standard', 'Базовое колесо'),
    ('weapon', 'Оружейное колесо'),
    ('start', 'Стартовое колесо');

CREATE TABLE IF NOT EXISTS user_progress (
    twitch_id TEXT PRIMARY KEY REFERENCES users(twitch_id) ON DELETE CASCADE,
    spark_rolls INTEGER NOT NULL DEFAULT 0 CHECK (spark_rolls >= 0),
    spark_claims INTEGER NOT NULL DEFAULT 0 CHECK (spark_claims >= 0),
    start_wheel_completed INTEGER NOT NULL DEFAULT 0 CHECK (start_wheel_completed IN (0, 1)),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS wheel_progress (
    twitch_id TEXT NOT NULL REFERENCES users(twitch_id) ON DELETE CASCADE,
    mode_code TEXT NOT NULL REFERENCES wheel_modes(code),
    pity_count INTEGER NOT NULL DEFAULT 0 CHECK (pity_count >= 0),
    PRIMARY KEY (twitch_id, mode_code)
);

CREATE TABLE IF NOT EXISTS wheel_removals (
    twitch_id TEXT NOT NULL,
    mode_code TEXT NOT NULL,
    removal_no INTEGER NOT NULL CHECK (removal_no > 0),
    entry_text TEXT NOT NULL CHECK (length(entry_text) > 0),
    source TEXT NOT NULL CHECK (source IN ('roll', 'spark')),
    counted_for_pity INTEGER NOT NULL CHECK (counted_for_pity IN (0, 1)),
    pity_before INTEGER NOT NULL DEFAULT -1 CHECK (pity_before >= -1),
    removed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (twitch_id, mode_code, removal_no),
    UNIQUE (twitch_id, mode_code, entry_text),
    FOREIGN KEY (twitch_id, mode_code)
        REFERENCES wheel_progress(twitch_id, mode_code) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS global_modes (
    code TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE
);

INSERT OR IGNORE INTO global_modes (code, label) VALUES
    ('normal', 'Обычные глобалы'),
    ('comp', 'Компетитив глобалы'),
    ('special', 'Спецролльные глобалы');

CREATE TABLE IF NOT EXISTS global_removals (
    twitch_id TEXT NOT NULL REFERENCES users(twitch_id) ON DELETE CASCADE,
    mode_code TEXT NOT NULL REFERENCES global_modes(code),
    removal_no INTEGER NOT NULL CHECK (removal_no > 0),
    entry_text TEXT NOT NULL CHECK (length(entry_text) > 0),
    removed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (twitch_id, mode_code, removal_no),
    UNIQUE (twitch_id, mode_code, entry_text)
);
