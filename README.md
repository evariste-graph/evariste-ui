<div align="center">

<img src="assets/logo.png" alt="Évariste Logo" width="96" height="96" />

# Évariste UI (`evariste-ui`)

### Local architecture map, contract inspector, and git workbench for [Évariste](https://github.com/evariste-graph/evariste)

See how your frontend, backend, database, and coding agent connect, live in the browser.

[Real numbers](#real-numbers) · [Why this UI](#why-this-ui) · [How it follows the agent](#how-it-follows-the-agent) · [Surfaces](#surfaces) · [Start](#start) · [License](#license)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-d4a72c?style=flat-square)](./LICENSE)
[![Stack: React 18 + TypeScript](https://img.shields.io/badge/Stack-React_18_%7C_TypeScript_%7C_Vite_%7C_Tailwind-0ea5e9?style=flat-square)](./package.json)
[![Engine & MCP: evariste](https://img.shields.io/badge/Engine_%26_MCP-evariste-2563eb?style=flat-square)](https://github.com/evariste-graph/evariste)

<br />

<img src="assets/demo.gif" alt="Évariste MCP Workflow & Workbench UI" width="100%" />

</div>

---

## Real numbers

> **On the numbers.** Day to day, on large turns, the saving is about **30 to 40%** of tokens. The figures below compare the compressed map with opening every touched file. That gap is largest on multi-file and cross-repo changes. On a small edit where you already name the file, it is smaller (`~50–75%` against a full-file read). Runs are on real repositories.
> - **Cross-Repo Task A/B (`claude-sonnet-4-5`, `1,807` nodes)**: **`700` vs `9,071` input tokens (`-92%`)** and **`5.4 s` vs `27.7 s` (`5.1×` faster)** localizing a 7-symbol change across backend + frontend.
> - **Parent-Tree Commit Replay (`<sha>~1 → <sha>`)**: **`90%` commit hit rate** on Python (`40` commits, `56%` symbol recall), **`60%` on C#** (`47` commits), and **`55%` on standalone TypeScript** (`44` commits). C#, Java, and Dart currently use v0 static Tree-Sitter parsers without DI container wiring or runtime tracing.
> - **24-Turn Session Ledger (`assets/savings.png`, `5,468` nodes)**: **`165k` of `168k` tokens saved (`-98%`)** vs reading every touched file in full.

Test Turn-0 `recall` against any real commit in your own repo:

```bash
evariste bench <commit-sha> --root /path/to/repo
evariste bench --last 10 --root /path/to/repo
```

---

## Why this UI

**Évariste UI** is the visual companion to **[Évariste](https://github.com/evariste-graph/evariste)**, the code-graph engine and MCP server for coding agents.

The MCP tools give the agent a turn-0 change map, probability spread along calls and runtime traces, a size score, and notes it can leave on symbols. This UI shows that same graph in the browser at `http://localhost:8080/app`, with no account.

<div align="center">
<img src="assets/workbench.png" alt="Évariste Local Single-Project Workbench — Architecture Map" width="100%" />
<br /><br />
<img src="assets/savings.png" alt="Évariste Overview — Token Savings & Knowledge Graph Stats" width="100%" />
</div>

---

## How it follows the agent

```mermaid
flowchart LR
    A["1. Understand<br/>recall"] --> B["2. Zoom in<br/>excerpt · inspect · trace"]
    B --> C["3. Edit<br/>the mapped lines"]
    C --> D["4. Check and remember<br/>rescan · contracts · react_hooks · annotate"]
```

| Step | What the engine does | What you see |
|---|---|---|
| **Turn-0 Change Map (`recall`)** | Spreads **relevance probability (`p`)** across static call/HTTP edges and **PEP 669 runtime execution paths** (`evariste run`) to find connected routes, schemas, and UI callers—even when they share zero words with the prompt—and scores task difficulty (`small` / `medium` / `hard`). | Highlights active clusters on the **Architecture Map** and logs the tokens spared in the **Overview** tab. |
| **Compressed Reads & Contracts (`excerpt`, `contracts`, `inspect`)** | Keeps context under ~2,000 tokens using **AST Skeletons** (collapsing long function bodies while keeping signatures, types, and calls), **Session SHA-1 Deduplication** (never sending the same code twice), and prefix-grouped route tables. | Displays connected `UI -> Client -> API -> Service -> DB` chains and flags any mismatched request/response fields. |
| **React Hook & Post-Edit Checks (`rescan`, `react_hooks`)** | Incrementally re-scans modified files in milliseconds and validates `useEffect` / `useMemo` / `useCallback` dependencies. | Updates the graph live over WebSocket and reports `0` hook or contract breaks in the **Findings** tab. |
| **Persistent Team Memory (`annotate`)** | Saves a one-line verification note directly on a symbol in `.evariste/memory.json` and boosts it on future `recall` runs. | Shows `[verified]` badges and saved notes in the **Symbol Inspector** whenever you click a node. |

---

## Surfaces

- **Architecture map.** Layers (`UI`, client, API, services, models, data) and the links between repos.
- **Findings.** Unlinked HTTP calls, schema mismatches, dead symbols, React hook issues.
- **Git across repos.** Branches, diffs, and commits together, with a contract check when the branch changes.
- **Test database and env.** A local database from your ORM models, plus local environment variables.
- **Preview and chat (`Cmd+K`).** Frontend and backend side by side, and a chat that uses your own key (OpenRouter, Anthropic, OpenAI, Gemini).

---

## Start

### Option 1: already bundled in `evariste up`

`evariste-ui` comes pre-built inside the [`evariste`](https://github.com/evariste-graph/evariste) Python package:

```bash
pip install git+https://github.com/evariste-graph/evariste.git
cd /path/to/your/workspace
evariste up
# Opens http://localhost:8080/app directly in Single-Project View
```

### Option 2: from source

```bash
git clone https://github.com/evariste-graph/evariste-ui.git
cd evariste-ui
npm install
npm run dev
```

---

## License

Licensed under the **[Apache License, Version 2.0](./LICENSE)**. See [`NOTICE`](./NOTICE) for attribution details.
