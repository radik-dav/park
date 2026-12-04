use sqlx::PgPool;

use crate::application::repository::RepositoryError;

pub async fn migrate(pool: &PgPool) -> Result<(), RepositoryError> {
    sqlx::migrate!("./migrations-postgres").run(pool).await?;
    Ok(())
}
