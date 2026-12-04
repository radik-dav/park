use sqlx::PgPool;

use crate::application::repository::RepositoryError;

pub async fn migrate(pool: &PgPool) -> Result<(), RepositoryError> {
    sqlx::migrate!("./migrations-postgres").run(pool).await?;
    Ok(())
}

pub async fn seed_default_classes(pool: &PgPool) -> Result<(), RepositoryError> {
    let mut transaction = pool.begin().await?;
    let inserted: Option<String> = sqlx::query_scalar(
        "INSERT INTO app_seed_history (seed_name) VALUES ('default_classes_v1') \
         ON CONFLICT DO NOTHING RETURNING seed_name",
    )
    .fetch_optional(&mut *transaction)
    .await?;
    if inserted.is_none() {
        transaction.rollback().await?;
        return Ok(());
    }

    sqlx::query(
        "INSERT INTO class_definitions (id, label, color) VALUES
            ('car', 'Автомобиль', '#3b82f6'),
            ('pedestrian', 'Пешеход', '#ef4444'),
            ('cyclist', 'Велосипедист', '#f59e0b'),
            ('truck', 'Грузовик', '#8b5cf6'),
            ('van', 'Фургон', '#10b981'),
            ('misc', 'Прочее', '#6b7280')
         ON CONFLICT DO NOTHING",
    )
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(())
}
