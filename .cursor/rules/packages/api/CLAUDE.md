# Backend Package
Stack: Rust 2024, axum 0.8, tokio, sqlx, thiserror, tracing

## Run
cargo watch -x run
cargo test
cargo clippy -- -D warnings

## Layer Rules
domain/         no external crates except std uuid chrono thiserror
application/    uses domain/ and async-trait
infrastructure/ implements domain/ports/ traits
api/            axum handlers, DTOs, maps DomainError to HTTP

## Add a Command
1. domain/commands/ - define struct
2. domain/events/ - add DomainEvent variant
3. application/command_handlers/ - implement handler
4. infrastructure/db/ - update repository if needed
5. api/handlers/ - add axum route
6. main.rs - wire handler

## Env
DATABASE_URL=sqlite://./dev.db
STORAGE_PATH=./storage
HF_TOKEN=
PORT=8080
