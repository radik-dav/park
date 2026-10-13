pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;
pub mod storage;

use std::path::PathBuf;

use axum::Router;

#[derive(Clone, Debug)]
pub struct AppState {
    pub storage_root: PathBuf,
}

pub fn build_app(storage_root: PathBuf) -> Router {
    let state = AppState { storage_root };
    api::router(state)
}
