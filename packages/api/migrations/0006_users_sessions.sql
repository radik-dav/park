-- Аутентификация и аккаунты (issue #58, ADR-020).
-- password_hash NULL — шов под OIDC: внешний пользователь логинится через
-- external_subject (iss:sub) и пароля не имеет.
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    external_subject TEXT UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'annotator')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- В БД хранится только SHA-256 хеш токена: утечка БД не даёт живых токенов.
CREATE TABLE sessions (
    token_sha256 TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
