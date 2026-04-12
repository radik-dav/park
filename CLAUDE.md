# Point Cloud Annotation Platform - Claude Code Guide

## Quick Start
pnpm install
pnpm -F web dev       # http://localhost:5173
pnpm -F api dev       # Rust backend port 8080
pnpm -F wasm build    # Compile Rust to WASM

## Sub-Package Guides
- Frontend: packages/web/CLAUDE.md
- Backend: packages/api/CLAUDE.md

## Architecture
React 19 + FSD frontend <-> axum REST/SSE API <-> CQRS/Event-Driven domain <-> Hexagonal adapters

## Critical Rules
1. FSD layer imports are one-directional
2. domain/ has zero framework dependencies
3. Point cloud parsing goes through WASM only
4. HF_TOKEN never reaches frontend
5. New features start with ADR in docs/

## Common Tasks

### Add annotation type
1. Add to AnnotationType in packages/shared/src/types/index.ts
2. Add command + event in packages/api/src/domain/
3. Implement handler in packages/api/src/application/command_handlers/
4. Add axum route in packages/api/src/api/handlers/
5. Add UI in packages/web/src/features/create-annotation/

### Add point cloud format
1. Add to PointCloudFormat in shared
2. Implement parser in packages/wasm/src/parsers/
3. Export via wasm_bindgen, regenerate TS bindings
4. Update upload handler

### Import from HuggingFace
Backend: packages/api/src/infrastructure/huggingface/
Frontend: packages/web/src/features/import-from-huggingface/
Progress via SSE from POST /api/huggingface/import

## Env Variables
DATABASE_URL=sqlite://./dev.db
STORAGE_PATH=./storage
HF_TOKEN=
PORT=8080
RUST_LOG=info
