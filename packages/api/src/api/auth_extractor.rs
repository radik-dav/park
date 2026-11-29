use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, header::AUTHORIZATION, request::Parts},
};

use crate::domain::user::{Role, User};
use crate::{
    AppState,
    api::{errors::ApiError, security::ensure_allowed_origin, session_cookie::read_session_cookie},
    application::auth::sha256_hex,
};

/// Транспорт сессионного токена (issue #149): Bearer — переходный механизм,
/// cookie — основной. Невалидный Bearer никогда не fallback'ится в cookie.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuthTransport {
    Bearer,
    Cookie,
}

/// Токен сессии и способ, которым он пришёл.
pub struct SessionCredential {
    pub token: String,
    pub transport: AuthTransport,
}

/// Извлекает токен сессии: Bearer приоритетнее cookie. `Err` — некорректные
/// заголовки (невалидный Bearer или дублирующаяся cookie).
pub fn session_credential(headers: &HeaderMap) -> Result<Option<SessionCredential>, ApiError> {
    if let Some(value) = headers.get(AUTHORIZATION) {
        let token = value
            .to_str()
            .ok()
            .and_then(|value| value.strip_prefix("Bearer "))
            .filter(|token| !token.is_empty())
            .ok_or_else(|| ApiError::Unauthorized("Требуется авторизация".to_string()))?;
        return Ok(Some(SessionCredential {
            token: token.to_string(),
            transport: AuthTransport::Bearer,
        }));
    }
    let Some(token) = read_session_cookie(headers)? else {
        return Ok(None);
    };
    Ok(Some(SessionCredential {
        token,
        transport: AuthTransport::Cookie,
    }))
}

/// Extractor авторизованного пользователя (issue #58, ADR-020; cookie — #149):
/// Bearer или `park_session` → сессия → пользователь. Иначе 401. Для cookie
/// на mutation-методах после проверки сессии выполняется Origin-проверка (403).
pub struct AuthUser {
    pub user: User,
    pub token: String,
    pub transport: AuthTransport,
    pub expires_at: String,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let credential = session_credential(&parts.headers)?
            .ok_or_else(|| ApiError::Unauthorized("Требуется авторизация".to_string()))?;

        let identity = state
            .auth
            .find_session(&sha256_hex(&credential.token))
            .await
            .map_err(ApiError::from)?
            .ok_or_else(|| {
                ApiError::Unauthorized("Сессия недействительна или истекла".to_string())
            })?;

        if matches!(credential.transport, AuthTransport::Cookie)
            && !matches!(
                parts.method,
                axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
            )
        {
            ensure_allowed_origin(&parts.headers, true, &state.security)?;
        }

        Ok(AuthUser {
            user: identity.user,
            token: credential.token,
            transport: credential.transport,
            expires_at: identity.expires_at,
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
