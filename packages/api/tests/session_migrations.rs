// Регрессионные тесты миграций сессий; unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use sqlx::SqlitePool;

#[tokio::test]
async fn cookie_only_upgrade_revokes_pre_upgrade_sessions() {
    let pool = SqlitePool::connect("sqlite::memory:")
        .await
        .expect("in-memory SQLite");
    sqlx::raw_sql(
        "CREATE TABLE users (id INTEGER PRIMARY KEY);
         CREATE TABLE sessions (
             token_sha256 TEXT PRIMARY KEY,
             user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
             expires_at TEXT NOT NULL
         );
         INSERT INTO users (id) VALUES (1);
         INSERT INTO sessions (token_sha256, user_id, expires_at)
         VALUES ('pre-cookie-token-hash', 1, '2999-01-01 00:00:00');",
    )
    .execute(&pool)
    .await
    .expect("pre-cookie schema and session");

    sqlx::raw_sql(include_str!(
        "../migrations/0008_revoke_pre_cookie_sessions.sql"
    ))
    .execute(&pool)
    .await
    .expect("cookie-only migration");

    let remaining_sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sessions")
        .fetch_one(&pool)
        .await
        .expect("count sessions");
    assert_eq!(
        remaining_sessions, 0,
        "старый токен не должен авторизоваться через park_session после обновления"
    );
}
