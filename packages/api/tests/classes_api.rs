// Интеграционные тесты CRUD справочника классов: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use axum::{
    body::{Body, to_bytes},
    http::{
        Request, StatusCode,
        header::{COOKIE, ORIGIN},
    },
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    common::test_app(dir).await
}

async fn request(
    app: &axum::Router,
    token: &str,
    mut request: Request<Body>,
) -> (StatusCode, Value) {
    request.headers_mut().insert(
        COOKIE,
        common::session_cookie(token)
            .parse()
            .expect("cookie header"),
    );
    request
        .headers_mut()
        .insert(ORIGIN, common::TEST_ORIGIN.parse().expect("origin header"));
    let response = app.clone().oneshot(request).await.expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).expect("json body")
    };
    (status, body)
}

async fn get_classes(app: &axum::Router, token: &str) -> Vec<Value> {
    let (status, body) = request(
        app,
        token,
        Request::get("/api/classes")
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    body.as_array().expect("array").clone()
}

async fn post_class(app: &axum::Router, token: &str, payload: Value) -> (StatusCode, Value) {
    request(
        app,
        token,
        Request::post("/api/classes")
            .header("content-type", "application/json")
            .body(Body::from(payload.to_string()))
            .expect("request"),
    )
    .await
}

#[tokio::test]
async fn get_classes_returns_seeded_defaults() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let classes = get_classes(&app, &token).await;
    let ids: Vec<&str> = classes
        .iter()
        .filter_map(|class| class["id"].as_str())
        .collect();

    for expected in ["car", "pedestrian", "cyclist", "truck", "van", "misc"] {
        assert!(ids.contains(&expected), "seed-класс {expected} должен быть");
    }
    assert!(
        classes.iter().all(|class| {
            class["label"].is_string()
                && class["color"].as_str().is_some_and(|c| c.starts_with('#'))
        }),
        "каждый класс: label и цвет #RRGGBB"
    );
}

#[tokio::test]
async fn post_class_creates_with_generated_id() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = post_class(
        &app,
        &token,
        json!({ "label": "Tram Way", "color": "#aa00ff" }),
    )
    .await;

    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(body["id"], "tram-way");
    assert_eq!(body["label"], "Tram Way");

    let classes = get_classes(&app, &token).await;
    assert!(classes.iter().any(|class| class["id"] == "tram-way"));
}

#[tokio::test]
async fn post_class_generates_uuid_id_for_cyrillic_label() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = post_class(
        &app,
        &token,
        json!({ "label": "Трамвай", "color": "#aa00ff" }),
    )
    .await;

    assert_eq!(status, StatusCode::CREATED);
    let id = body["id"].as_str().expect("id");
    assert!(id.starts_with("class-"), "id кириллического label: {id}");
}

#[tokio::test]
async fn post_class_conflict_on_duplicate_label() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (first, _) = post_class(
        &app,
        &token,
        json!({ "label": "Трамвай", "color": "#aa00ff" }),
    )
    .await;
    assert_eq!(first, StatusCode::CREATED);

    let (second, body) = post_class(
        &app,
        &token,
        json!({ "label": "Трамвай", "color": "#00ff00" }),
    )
    .await;
    assert_eq!(second, StatusCode::CONFLICT);
    assert!(body["error"].is_string());
}

#[tokio::test]
async fn post_class_validates_fields() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let cases = [
        json!({ "label": "  ", "color": "#aa00ff" }),
        json!({ "label": "X", "color": "red" }),
        json!({ "id": "Bad Id", "label": "X", "color": "#aa00ff" }),
    ];
    for payload in cases {
        let (status, body) = post_class(&app, &token, payload).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
        assert!(body["error"].is_string());
    }
}

#[tokio::test]
async fn put_class_updates_label_and_color() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (created, body) =
        post_class(&app, &token, json!({ "label": "Tram", "color": "#aa00ff" })).await;
    assert_eq!(created, StatusCode::CREATED);
    let id = body["id"].as_str().expect("id").to_string();

    let (status, body) = request(
        &app,
        &token,
        Request::put(format!("/api/classes/{id}"))
            .header("content-type", "application/json")
            .body(Body::from(
                json!({ "label": "Трамвай", "color": "#00ff00" }).to_string(),
            ))
            .expect("request"),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["label"], "Трамвай");
    assert_eq!(body["color"], "#00ff00");
    assert_eq!(body["id"], id, "slug неизменяем");
}

#[tokio::test]
async fn put_missing_class_returns_404() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, _) = request(
        &app,
        &token,
        Request::put("/api/classes/missing")
            .header("content-type", "application/json")
            .body(Body::from(
                json!({ "label": "X", "color": "#00ff00" }).to_string(),
            ))
            .expect("request"),
    )
    .await;

    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn delete_class_returns_204_and_404_for_missing() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (created, body) =
        post_class(&app, &token, json!({ "label": "Tram", "color": "#aa00ff" })).await;
    assert_eq!(created, StatusCode::CREATED);
    let id = body["id"].as_str().expect("id").to_string();

    let (deleted, _) = request(
        &app,
        &token,
        Request::delete(format!("/api/classes/{id}"))
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    assert_eq!(deleted, StatusCode::NO_CONTENT);

    let (again, _) = request(
        &app,
        &token,
        Request::delete(format!("/api/classes/{id}"))
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    assert_eq!(again, StatusCode::NOT_FOUND);
}
