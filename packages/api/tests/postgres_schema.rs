#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use pca_api::application::repository::RepositoryError;
use pca_api::infrastructure::postgres::{self, PostgresAnnotationRepository};

#[tokio::test]
async fn migrate_creates_schema_without_default_classes() {
    let database = common::postgres::TestPostgres::create_without_migrations().await;
    postgres::migrations::migrate(&database.pool)
        .await
        .expect("migrate");

    let classes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM class_definitions")
        .fetch_one(&database.pool)
        .await
        .expect("count classes");
    assert_eq!(
        classes, 0,
        "schema-only init не выполняет fresh-install seed"
    );

    postgres::migrations::migrate(&database.pool)
        .await
        .expect("idempotent migrate");
}

#[tokio::test]
async fn repository_connect_does_not_create_schema() {
    let database = common::postgres::TestPostgres::create_without_migrations().await;
    let error = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await
        .expect_err("schema must be absent");
    assert!(matches!(error, RepositoryError::SchemaNotInitialized));

    let scenes: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'scenes'",
    )
    .fetch_one(&database.pool)
    .await
    .expect("inspect schema");
    assert_eq!(scenes, 0);
}
