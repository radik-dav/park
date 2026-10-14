use axum::{
    Router,
    http::{HeaderValue, Method, header::CONTENT_TYPE},
    routing::{delete, get, post},
};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::AppState;

pub mod errors;
pub mod handlers;

pub fn router(state: AppState) -> Router {
    let allowed_origins = AllowOrigin::list([
        HeaderValue::from_static("http://localhost:5173"),
        HeaderValue::from_static("http://127.0.0.1:5173"),
    ]);
    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([Method::GET, Method::POST, Method::DELETE])
        .allow_headers([CONTENT_TYPE]);

    Router::new()
        .route(
            "/api/annotations",
            post(handlers::annotations::save_annotations),
        )
        .route(
            "/api/annotations/{scene_id}",
            get(handlers::annotations::get_annotations),
        )
        .route("/api/scenes", get(handlers::scenes::list_scenes))
        .route("/api/scenes/{id}", delete(handlers::scenes::delete_scene))
        .layer(cors)
        .with_state(state)
}
