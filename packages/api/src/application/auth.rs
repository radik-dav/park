use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
pub use async_trait::async_trait;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};

use crate::domain::user::{Role, User};

/// TTL сессии (issue #58): 30 дней от выдачи.
pub const SESSION_TTL_DAYS: i64 = 30;

/// Ошибки auth-подсистемы.
#[derive(Debug, thiserror::Error)]
pub enum AuthError {
    #[error("Пользователь с таким именем уже существует")]
    UserConflict,
    #[error("Ошибка хеширования пароля: {0}")]
    PasswordHash(String),
    #[error("Ошибка базы данных: {0}")]
    Database(#[from] sqlx::Error),
}

/// Хеш argon2id (PHC-строка с солью; соль генерируется внутри,
/// параметры по умолчанию OWASP).
pub fn hash_password(password: &str) -> Result<String, AuthError> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|hash| hash.to_string())
        .map_err(|error| AuthError::PasswordHash(error.to_string()))
}

/// Проверка пароля против PHC-хеша.
pub fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash)
        .ok()
        .map(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

/// Новый сессионный токен: 32 случайных байта, base64url.
pub fn issue_token() -> String {
    let mut bytes = [0u8; 32];
    use rand::Rng;
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// В БД и на сравнение идёт только хеш токена.
pub fn sha256_hex(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Сессия + пользователь (issue #149): `expires_at` возвращается вместе с
/// пользователем, чтобы потребители порта видели срок действия сессии.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionIdentity {
    pub user: User,
    pub expires_at: String,
}

/// Порт аккаунтов и сессий (issue #58; реализует SqliteAnnotationRepository).
// async_trait ставит #[must_use] на сгенерированные методы — см. repository.rs.
#[allow(clippy::double_must_use)]
#[async_trait]
pub trait AuthRepository: Send + Sync {
    /// Число пользователей (0 → bootstrap owner при старте).
    async fn count_users(&self) -> Result<i64, AuthError>;
    /// Создаёт локального пользователя; UserConflict — дубликат username.
    async fn create_user(
        &self,
        username: &str,
        password_hash: Option<&str>,
        role: Role,
    ) -> Result<User, AuthError>;
    /// Пользователь + хеш пароля для логина (None — нет такого username).
    async fn find_user_with_hash(
        &self,
        username: &str,
    ) -> Result<Option<(User, Option<String>)>, AuthError>;
    /// Новая сессия.
    async fn insert_session(
        &self,
        token_sha256: &str,
        user_id: i64,
        expires_at: &str,
    ) -> Result<(), AuthError>;
    /// Сессия и пользователь по хешу токена; None — нет сессии или истекла.
    async fn find_session(&self, token_sha256: &str) -> Result<Option<SessionIdentity>, AuthError>;
    /// Инвалидация сессии (logout).
    async fn delete_session(&self, token_sha256: &str) -> Result<(), AuthError>;
    /// Список пользователей (сортировка: username ASC).
    async fn list_users(&self) -> Result<Vec<User>, AuthError>;
}
