# Amber Conductor

Durable, MCP-native orchestration runtime for multi-day construction procurement, submittal tracking, and schedule risk management.

Built for **The Grand Challenge (Kaya AI India Hackathon, Edition 2)** — **Track 01: Amber General Intelligence (`1.1`, `1.2`, `1.3`)**, Professional Division.

---

## Architecture

```mermaid
flowchart LR
  User["PM / Amber / MCP Client"] -->|MCP stdio / HTTP| Server["amber-conductor-mcp & Web UI"]
  Server --> Core["AmberConductor + Planner"]
  Core --> DB[("SQLite WAL\njobs, steps, outbox, events, audit, users")]
  Core -->|MCP InMemory / stdio| S1["spec-compliance-mcp"]
  Core -->|MCP InMemory / stdio| S2["bid-leveler-mcp"]
  Core -->|MCP InMemory / stdio| S3["schedule-risk-mcp"]
```

### Track 01 Coverage
* **`1.1` Generalist Execution:** Accepts plain-English construction tasks (equipment procurement, late submittal chasing, or ad-hoc commercial risk audits), builds a step DAG, inspects workspace files, and generates cited PM reports.
* **`1.2` Specialist Orchestration & Conflict Detection:** Calls `spec-compliance-mcp`, `bid-leveler-mcp`, and `schedule-risk-mcp` over `@modelcontextprotocol/sdk`, cross-checks their outputs, and flags disagreements instead of forwarding bad recommendations (e.g., disqualifying the lowest base bid when it fails the `100 kA` SCCR specification).
* **`1.3` Multi-Day Durability & Exact-Once Outbox:** Persists jobs, step state, simulated multi-day events, and outbox actions in SQLite WAL with `<job_id>:<step_id>` idempotency keys. Survives server restarts and transient `503` failures without sending duplicate POs or vendor emails.
* **Human Sign-Off & Role-Based Access Control:** Irreversible actions (`issue_po`, `send_submittal_chaser`, `draft_vendor_clarifications`) pause in `WAITING_HUMAN` until approved by an authenticated `pm` or `procurement` user (`engineer` accounts receive `403`).

---

## Prerequisites & Installation

Requires **Node.js 24+** (`node:sqlite`, native TypeScript execution, `node:test`) and **pnpm**.

```bash
git clone https://github.com/Vaibhavi-2k3/amber-conductor.git
cd amber-conductor
pnpm install
pnpm test
```

---

## Running Amber Conductor

### 1. Web Workspace (`http://localhost:4100`)
```bash
pnpm ui
```
Includes SQLite `scrypt` authentication, role-based approval gating, 3 one-click workflow presets, custom plain-English job submission, simulated multi-day event injection, process restart simulation, and a 10-country currency display selector (`USD`, `INR`, `EUR`, `GBP`, `AED`, `SGD`, `JPY`, `AUD`, `CAD`, `SAR`).

Seeded accounts (also quick-fillable on the Sign In page):
* **Project Manager (Full Approval):** `pm@project-alpha.example.com` / `AmberPM#2026`
* **Site Engineer (Run & Inspect Only):** `engineer@project-alpha.example.com` / `AmberEng#2026`

### 2. MCP Server (`stdio`)
```bash
pnpm mcp
```
MCP client configuration snippet:
```json
{
  "mcpServers": {
    "amber-conductor": {
      "command": "node",
      "args": ["src/mcp/conductor-server.ts"]
    }
  }
}
```
Exposed tools:
* `submit_job` — Plan and run a plain-English construction or procurement job
* `get_job_status` — Return structured job state, step outputs, citations, confidence, and pending approvals
* `approve_action` — Approve or reject a pending outbox action and resume execution
* `push_event` — Inject external events (vendor replies, submittal uploads, simulated `503` outages)
* `resume_job` — Re-hydrate and resume a job from SQLite after a restart
* `list_audit_trail` — Return the timestamped audit log for a job

Each specialist can also be launched standalone over `stdio`:
* `node src/specialists/spec-compliance.ts`
* `node src/specialists/bid-leveler.ts`
* `node src/specialists/schedule-risk.ts`

### 3. CLI Walkthroughs
```bash
pnpm demo:switchgear
pnpm demo:submittals
```

---

## Models, Cost & Latency

Specialists execute deterministic specification, exclusion-pricing, and P6 float checks with explicit file/clause citations and confidence scores (`needs_human_review: true` when records are missing). Live LLM planning is enabled automatically when `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OLLAMA_HOST` is set, falling back to `deterministic-rule-planner-v1` offline.

| Component | Model / Engine | Typical Latency | Est. Cost / Run |
| :--- | :--- | :--- | :--- |
| Planner (Cloud) | `gemini-2.5-flash` / `gpt-4o-mini` | ~450–900 ms | ~\$0.0004 – \$0.0012 |
| Planner (Offline / Local) | `deterministic-rule-planner-v1` / `ollama/qwen2.5:7b-instruct` | ~2 ms / ~1.2 s | \$0.00 |
| Specialists (3 MCP Servers) | Rule, exclusion-pricing & P6 float engines | ~5–15 ms total | \$0.00 |

---

## Dataset Provenance (`data/project_alpha/`)

All files in `data/project_alpha/` are self-prepared synthetic artifacts for a 40MW Data Center Hall B build ("Project Alpha"), modeled on CSI Division 26 (`26 23 00` Low-Voltage Switchgear), submittal logs, and Primavera P6 schedule float structures. No confidential client data is used.

## Project Structure

```text
├── data/project_alpha/      # Synthetic specs, vendor bids, submittals, P6 schedule, inbox, events
├── docs/
│   ├── DEMO_SCRIPT.md       # Shot-by-shot Round 1 demo walkthrough
│   └── PITCH_DECK.md        # 10-slide presentation outline
├── src/
│   ├── core/                # DurableStore (SQLite WAL), AmberConductor, Planner, MCP bridge, schemas
│   ├── mcp/                 # amber-conductor-mcp stdio server
│   ├── specialists/         # spec-compliance, bid-leveler, schedule-risk MCP servers
│   ├── scripts/             # CLI end-to-end demonstrations
│   └── ui/                  # Auth page & web workspace server
└── tests/
    └── amber-conductor.test.ts
```
