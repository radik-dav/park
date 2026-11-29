use axum::http::{
    HeaderMap, HeaderValue, Method,
    header::{AUTHORIZATION, CONTENT_TYPE, ORIGIN},
};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::api::errors::ApiError;

/// Строгая auth/CORS-конфигурация (issue #149): валидируется один раз в main,
/// дальше передаётся typed. Неверные значения env останавливают запуск API.
#[derive(Clone, Debug)]
pub struct SecurityConfig {
    pub cookie_secure: bool,
    pub allowed_origins: Vec<HeaderValue>,
}

#[derive(Debug, thiserror::Error)]
pub enum SecurityConfigError {
    #[error("PCA_AUTH_COOKIE_SECURE должен быть true или false: {0}")]
    InvalidCookieSecure(String),
    #[error("PCA_CORS_ORIGINS содержит пустой или невалидный origin: {0}")]
    InvalidCorsOrigins(String),
}

impl SecurityConfig {
    pub fn parse(
        cookie_secure: Option<&str>,
        origins: Option<&str>,
    ) -> Result<Self, SecurityConfigError> {
        let cookie_secure = match cookie_secure {
            None | Some("true") => true,
            Some("false") => false,
            Some(value) => return Err(SecurityConfigError::InvalidCookieSecure(value.to_string())),
        };
        let allowed_origins = match origins {
            None => default_origins(),
            Some(raw) => raw
                .split(',')
                .map(|item| {
                    let origin = item.trim();
                    if !is_valid_origin(origin) {
                        return Err(SecurityConfigError::InvalidCorsOrigins(origin.to_string()));
                    }
                    HeaderValue::from_str(origin)
                        .map_err(|_| SecurityConfigError::InvalidCorsOrigins(origin.to_string()))
                })
                .collect::<Result<Vec<_>, _>>()?,
        };
        Ok(Self {
            cookie_secure,
            allowed_origins,
        })
    }
}

/// Origin — строго `http(s)://host[:port]` без пути: `localhost:5173` без схемы
/// иначе молча превращал бы все cookie-mutations в 403 (спека #149 §5).
fn is_valid_origin(origin: &str) -> bool {
    if origin.is_empty() || origin == "*" {
        return false;
    }
    let Some(host) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    else {
        return false;
    };
    !host.is_empty() && !host.contains(['/', '?', '#', '@', ' ', '\t'])
}

fn default_origins() -> Vec<HeaderValue> {
    vec![
        HeaderValue::from_static("http://localhost:5173"),
        HeaderValue::from_static("http://127.0.0.1:5173"),
    ]
}

impl Default for SecurityConfig {
    fn default() -> Self {
        Self {
            cookie_secure: true,
            allowed_origins: default_origins(),
        }
    }
}

/// CORS с credentials: origins — строгий exact-match allowlist из конфигурации.
pub fn cors_layer(config: &SecurityConfig) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(config.allowed_origins.clone()))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([CONTENT_TYPE, AUTHORIZATION])
        .allow_credentials(true)
}

/// CSRF/Origin-проверка для cookie-сессий (issue #149): вызывается после
/// проверки сессии; `origin_required` — для mutation-методов Origin обязателен.
pub fn ensure_allowed_origin(
    headers: &HeaderMap,
    origin_required: bool,
    config: &SecurityConfig,
) -> Result<(), ApiError> {
    let origin = headers.get(ORIGIN);
    if origin.is_none() && !origin_required {
        return Ok(());
    }
    let allowed = origin.is_some_and(|candidate| {
        config
            .allowed_origins
            .iter()
            .any(|allowed| allowed == candidate)
    });
    if allowed {
        return Ok(());
    }
    let rejected = origin
        .and_then(|value| value.to_str().ok())
        .unwrap_or("<absent>");
    tracing::warn!(
        origin = rejected,
        "CSRF Origin отклонён; проверьте PCA_CORS_ORIGINS"
    );
    Err(ApiError::Forbidden(
        "Запрос отклонён проверкой происхождения".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::SecurityConfig;

    #[test]
    fn defaults_are_secure_and_dev_only() {
        let config = SecurityConfig::parse(None, None).expect("default config");
        assert!(config.cookie_secure);
        assert_eq!(config.allowed_origins.len(), 2);
    }

    #[test]
    fn parses_explicit_http_mode_and_origins() {
        let config = SecurityConfig::parse(
            Some("false"),
            Some("https://park.example, http://localhost:5183"),
        )
        .expect("valid config");
        assert!(!config.cookie_secure);
        assert_eq!(config.allowed_origins.len(), 2);
    }

    #[test]
    fn rejects_invalid_secure_empty_and_wildcard_origins() {
        assert!(SecurityConfig::parse(Some("yes"), None).is_err());
        assert!(SecurityConfig::parse(None, Some("")).is_err());
        assert!(SecurityConfig::parse(None, Some("https://a.example,,https://b.example")).is_err());
        assert!(SecurityConfig::parse(None, Some("*")).is_err());
        assert!(SecurityConfig::parse(None, Some("bad\norigin")).is_err());
    }

    #[test]
    fn rejects_origin_without_scheme_or_with_path() {
        assert!(SecurityConfig::parse(None, Some("localhost:5173")).is_err());
        assert!(SecurityConfig::parse(None, Some("ftp://example.com")).is_err());
        assert!(SecurityConfig::parse(None, Some("https://example.com/app")).is_err());
        assert!(SecurityConfig::parse(None, Some("http://")).is_err());
        assert!(SecurityConfig::parse(None, Some("https://example.com:8443")).is_ok());
    }
}
