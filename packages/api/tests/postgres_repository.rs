#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use pca_api::{
    application::auth::{AuthError, AuthRepository},
    domain::user::Role,
    infrastructure::postgres::PostgresAnnotationRepository,
};

#[tokio::test]
async fn users_and_sessions_follow_existing_contract() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    let owner = repo
        .create_user("owner", Some("phc"), Role::Owner)
        .await
        .expect("owner");
    assert_eq!(repo.count_users().await.expect("count"), 1);
    assert!(matches!(
        repo.create_user("owner", None, Role::Annotator)
            .await
            .expect_err("duplicate"),
        AuthError::UserConflict
    ));

    repo.insert_session("live", owner.id, "2999-01-01T00:00:00+00:00")
        .await
        .expect("live");
    repo.insert_session("expired", owner.id, "2000-01-01T00:00:00+00:00")
        .await
        .expect("expired");
    assert_eq!(
        repo.find_session("live")
            .await
            .expect("find")
            .map(|user| user.id),
        Some(owner.id)
    );
    assert!(
        repo.find_session("expired")
            .await
            .expect("expired lookup")
            .is_none()
    );
    repo.delete_session("live").await.expect("logout");
    assert!(
        repo.find_session("live")
            .await
            .expect("deleted lookup")
            .is_none()
    );
}

#[tokio::test]
async fn external_users_and_sorted_listing_follow_existing_contract() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    let external = repo
        .create_user("z-external", None, Role::Annotator)
        .await
        .expect("external user");
    repo.create_user("a-owner", Some("phc"), Role::Owner)
        .await
        .expect("owner");

    let (found, password_hash) = repo
        .find_user_with_hash("z-external")
        .await
        .expect("find external")
        .expect("external exists");
    assert_eq!(found, external);
    assert_eq!(password_hash, None);
    assert!(
        repo.find_user_with_hash("missing")
            .await
            .expect("missing lookup")
            .is_none()
    );

    let users = repo.list_users().await.expect("list users");
    let usernames: Vec<&str> = users.iter().map(|user| user.username.as_str()).collect();
    assert_eq!(usernames, ["a-owner", "z-external"]);
}

#[tokio::test]
async fn deleting_user_cascades_sessions() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await
        .expect("repo");
    let owner = repo
        .create_user("owner", Some("phc"), Role::Owner)
        .await
        .expect("owner");
    repo.insert_session("session", owner.id, "2999-01-01T00:00:00+00:00")
        .await
        .expect("session");

    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(owner.id)
        .execute(&database.pool)
        .await
        .expect("delete user");

    let sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sessions")
        .fetch_one(&database.pool)
        .await
        .expect("count sessions");
    assert_eq!(sessions, 0);
    assert!(
        repo.find_session("session")
            .await
            .expect("lookup")
            .is_none()
    );
}
