# @evariste/ui-core

Single shared core UI component library for **Évariste** (Apache-2.0), consumed identically by:

- **`evariste-oss/evariste-ui`** (open-source single-project local workspace UI)
- **`evariste-frontend`** (hosted multi-tenant SaaS dashboard)

All shared visualizations (`ArchitectureMap`, `KnowledgeGraphView`, `ArchFlow`, `ArchMatrix`, `GraphView`, `LinkBoard`), `ChatPane`, `Workbench`, `GitPanel`, `FindingsPanel`, `DatabasePanel`, `EnvironmentPanel`, `TestDbPanel`, `RuntimesPanel`, `SavingsChart`, UI primitives, and the core typed API client live here. Host apps inject auth tokens, route paths, and optional SaaS slots via `<CoreUiProvider>`.
