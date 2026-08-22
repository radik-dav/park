# Образ с тулчейном для dev-сценария: Node + pnpm (corepack) + Rust + wasm-pack.
# Используется сервисами wasm-builder и web в compose.yaml.
FROM node:24-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl build-essential pkg-config \
  && rm -rf /var/lib/apt/lists/*

# Без пайпа (curl | sh маскирует отказ) и с guard-проверкой результата.
RUN curl -sSf https://sh.rustup.rs -o /tmp/rustup-init.sh \
  && sh /tmp/rustup-init.sh -y --default-toolchain stable --profile minimal --target wasm32-unknown-unknown \
  && rm /tmp/rustup-init.sh \
  && test -x /root/.cargo/bin/cargo
ENV PATH="/root/.cargo/bin:${PATH}"

# Версия синхронизирована с локальной разработкой и CI (.github/workflows/ci.yml).
RUN cargo install wasm-pack --locked --version 0.13.1

RUN corepack enable
WORKDIR /workspace
