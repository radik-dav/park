# Прод-образ API: multi-stage сборка + тонкий runtime.
FROM rust:1-slim-bookworm AS builder

# reqwest (native-tls) тянет openssl-sys — нужны заголовки OpenSSL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends libssl-dev pkg-config \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY packages/api ./packages/api
COPY packages/wasm ./packages/wasm
# validation.rs инклудит JSON Schema через include_str! — нужна в build context (#117).
COPY docs/schemas ./docs/schemas

RUN cargo build --release -p pca-api

FROM debian:bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /build/target/release/pca-api /usr/local/bin/pca-api
COPY --from=builder /build/target/release/postgres-migrate /usr/local/bin/postgres-migrate
COPY --from=builder /build/target/release/postgres-seed-defaults /usr/local/bin/postgres-seed-defaults

ENV DATABASE_URL=sqlite:///data/storage/pca.db \
    PORT=8080

CMD ["pca-api"]
