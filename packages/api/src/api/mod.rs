use axum::{
    Router,
    http::{HeaderValue, Method, header::CONTENT_TYPE},
    routing::{delete, get, post, put},
};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::AppState;

pub mod auth_extractor;
pub mod errors;
pub mod handlers;

/// CORS-allowlist: env PCA_CORS_ORIGINS (через запятую), иначе dev-дефолт :5173.
/// Нужно для e2e (dev-сервер на произвольном порту) и self-hosted развёртываний.
fn cors_layer() -> CorsLayer {
    let configured = std::env::var("PCA_CORS_ORIGINS")
        .ok()
        .map(|value| {
            value
                .split(',')
                .filter_map(|origin| HeaderValue::from_str(origin.trim()).ok())
                .collect::<Vec<_>>()
        })
        .filter(|origins| !origins.is_empty());

    let allowed_origins = match configured {
        Some(origins) => AllowOrigin::list(origins),
        None => AllowOrigin::list([
            HeaderValue::from_static("http://localhost:5173"),
            HeaderValue::from_static("http://127.0.0.1:5173"),
        ]),
    };

    CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers([CONTENT_TYPE, axum::http::header::AUTHORIZATION])
}

pub fn router(state: AppState) -> Router {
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
        .layer(cors_layer())
        .with_state(state)
}
