#![allow(clippy::unwrap_used, clippy::expect_used)]

use pca_api::{OwnerBootstrap, api::security::SecurityConfig, build_app};

async fn boot(url: &str, path: &std::path::Path, password: Option<String>) -> bool {
    build_app(
        url,
        50,
        path,
        None,
        Some(OwnerBootstrap {
            username: "owner".into(),
            password,
        }),
        None,
        SecurityConfig::default(),
    )
    .await
    .is_ok()
}

#[tokio::test]
async fn fresh_database_requires_nonempty_explicit_password() {
    for password in [None, Some(String::new())] {
        let dir = tempfile::tempdir().unwrap();
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        assert!(!boot(&url, dir.path(), password).await);
    }
}

#[tokio::test]
async fn existing_owner_does_not_require_or_reset_password() {
    let dir = tempfile::tempdir().unwrap();
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    assert!(boot(&url, dir.path(), Some("isolated-test-fixture".into())).await);
    assert!(boot(&url, dir.path(), None).await);
}
