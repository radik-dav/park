# Architecture Decision Record (ADR)

## ADR-001: Technology Stack & Architecture

**Status:** Accepted  
**Date:** 2026-03-17  
**Author:** Radik's Assistant  

### Context
We are building a data annotation platform similar to CVAT/Label Studio for processing point clouds and other data types.

### Decision
**Backend:** Rust for high-performance data processing  
**Frontend:** Vue.js 3 with Composition API  
**Visualization:** Three.js / Three.bm (point cloud rendering)  
**Architecture:** Feature-Sliced Design (FSD)  
**Design Principles:** SOLID, KISS, DRY  

### Consequences
- ✅ High performance for point cloud processing  
- ✅ Modular, maintainable codebase  
- ✅ Fast frontend development with Vue  
- ⚠️ Need to implement WebAssembly for browser-based point cloud processing  

---

## ADR-002: Point Cloud Processing Strategy

**Status:** Proposed  
**Date:** 2026-03-17  

### Context
Platform must handle point clouds and other data types efficiently.

### Decision
Use Rust + WASM for backend processing, Three.js for browser visualization.

### Research Needed
- [ ] Find Rust point cloud libraries (PCL bindings, Open3D bindings)
- [ ] Compare Three.js vs Three.bm for point clouds
- [ ] Research existing WASM-based point cloud processors

---

## ADR-003: Annotation Platform Competitors Analysis

**Status:** Pending  
**Date:** 2026-03-17  

### Context
Need to understand market landscape and feature gaps.

### Decision
Research: CVAT, Label Studio, SuperAnnotate, Roboflow, Scale AI, Hugging Face Datasets

### Tasks
- [ ] Document feature comparison
- [ ] Identify gaps our platform can fill
- [ ] Define MVP feature set

---

## ADR-004: FSD Structure Definition

**Status:** Proposed  
**Date:** 2026-03-17  

### Context
Applying Feature-Sliced Design to monorepo structure.

### Decision
```
projects/
  shared/       # Shared types, utilities
  app/          # Main application
  web/          # Frontend
  api/          # Backend API (Rust)
```

### Tasks
- [ ] Create package.json with monorepo setup
- [ ] Define shared interfaces
- [ ] Setup repository structure

---

## Next Steps
1. Complete ADR-003 (competitors research)
2. Finalize repository structure
3. Create project templates
4. Setup development environment