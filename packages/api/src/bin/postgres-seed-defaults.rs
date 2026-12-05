use std::{env, process::ExitCode};

use pca_api::{
    application::repository::RepositoryError,
    infrastructure::postgres::migrations::seed_default_classes,
};
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() -> ExitCode {
    let database_url = match env::var("DATABASE_URL") {
        Ok(value) if !value.is_empty() => value,
        _ => {
            eprintln!("DATABASE_URL обязателен для postgres-seed-defaults");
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

    match seed_default_classes(&pool).await {
        Ok(()) => {
            println!("Встроенные классы PostgreSQL инициализированы");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Не удалось инициализировать встроенные классы PostgreSQL: {error}");
            ExitCode::FAILURE
        }
    }
}
