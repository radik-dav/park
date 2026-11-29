use axum::{
    extract::FromRequestParts,
    http::{header::AUTHORIZATION, request::Parts},
};

use crate::domain::user::{Role, User};
use crate::{AppState, api::errors::ApiError, application::auth::sha256_hex};

/// Extractor авторизованного пользователя (issue #58, ADR-020):
/// `Authorization: Bearer <token>` → сессия → пользователь. Иначе 401.
pub struct AuthUser(pub User);

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or_else(|| ApiError::Unauthorized("Требуется авторизация".to_string()))?;

        let identity = state
            .auth
            .find_session(&sha256_hex(token))
            .await
            .map_err(ApiError::from)?
            .ok_or_else(|| {
                ApiError::Unauthorized("Сессия недействительна или истекла".to_string())
            })?;

        Ok(AuthUser(identity.user))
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
        let AuthUser(user) = AuthUser::from_request_parts(parts, state).await?;
        if user.role != Role::Owner {
            return Err(ApiError::Forbidden(
                "Действие доступно только owner".to_string(),
            ));
        }
        Ok(RequireOwner(user))
    }
}
