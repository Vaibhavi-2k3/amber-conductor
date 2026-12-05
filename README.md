# Amber Conductor
**Track 01 — Amber General Intelligence** | Kaya AI Grand Challenge (Edition 2, Professional Division)

Amber Conductor is a durable, MCP-native construction orchestration runtime built for multi-day procurement, submittal tracking, and schedule risk management.

## Capabilities (Track 01: 1.1, 1.2, 1.3)
- **General-Purpose Job Execution (`1.1`):** Accepts plain-English tasks (equipment procurement, late submittal chasing, or ad-hoc bid/schedule audits), builds a step DAG, runs workspace lookups and specialists, and compiles cited PM reports.
- **Specialist Orchestration & Conflict Detection (`1.2`):** Connects over `@modelcontextprotocol/sdk` to three specialist MCP servers (`spec-compliance-mcp`, `bid-leveler-mcp`, `schedule-risk-mcp`), cross-checks their outputs, and flags disagreements (such as the lowest base bid failing the 100 kA SCCR requirement).
- **Multi-Day Durability & Exact-Once Outbox (`1.3`):** Persists jobs, step outputs, incoming events, audit logs, users, and sessions in SQLite (WAL mode). Outbox actions use unique `idempotency_key` values so server restarts and transient `503` retries never issue duplicate POs or vendor emails.
- **Human Sign-Off & Role-Based Access Control:** Irreversible actions (`issue_po`, `send_submittal_chaser`, `draft_vendor_clarifications`) pause in `WAITING_HUMAN`. Only authenticated `pm` and `procurement` roles can approve or reject them; `engineer` roles are restricted (`403`).

## Setup & Commands
Requires **Node.js 24+** (uses built-in `node:sqlite`, native TypeScript stripping, and `@modelcontextprotocol/sdk`).

```bash
pnpm install
pnpm test
```

### Web Workspace
```bash
pnpm ui
# Open http://localhost:4100
```
Seeded local accounts (also available on the Sign In screen):
- **Project Manager (Approver):** `pm@project-alpha.example.com` / `AmberPM#2026`
- **Site Engineer (Run & Inspect Only):** `engineer@project-alpha.example.com` / `AmberEng#2026`

### CLI Demos
```bash
pnpm demo:switchgear
pnpm demo:submittals
```

### MCP Server (`stdio`)
```bash
pnpm mcp
```
Exposed tools on `amber-conductor-mcp`:
- `submit_job` — Plan and run a plain-English construction or procurement job
- `get_job_status` — Return job state, step outputs, citations, confidence, and pending approvals
- `approve_action` — Approve or reject a pending outbox action and resume execution
- `push_event` — Inject external events (vendor replies, submittal uploads, simulated `503` outages)
- `resume_job` — Re-hydrate and resume a job from SQLite after a restart
- `list_audit_trail` — Return the timestamped audit log for a job

Each specialist also runs standalone as an MCP server (`node src/specialists/spec-compliance.ts`, `bid-leveler.ts`, `schedule-risk.ts`).

## Models, Cost & Latency
Specialists run deterministic rule, exclusion-pricing, and P6 float logic with strict citation checks (no fabricated vendors, models, or sources). Live LLM planning is supported via `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OLLAMA_HOST`, falling back to `deterministic-rule-planner-v1` offline.

| Component | Model / Engine | Typical Latency | Est. Cost / Run |
| :--- | :--- | :--- | :--- |
| Planner (Cloud) | `gemini-2.5-flash` / `gpt-4o-mini` | ~450–900 ms | ~\$0.0004 – \$0.0012 |
| Planner (Offline / Local) | `deterministic-rule-planner-v1` / `ollama/qwen2.5:7b-instruct` | ~2 ms / ~1.2 s | \$0.00 |
| Specialists (3 MCP Servers) | Rule, exclusion-pricing & P6 float engines | ~5–15 ms total | \$0.00 |

## Dataset Provenance (`data/project_alpha/`)
All files under `data/project_alpha/` are self-prepared synthetic project artifacts for a 40MW Data Center Hall B build ("Project Alpha"), modeled on CSI Division 26 (`26 23 00` Low-Voltage Switchgear), submittal logs, and Primavera P6 schedule float tables. No confidential client data is used.

## Submission Docs
- [10-Slide Pitch Deck](docs/PITCH_DECK.md)
- [Demo Script](docs/DEMO_SCRIPT.md)
