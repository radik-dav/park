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

#[tokio::test]
async fn scene_registry_preserves_kind_and_cloud_metadata() {
    use pca_api::domain::scene::SceneKind;

    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await
        .expect("repo");
    repo.save(&point_cloud_document("local.pcd", 2), None)
        .await
        .expect("local scene");
    let image: Value = serde_json::from_str(include_str!("../../../examples/annotation-v2.json"))
        .expect("image fixture");
    repo.save(&image, None).await.expect("image scene");

    let cloud = repo
        .save_scene_cloud(
            "datasets/hf/scene.pcd",
            "scene.pcd",
            "pcd",
            "clouds/hf/scene-v1.pcd",
            "revision-1",
        )
        .await
        .expect("cloud scene");
    let updated_cloud = repo
        .save_scene_cloud(
            "datasets/hf/scene.pcd",
            "scene.pcd",
            "pcd",
            "clouds/hf/scene-v2.pcd",
            "revision-2",
        )
        .await
        .expect("cloud upsert");
    assert_eq!(updated_cloud.id, cloud.id);
    assert_eq!(updated_cloud.kind, SceneKind::PointCloud);
    assert_eq!(updated_cloud.source, "huggingface");
    assert_eq!(updated_cloud.object_count, 0);

    let scenes = repo.list_scenes().await.expect("scene registry");
    assert_eq!(scenes.len(), 3);
    let image = repo
        .find_scene_by_key("datasets/demo-001/street-001.jpg")
        .await
        .expect("image lookup")
        .expect("image exists");
    assert_eq!(image.kind, SceneKind::Image);
    assert_eq!(image.source, "local-file");
    assert_eq!(image.object_count, 4);
    assert_eq!(
        repo.scene_cloud_path(image.id).await.expect("local path"),
        None
    );
    assert_eq!(
        repo.scene_cloud_path(cloud.id).await.expect("cloud path"),
        Some("clouds/hf/scene-v2.pcd".to_string())
    );
    assert!(
        repo.find_scene_by_key("missing.pcd")
            .await
            .expect("missing lookup")
            .is_none()
    );
    assert!(matches!(
        repo.scene_cloud_path(999_999)
            .await
            .expect_err("missing cloud scene"),
        RepositoryError::NotFound
    ));
    let stored_revision: String =
        sqlx::query_scalar("SELECT hf_revision FROM scenes WHERE id = $1")
            .bind(cloud.id)
            .fetch_one(&database.pool)
            .await
            .expect("stored HF revision");
    assert_eq!(stored_revision, "revision-2");
}

#[tokio::test]
async fn deleting_scene_cascades_documents_revisions_and_review_events() {
    use pca_api::domain::review::SceneStatus;

    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await
        .expect("repo");
    let owner = repo
        .create_user("owner", Some("phc"), Role::Owner)
        .await
        .expect("owner");
    let cloud = repo
        .save_scene_cloud(
            "hf/delete.pcd",
            "delete.pcd",
            "pcd",
            "clouds/hf/delete.pcd",
            "revision-1",
        )
        .await
        .expect("cloud scene");
    repo.save(&point_cloud_document("hf/delete.pcd", 1), None)
        .await
        .expect("annotations");
    repo.transition_scene_status(cloud.id, SceneStatus::Approved, owner.id, None)
        .await
        .expect("review event");

    assert_eq!(
        repo.delete_scene(cloud.id).await.expect("delete scene"),
        Some("clouds/hf/delete.pcd".to_string())
    );
    assert!(matches!(
        repo.load("hf/delete.pcd")
            .await
            .expect_err("deleted annotations"),
        RepositoryError::NotFound
    ));
    let counts: (i64, i64, i64) = sqlx::query_as(
        "SELECT
             (SELECT COUNT(*) FROM annotation_documents),
             (SELECT COUNT(*) FROM annotation_revisions),
             (SELECT COUNT(*) FROM scene_review_events)",
    )
    .fetch_one(&database.pool)
    .await
    .expect("cascade counts");
    assert_eq!(counts, (0, 0, 0));
    assert!(matches!(
        repo.delete_scene(cloud.id)
            .await
            .expect_err("repeated delete"),
        RepositoryError::NotFound
    ));
}

#[tokio::test]
async fn classes_follow_sorting_conflict_and_document_independence_contract() {
    use pca_api::domain::class_definition::ClassDefinition;

    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    repo.create_class(&test_class("pedestrian", "Пешеход"))
        .await
        .expect("pedestrian");
    repo.create_class(&test_class("car", "Автомобиль"))
        .await
        .expect("car");
    let classes = repo.list_classes().await.expect("sorted classes");
    let labels: Vec<&str> = classes.iter().map(|class| class.label.as_str()).collect();
    assert_eq!(labels, ["Автомобиль", "Пешеход"]);

    assert!(matches!(
        repo.create_class(&test_class("car", "Другой"))
            .await
            .expect_err("duplicate id"),
        RepositoryError::ClassConflict
    ));
    assert!(matches!(
        repo.create_class(&test_class("vehicle", "Автомобиль"))
            .await
            .expect_err("duplicate label"),
        RepositoryError::ClassConflict
    ));
    repo.update_class("car", "Авто", "#abcdef")
        .await
        .expect("update class");
    let updated = repo
        .list_classes()
        .await
        .expect("updated classes")
        .into_iter()
        .find(|class| class.id == "car")
        .expect("updated car");
    assert_eq!(
        updated,
        ClassDefinition {
            id: "car".to_string(),
            label: "Авто".to_string(),
            color: "#abcdef".to_string(),
        }
    );
    assert!(matches!(
        repo.update_class("car", "Пешеход", "#123456")
            .await
            .expect_err("conflicting update"),
        RepositoryError::ClassConflict
    ));
    assert!(matches!(
        repo.update_class("missing", "Отсутствует", "#123456")
            .await
            .expect_err("missing update"),
        RepositoryError::ClassNotFound
    ));
    assert!(matches!(
        repo.delete_class("missing")
            .await
            .expect_err("missing delete"),
        RepositoryError::ClassNotFound
    ));

    let document = point_cloud_document("classes.pcd", 1);
    repo.save(&document, None).await.expect("annotations");
    repo.delete_class("car").await.expect("delete class");
    assert_eq!(repo.load("classes.pcd").await.expect("document"), document);
}

#[tokio::test]
async fn review_transitions_are_atomic_and_history_is_newest_first() {
    use pca_api::domain::review::SceneStatus;

    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50)
        .await
        .expect("repo");
    let owner = repo
        .create_user("owner", Some("phc"), Role::Owner)
        .await
        .expect("owner");
    let annotator = repo
        .create_user("annotator", Some("phc"), Role::Annotator)
        .await
        .expect("annotator");
    let document = point_cloud_document("review.pcd", 1);
    repo.save(&document, None).await.expect("scene");
    let scene = repo
        .find_scene_by_key("review.pcd")
        .await
        .expect("scene lookup")
        .expect("scene exists");
    assert_eq!(
        repo.scene_status(scene.id).await.expect("initial status"),
        SceneStatus::Draft
    );
    assert!(matches!(
        repo.scene_status(999_999)
            .await
            .expect_err("missing status"),
        RepositoryError::NotFound
    ));
    assert!(matches!(
        repo.list_review_events(999_999)
            .await
            .expect_err("missing history"),
        RepositoryError::NotFound
    ));
    assert!(matches!(
        repo.transition_scene_status(999_999, SceneStatus::InReview, owner.id, None)
            .await
            .expect_err("missing transition"),
        RepositoryError::NotFound
    ));

    let submitted = repo
        .transition_scene_status(scene.id, SceneStatus::InReview, owner.id, None)
        .await
        .expect("submit review");
    assert_eq!(submitted.from_status, Some(SceneStatus::Draft));
    assert_eq!(submitted.to_status, SceneStatus::InReview);
    assert_eq!(submitted.actor.expect("submission actor").username, "owner");
    assert!(!submitted.auto);
    repo.transition_scene_status(
        scene.id,
        SceneStatus::Approved,
        owner.id,
        Some("готово".to_string()),
    )
    .await
    .expect("approve");
    assert!(matches!(
        repo.transition_scene_status(scene.id, SceneStatus::InReview, owner.id, None)
            .await
            .expect_err("forbidden transition"),
        RepositoryError::InvalidTransition
    ));
    assert_eq!(
        repo.scene_status(scene.id).await.expect("approved status"),
        SceneStatus::Approved
    );
    assert_eq!(
        repo.list_review_events(scene.id)
            .await
            .expect("unchanged history")
            .len(),
        2
    );

    repo.save(&document, Some(annotator.id))
        .await
        .expect("edit approved scene");
    assert_eq!(
        repo.scene_status(scene.id).await.expect("reset status"),
        SceneStatus::Draft
    );
    let events = repo.list_review_events(scene.id).await.expect("history");
    assert_eq!(events.len(), 3);
    assert_eq!(events[0].from_status, Some(SceneStatus::Approved));
    assert_eq!(events[0].to_status, SceneStatus::Draft);
    assert!(events[0].auto);
    assert_eq!(
        events[0].actor.as_ref().expect("edit actor").username,
        "annotator"
    );
    assert_eq!(events[1].to_status, SceneStatus::Approved);
    assert_eq!(events[1].comment.as_deref(), Some("готово"));
    assert_eq!(events[2].to_status, SceneStatus::InReview);
}

fn test_class(id: &str, label: &str) -> pca_api::domain::class_definition::ClassDefinition {
    pca_api::domain::class_definition::ClassDefinition {
        id: id.to_string(),
        label: label.to_string(),
        color: "#3b82f6".to_string(),
    }
}

#[tokio::test]
async fn backend_composition_connects_concurrently_without_rerunning_migrations() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let before: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
        .fetch_one(&database.pool)
        .await
        .expect("migration count before");

    let (first, second) = tokio::join!(
        PostgresAnnotationRepository::connect(&database.connection_url, 50),
        PostgresAnnotationRepository::connect(&database.connection_url, 50)
    );
    first.expect("first connection");
    second.expect("second connection");

    let after: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
        .fetch_one(&database.pool)
        .await
        .expect("migration count after");
    assert_eq!(after, before);
}

#[tokio::test]
async fn backend_composition_builds_postgres_app_for_login_and_me() {
    use axum::{body::Body, http::Request, http::StatusCode};
    use tower::ServiceExt;

    let database = common::postgres::TestPostgres::create_migrated().await;
    let dir = tempfile::tempdir().expect("tempdir");
    let app = pca_api::build_app(
        &database.connection_url,
        50,
        dir.path(),
        None,
        Some(pca_api::OwnerBootstrap {
            username: common::TEST_OWNER_USERNAME.to_string(),
            password: Some(common::TEST_OWNER_PASSWORD.to_string()),
        }),
        None,
        pca_api::api::security::SecurityConfig::default(),
    )
    .await
    .expect("build PostgreSQL app");
    let token = common::login_token(&app).await;
    let response = app
        .oneshot(
            Request::get("/api/auth/me")
                .header("cookie", common::session_cookie(&token))
                .body(Body::empty())
                .expect("me request"),
        )
        .await
        .expect("me response");

    assert_eq!(response.status(), StatusCode::OK);
    assert!(!dir.path().join("test.db").exists());
}
