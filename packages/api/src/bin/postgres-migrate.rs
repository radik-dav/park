use std::{env, process::ExitCode};

use pca_api::{
    application::repository::RepositoryError, infrastructure::postgres::migrations::migrate,
};
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() -> ExitCode {
    let database_url = match env::var("DATABASE_URL") {
        Ok(value) if !value.is_empty() => value,
        _ => {
            eprintln!("DATABASE_URL обязателен для postgres-migrate");
            return ExitCode::from(2);
        }
    };
    if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
        eprintln!("{}", RepositoryError::UnsupportedDatabaseUrl);
        return ExitCode::from(2);
    }

    let pool = match PgPoolOptions::new()
        .max_connections(1)
        .connect(&database_url)
        .await
    {
        Ok(pool) => pool,
        Err(error) => {
            eprintln!("Не удалось подключиться к PostgreSQL: {error}");
            return ExitCode::FAILURE;
        }
    };

    match migrate(&pool).await {
        Ok(()) => {
            println!("Миграции PostgreSQL применены");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Не удалось применить миграции PostgreSQL: {error}");
            ExitCode::FAILURE
        }
    }
}
