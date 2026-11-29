use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, request::Parts},
};

use crate::domain::user::{Role, User};
use crate::{
    AppState,
    api::{errors::ApiError, security::ensure_allowed_origin, session_cookie::read_session_cookie},
    application::auth::sha256_hex,
};

/// Токен сессии из `park_session` (issue #149). `Err` — некорректная
/// (например, дублирующаяся) cookie.
pub fn session_token(headers: &HeaderMap) -> Result<Option<String>, ApiError> {
    read_session_cookie(headers)
}

/// Extractor авторизованного пользователя (ADR-020; cookie — #149):
/// `park_session` → сессия → пользователь. Иначе 401. Для mutation-методов
/// после проверки сессии выполняется Origin-проверка (403).
pub struct AuthUser {
    pub user: User,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = session_token(&parts.headers)?
            .ok_or_else(|| ApiError::Unauthorized("Требуется авторизация".to_string()))?;

        let identity = state
            .auth
            .find_session(&sha256_hex(&token))
            .await
            .map_err(ApiError::from)?
            .ok_or_else(|| {
                ApiError::Unauthorized("Сессия недействительна или истекла".to_string())
            })?;

        if !matches!(
            parts.method,
            axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
        ) {
            ensure_allowed_origin(&parts.headers, true, &state.security)?;
        }

        Ok(AuthUser {
            user: identity.user,
        })
    }
}

/// Owner-only endpoints (управление пользователями). 403 для annotator.
pub struct RequireOwner(pub User);

impl FromRequestParts<AppState> for RequireOwner {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth = AuthUser::from_request_parts(parts, state).await?;
        if auth.user.role != Role::Owner {
            return Err(ApiError::Forbidden(
                "Действие доступно только owner".to_string(),
            ));
        }
        Ok(RequireOwner(auth.user))
    }
}
