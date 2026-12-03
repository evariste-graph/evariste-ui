<div align="center">

<img src="assets/logo.png" alt="Évariste Logo" width="96" height="96" />

# Évariste UI (`evariste-ui`)

### Local Single-Project Architecture Map, Contract Inspector, and Git Workbench for [Évariste](https://github.com/evariste-graph/evariste)

See how your frontend, backend, database, and AI coding agent connect—live in your browser.

[Real Numbers & Benchmarks](#real-numbers--benchmark-disclaimer) · [Why Évariste UI](#why-évariste-ui) · [How It Works with MCP](#how-it-works-with-évariste-mcp-tools) · [Workbench Surfaces](#workbench-surfaces) · [Quick Start](#quick-start) · [License](#license)

[![License: FSL-1.1-ALv2](https://img.shields.io/badge/License-FSL--1.1--ALv2-d4a72c?style=flat-square)](./LICENSE)
[![Stack: React 18 + TypeScript](https://img.shields.io/badge/Stack-React_18_%7C_TypeScript_%7C_Vite_%7C_Tailwind-0ea5e9?style=flat-square)](./package.json)
[![Engine & MCP: evariste](https://img.shields.io/badge/Engine_%26_MCP-evariste-2563eb?style=flat-square)](https://github.com/evariste-graph/evariste)

<br />

<img src="assets/demo.gif" alt="Évariste MCP Workflow & Workbench UI" width="100%" />

</div>

---

## Real Numbers & Benchmark Disclaimer

> **Disclaimer on real numbers:** Token savings and recall rates come from real runs on production repositories. Savings are largest on multi-file and cross-repo changes where an agent would otherwise `grep` and open 5–15 files; on a small 1-file edit where you already name the file, savings are smaller (`~50–75%`).
> - **Cross-Repo Task A/B (`claude-sonnet-4-5`, `1,807` nodes)**: **`700` vs `9,071` input tokens (`-92%`)** and **`5.4 s` vs `27.7 s` (`5.1×` faster)** localizing a 7-symbol change across backend + frontend.
> - **Parent-Tree Commit Replay (`<sha>~1 → <sha>`)**: **`90%` commit hit rate** on Python (`40` commits, `56%` symbol recall), **`60%` on C#** (`47` commits), and **`55%` on standalone TypeScript** (`44` commits). C#, Java, and Dart currently use v0 static Tree-Sitter parsers without DI container wiring or runtime tracing.
> - **24-Turn Session Ledger (`assets/savings.png`, `5,468` nodes)**: **`165k` of `168k` tokens saved (`-98%`)** vs reading every touched file in full.

Test Turn-0 `recall` against any real commit in your own repo:

```bash
evariste bench <commit-sha> --root /path/to/repo
evariste bench --last 10 --root /path/to/repo
```

---

## Why Évariste UI

**Évariste UI (`evariste-ui`)** is the visual companion to **[Évariste](https://github.com/evariste-graph/evariste)**—the code-graph engine and MCP server for AI coding agents.

While Évariste's MCP tools give your coding agent a **Turn-0 Change Map**, **Probabilistic Graph Diffusion**, **Complexity Classification**, and **Persistent Memory Annotations** inside your editor, `evariste-ui` lets you visually inspect that exact same intelligence in a local **Single-Project Workbench** (`http://localhost:8080/app`) with zero login or cloud setup.

<div align="center">
<img src="assets/workbench.png" alt="Évariste Local Single-Project Workbench — Architecture Map" width="100%" />
<br /><br />
<img src="assets/savings.png" alt="Évariste Overview — Token Savings & Knowledge Graph Stats" width="100%" />
</div>

---

## How It Works with Évariste MCP Tools

```mermaid
flowchart LR
    A["1. Understand<br/>recall"] --> B["2. Zoom In<br/>excerpt · inspect · trace"]
    B --> C["3. Edit Code<br/>in target line ranges"]
    C --> D["4. Verify & Remember<br/>rescan · contracts · react_hooks · annotate"]
```

| Method & MCP Tool | What Happens Under the Hood | What You See in `evariste-ui` |
|---|---|---|
| **Turn-0 Change Map (`recall`)** | Spreads **relevance probability (`p`)** across static call/HTTP edges and **PEP 669 runtime execution paths** (`evariste run`) to find connected routes, schemas, and UI callers—even when they share zero words with the prompt—and scores task difficulty (`small` / `medium` / `hard`). | Highlights active clusters on the **Architecture Map** and logs the tokens spared in the **Overview** tab. |
| **Compressed Reads & Contracts (`excerpt`, `contracts`, `inspect`)** | Keeps context under ~2,000 tokens using **AST Skeletons** (collapsing long function bodies while keeping signatures, types, and calls), **Session SHA-1 Deduplication** (never sending the same code twice), and prefix-grouped route tables. | Displays connected `UI -> Client -> API -> Service -> DB` chains and flags any mismatched request/response fields. |
| **React Hook & Post-Edit Checks (`rescan`, `react_hooks`)** | Incrementally re-scans modified files in milliseconds and validates `useEffect` / `useMemo` / `useCallback` dependencies. | Updates the graph live over WebSocket and reports `0` hook or contract breaks in the **Findings** tab. |
| **Persistent Team Memory (`annotate`)** | Saves a one-line verification note directly on a symbol in `.evariste/memory.json` and boosts it on future `recall` runs. | Shows `[verified]` badges and saved notes in the **Symbol Inspector** whenever you click a node. |

---

## Workbench Surfaces

- **Architecture Map**: Interactive layered diagram (`UI`, `Client`, `API`, `Services`, `Models`, `Data`) showing how components, endpoints, and tables connect across multiple local repositories.
- **Findings & React Hooks Inspector**: Lists unlinked HTTP calls, schema mismatches, dead symbols, and React Hook dependency issues.
- **Multi-Repo Git Workbench**: Switch or create branches, review uncommitted changes, and commit across all repositories in your workspace at once—with automatic contract checks on every branch switch.
- **Test Database & Environment Console**: Generates a local test database from your ORM models, runs safe SQL queries, and manages local environment variables.
- **Live Preview & ChatPane (`Cmd+K`)**: Boots your local frontend and backend dev servers side-by-side and provides an integrated coding assistant powered by your own LLM API keys (OpenRouter, Anthropic, OpenAI, Gemini).

---

## Quick Start

### Option 1: Run Pre-Bundled via `evariste up` (No Node.js Required)

`evariste-ui` comes pre-built inside the [`evariste`](https://github.com/evariste-graph/evariste) Python package:

```bash
pip install git+https://github.com/evariste-graph/evariste.git
cd /path/to/your/workspace
evariste up
# Opens http://localhost:8080/app directly in Single-Project View
```

### Option 2: Run `evariste-ui` from Source

```bash
git clone https://github.com/evariste-graph/evariste-ui.git
cd evariste-ui
npm install
npm run dev
```

---

## License

Licensed under the **[Functional Source License, Version 1.1, Apache 2.0 Future License (`FSL-1.1-ALv2`)](./LICENSE)** ([fsl.software](https://fsl.software)). Every release converts to Apache 2.0 two years after publication. See [`NOTICE`](./NOTICE) for attribution details.
