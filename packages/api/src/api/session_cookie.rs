use axum::http::{
    HeaderMap, HeaderValue,
    header::{COOKIE, SET_COOKIE},
};

use crate::api::errors::ApiError;

pub const SESSION_COOKIE_NAME: &str = "park_session";

pub fn build_session_cookie(
    token: &str,
    max_age_seconds: i64,
    secure: bool,
) -> Result<HeaderValue, ApiError> {
    let mut value = format!(
        "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age_seconds}"
    );
    if secure {
        value.push_str("; Secure");
    }
    HeaderValue::from_str(&value).map_err(|_| ApiError::Internal)
}

pub fn clear_session_cookie(secure: bool) -> Result<HeaderValue, ApiError> {
    build_session_cookie("", 0, secure)
}

pub fn read_session_cookie(headers: &HeaderMap) -> Result<Option<String>, ApiError> {
    let mut found: Option<String> = None;
    for header in headers.get_all(COOKIE) {
        let text = header
            .to_str()
            .map_err(|_| ApiError::Unauthorized("Некорректная сессионная cookie".to_string()))?;
        for item in text.split(';') {
            let Some((name, value)) = item.trim().split_once('=') else {
                continue;
            };
            if name != SESSION_COOKIE_NAME {
                continue;
            }
            if found.is_some() || value.is_empty() {
                return Err(ApiError::Unauthorized(
                    "Некорректная сессионная cookie".to_string(),
                ));
            }
            found = Some(value.to_string());
        }
    }
    Ok(found)
}

pub fn set_cookie_header(response: &mut axum::response::Response, value: HeaderValue) {
    response.headers_mut().append(SET_COOKIE, value);
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use axum::http::{HeaderMap, HeaderValue, header::COOKIE};

    use super::{build_session_cookie, clear_session_cookie, read_session_cookie};

    #[test]
    fn builds_secure_cookie_and_clear_cookie() {
        let value = build_session_cookie("abc_123", 2_592_000, true).expect("cookie");
        let text = value.to_str().expect("cookie text");
        assert!(text.starts_with(
            "park_session=abc_123; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000"
        ));
        assert!(text.ends_with("; Secure"));
        let cleared = clear_session_cookie(false).expect("clear cookie");
        assert!(cleared.to_str().expect("clear text").contains("Max-Age=0"));
        assert!(!cleared.to_str().expect("clear text").contains("Secure"));
    }

    #[test]
    fn reads_exact_name_and_rejects_duplicates() {
        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            HeaderValue::from_static("other=x; park_session=abc_123"),
        );
        assert_eq!(
            read_session_cookie(&headers).expect("cookie").as_deref(),
            Some("abc_123")
        );
        headers.insert(
            COOKIE,
            HeaderValue::from_static("park_session=a; park_session=b"),
        );
        assert!(read_session_cookie(&headers).is_err());
    }
}
