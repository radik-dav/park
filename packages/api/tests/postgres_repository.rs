#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use pca_api::{
    application::{
        auth::{AuthError, AuthRepository},
        repository::{AnnotationRepository, RepositoryError},
    },
    domain::user::Role,
    infrastructure::postgres::PostgresAnnotationRepository,
};
use serde_json::{Value, json};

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

#[tokio::test]
async fn v1_and_v2_documents_roundtrip_from_jsonb() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    let v1 = point_cloud_document("scene-a.pcd", 0);
    let v2: Value = serde_json::from_str(include_str!("../../../examples/annotation-v2.json"))
        .expect("v2 fixture");

    assert_eq!(repo.save(&v1, None).await.expect("save v1"), v1);
    assert_eq!(repo.load("scene-a.pcd").await.expect("load v1"), v1);
    assert_eq!(repo.save(&v2, None).await.expect("save v2"), v2);
    assert_eq!(
        repo.load("datasets/demo-001/street-001.jpg")
            .await
            .expect("load v2"),
        v2
    );

    let revisions = repo
        .list_revisions("datasets/demo-001/street-001.jpg")
        .await
        .expect("v2 revisions");
    assert_eq!(revisions.len(), 1);
    assert_eq!(revisions[0].revision, 1);
    assert_eq!(revisions[0].object_count, 4);
}

#[tokio::test]
async fn revisions_retention_and_errors_follow_contract() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool.clone(), 2)
        .await
        .expect("limited repo");
    let broken = json!({ "scene": { "sourcePointCloud": { "format": "pcd" } } });

    assert!(matches!(
        repo.save(&broken, None).await.expect_err("missing key"),
        RepositoryError::MissingSceneId
    ));
    assert!(matches!(
        repo.load("missing.pcd").await.expect_err("missing scene"),
        RepositoryError::NotFound
    ));
    assert!(matches!(
        repo.list_revisions("missing.pcd")
            .await
            .expect_err("missing revisions"),
        RepositoryError::NotFound
    ));
    assert!(matches!(
        repo.load_revision("missing.pcd", 1)
            .await
            .expect_err("missing revision scene"),
        RepositoryError::NotFound
    ));

    for count in 1..=3 {
        repo.save(&point_cloud_document("limited.pcd", count), None)
            .await
            .expect("save limited scene");
    }
    let revisions = repo.list_revisions("limited.pcd").await.expect("list");
    let numbers: Vec<i64> = revisions.iter().map(|item| item.revision).collect();
    assert_eq!(numbers, [3, 2]);
    assert!(matches!(
        repo.load_revision("limited.pcd", 1)
            .await
            .expect_err("pruned revision"),
        RepositoryError::RevisionNotFound
    ));
    assert_eq!(
        repo.load_revision("limited.pcd", 2)
            .await
            .expect("second revision"),
        point_cloud_document("limited.pcd", 2)
    );
    assert_eq!(
        repo.load("limited.pcd").await.expect("latest"),
        point_cloud_document("limited.pcd", 3)
    );

    let unlimited = PostgresAnnotationRepository::from_pool(database.pool, 0)
        .await
        .expect("unlimited repo");
    for count in 1..=3 {
        unlimited
            .save(&point_cloud_document("unlimited.pcd", count), None)
            .await
            .expect("save unlimited scene");
    }
    let revisions = unlimited
        .list_revisions("unlimited.pcd")
        .await
        .expect("unlimited revisions");
    let numbers: Vec<i64> = revisions.iter().map(|item| item.revision).collect();
    assert_eq!(numbers, [3, 2, 1]);
    assert!(matches!(
        unlimited
            .load_revision("unlimited.pcd", 99)
            .await
            .expect_err("unknown revision"),
        RepositoryError::RevisionNotFound
    ));
}

#[tokio::test]
async fn save_resets_non_draft_status() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await
        .expect("repo");
    let document = point_cloud_document("approved.pcd", 1);
    repo.save(&document, None).await.expect("first save");
    sqlx::query("UPDATE scenes SET status = 'approved' WHERE scene_key = $1")
        .bind("approved.pcd")
        .execute(&database.pool)
        .await
        .expect("approve scene");

    repo.save(&document, None).await.expect("second save");

    let status: String = sqlx::query_scalar("SELECT status FROM scenes WHERE scene_key = $1")
        .bind("approved.pcd")
        .fetch_one(&database.pool)
        .await
        .expect("scene status");
    assert_eq!(status, "draft");
    let event: (String, String, bool, Option<i64>) =
        sqlx::query_as("SELECT from_status, to_status, auto, actor_id FROM scene_review_events")
            .fetch_one(&database.pool)
            .await
            .expect("automatic review event");
    assert_eq!(event.0, "approved");
    assert_eq!(event.1, "draft");
    assert!(event.2);
    assert_eq!(event.3, None);
}

#[tokio::test]
async fn concurrent_saves_create_exactly_one_revision_each() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    let document = point_cloud_document("concurrent.pcd", 1);
    let mut tasks = tokio::task::JoinSet::new();

    for _ in 0..20 {
        let repo = repo.clone();
        let document = document.clone();
        tasks.spawn(async move { repo.save(&document, None).await });
    }
    while let Some(result) = tasks.join_next().await {
        result.expect("join save").expect("concurrent save");
    }

    let revisions = repo
        .list_revisions("concurrent.pcd")
        .await
        .expect("concurrent revisions");
    assert_eq!(revisions.len(), 20);
    assert_eq!(revisions[0].revision, 20);
}

fn point_cloud_document(scene_key: &str, object_count: usize) -> Value {
    let objects: Vec<Value> = (0..object_count)
        .map(|index| json!({ "id": format!("object-{index}") }))
        .collect();
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": scene_key,
            "name": scene_key,
            "sourcePointCloud": {
                "relativePath": scene_key,
                "format": "pcd"
            },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": objects
    })
}
