use axum::{
    Router,
    body::Body,
    http::{HeaderValue, Request, header::CACHE_CONTROL},
    middleware::Next,
    response::Response,
    routing::{delete, get, post, put},
};

use crate::AppState;
use crate::api::security::cors_layer;

pub mod auth_extractor;
pub mod errors;
pub mod handlers;
pub mod security;
pub mod session_cookie;

/// Все ответы /api/auth/* — no-store (issue #149): и успехи, и ошибки,
/// и CORS preflight не должны кешироваться.
async fn auth_no_store(request: Request<Body>, next: Next) -> Response {
    let is_auth = request.uri().path().starts_with("/api/auth/");
    let mut response = next.run(request).await;
    if is_auth {
        response
            .headers_mut()
            .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

pub fn router(state: AppState) -> Router {
    let cors = cors_layer(&state.security);
    Router::new()
        // Единственный открытый endpoint; всё остальное — через AuthUser (ADR-020).
        .route("/api/auth/login", post(handlers::auth::login))
        .route("/api/auth/logout", post(handlers::auth::logout))
        .route("/api/auth/me", get(handlers::auth::me))
        .route(
            "/api/users",
            get(handlers::auth::list_users).post(handlers::auth::create_user),
        )
        .route(
            "/api/annotations",
            post(handlers::annotations::save_annotations),
        )
        .route(
            "/api/annotations/{scene_id}",
            get(handlers::annotations::get_annotations),
        )
        .route(
            "/api/annotations/{scene_id}/revisions",
            get(handlers::revisions::list_revisions),
        )
        .route(
            "/api/annotations/{scene_id}/revisions/{n}",
            get(handlers::revisions::get_revision),
        )
        .route(
            "/api/huggingface/search",
            get(handlers::huggingface::search),
        )
        .route(
            "/api/huggingface/datasets/{owner}/{name}/tree",
            get(handlers::huggingface::tree),
        )
        .route(
            "/api/huggingface/download",
            post(handlers::huggingface::download),
        )
        .route(
            "/api/huggingface/import",
            post(handlers::huggingface::import),
        )
        .route(
            "/api/scenes/{id}/cloud",
            get(handlers::scenes::get_scene_cloud),
        )
        .route(
            "/api/classes",
            get(handlers::classes::list_classes).post(handlers::classes::create_class),
        )
        .route(
            "/api/classes/{id}",
            put(handlers::classes::update_class).delete(handlers::classes::delete_class),
        )
        .route("/api/scenes", get(handlers::scenes::list_scenes))
        .route("/api/scenes/{id}", delete(handlers::scenes::delete_scene))
        .route(
            "/api/scenes/{id}/status",
            post(handlers::review::set_scene_status),
        )
        .route(
            "/api/scenes/{id}/review-events",
            get(handlers::review::list_review_events),
        )
        .layer(cors)
        .layer(axum::middleware::from_fn(auth_no_store))
        .with_state(state)
}
