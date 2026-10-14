use std::{env, path::PathBuf, process::ExitCode};

use pca_api::infrastructure::{import::import_storage_dir, sqlite::SqliteAnnotationRepository};

const DEFAULT_DATABASE_URL: &str = "sqlite:./storage/pca.db";

fn parse_args() -> Result<(PathBuf, String), String> {
    let mut storage_path = PathBuf::from("./storage");
    let mut database_url = DEFAULT_DATABASE_URL.to_string();

    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--storage-path" => {
                let value = args.next().ok_or("--storage-path требует значение")?;
                storage_path = PathBuf::from(value);
            }
            "--database-url" => {
                let value = args.next().ok_or("--database-url требует значение")?;
                database_url = value;
            }
            other => return Err(format!("неизвестный аргумент: {other}")),
        }
    }

    Ok((storage_path, database_url))
}

/// Одноразовый импорт файлового хранилища аннотаций в SQLite (issue #42).
#[tokio::main]
async fn main() -> ExitCode {
    let (storage_path, database_url) = match parse_args() {
        Ok(parsed) => parsed,
        Err(error) => {
            eprintln!("Ошибка аргументов: {error}");
            eprintln!(
                "Использование: import-storage [--storage-path ./storage] [--database-url {DEFAULT_DATABASE_URL}]"
            );
            return ExitCode::from(2);
        }
    };

    let repo =
        match SqliteAnnotationRepository::connect(&database_url, pca_api::DEFAULT_REVISION_LIMIT)
            .await
        {
            Ok(repo) => repo,
            Err(error) => {
                eprintln!("Не удалось подключиться к базе данных: {error}");
                return ExitCode::FAILURE;
            }
        };

    match import_storage_dir(&repo, &storage_path).await {
        Ok(report) => {
            println!(
                "Импортировано: {}, пропущено: {}",
                report.imported,
                report.skipped.len()
            );
            for (path, reason) in &report.skipped {
                println!("  пропущен {}: {reason}", path.display());
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Не удалось импортировать хранилище: {error}");
            ExitCode::FAILURE
        }
    }
}
