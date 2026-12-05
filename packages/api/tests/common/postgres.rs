#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::{env, str::FromStr};

use pca_api::infrastructure::postgres;
use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use uuid::Uuid;

pub struct TestPostgres {
    pub pool: PgPool,
    pub schema: String,
    pub connection_url: String,
}

impl TestPostgres {
    pub async fn create_without_migrations() -> Self {
        let database_url = env::var("PCA_TEST_POSTGRES_URL")
            .expect("PCA_TEST_POSTGRES_URL is required for PostgreSQL tests");
        let admin = PgPoolOptions::new()
            .max_connections(1)
            .connect(&database_url)
            .await
            .expect("connect to administrative PostgreSQL database");
        let schema = format!("pca_test_{}", Uuid::new_v4().simple());
        // Имя состоит из фиксированного prefix и UUID, пользовательский ввод отсутствует.
        sqlx::query(sqlx::AssertSqlSafe(format!(r#"CREATE SCHEMA "{schema}""#)))
            .execute(&admin)
            .await
            .expect("create isolated PostgreSQL schema");
        admin.close().await;

        let options = PgConnectOptions::from_str(&database_url)
            .expect("parse PCA_TEST_POSTGRES_URL")
            .options([("search_path", schema.as_str())]);
        let pool = PgPoolOptions::new()
            .max_connections(25)
            .connect_with(options)
            .await
            .expect("connect to isolated PostgreSQL schema");
        let separator = if database_url.contains('?') { '&' } else { '?' };
        let connection_url = format!("{database_url}{separator}options=-csearch_path%3D{schema}");

        Self {
            pool,
            schema,
            connection_url,
        }
    }

    pub async fn create_migrated() -> Self {
        let database = Self::create_without_migrations().await;
        postgres::migrations::migrate(&database.pool)
            .await
            .expect("migrate isolated PostgreSQL schema");
        database
    }
}
