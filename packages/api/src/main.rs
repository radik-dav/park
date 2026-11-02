use std::{env, net::SocketAddr, path::Path};

use pca_api::{OwnerBootstrap, build_app};

const DEFAULT_DATABASE_URL: &str = "sqlite:./storage/pca.db";

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt::init();

    let database_url =
        env::var("DATABASE_URL").unwrap_or_else(|_| DEFAULT_DATABASE_URL.to_string());

    // sqlx не создаёт каталоги — создаём родителя файла БД сами.
    if let Some(parent) = database_url
        .strip_prefix("sqlite:")
        .and_then(|path| Path::new(path).parent())
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        tokio::fs::create_dir_all(parent).await?;
    }

    let port = env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8080);

    let revision_limit = env::var("ANNOTATION_REVISION_LIMIT")
        .ok()
        .map(|value| {
            value.parse::<u32>().unwrap_or_else(|_| {
                eprintln!("ANNOTATION_REVISION_LIMIT должен быть неотрицательным целым (0 = безлимит): {value}");
                std::process::exit(1);
            })
        })
        .unwrap_or(pca_api::DEFAULT_REVISION_LIMIT);

    let storage_path = env::var("STORAGE_PATH").unwrap_or_else(|_| "./storage".to_string());
    let hf_token = env::var("HF_TOKEN").ok().filter(|value| !value.is_empty());

    // Лимит размера импортируемого с HuggingFace файла (дефолт 512 МБ).
    let max_cloud_file_size_bytes = env::var("PCA_MAX_CLOUD_FILE_SIZE_BYTES").ok().map(|value| {
        value.parse::<u64>().unwrap_or_else(|_| {
            eprintln!(
                "PCA_MAX_CLOUD_FILE_SIZE_BYTES должен быть положительным целым (байт): {value}"
            );
            std::process::exit(1);
        })
    });

    // Bootstrap owner (issue #58): при пустой таблице users. Пароль не задан —
    // будет сгенерирован и напечатан в лог один раз.
    let owner_bootstrap = OwnerBootstrap {
        username: env::var("PCA_OWNER_USERNAME").unwrap_or_else(|_| "owner".to_string()),
        password: env::var("PCA_OWNER_PASSWORD")
            .ok()
            .filter(|value| !value.is_empty()),
    };

    let app = build_app(
        &database_url,
        revision_limit,
        Path::new(&storage_path),
        hf_token,
        Some(owner_bootstrap),
        max_cloud_file_size_bytes,
    )
    .await?;
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
