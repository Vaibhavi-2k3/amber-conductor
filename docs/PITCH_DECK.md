# Amber Conductor — Pitch Deck (10 Slides)
*Track 01: Amber General Intelligence | Division: Professional | Team Size: 2*

---

## Slide 1: Title
* **Project:** Amber Conductor
* **Track:** Track 01 — Amber General Intelligence (`1.1` + `1.2` + `1.3`)
* **Division:** Professional (2-Member Team)
* **Summary:** Durable, MCP-native orchestration for multi-day construction procurement and operations.

---

## Slide 2: Why Stateless Agents Fail on Construction Jobs
1. **Multi-day state loss:** Vendor replies arrive days later and servers restart; stateless chains lose progress or send **duplicate POs and emails**.
2. **Unchecked specialist hand-offs:** A bid tool picks the cheapest quote (`$765,000`) while missing that the spec checker disqualified that unit (`65 kA` vs `100 kA` SCCR).
3. **Uncontrolled side effects:** Agents send external vendor emails or orders without role-based human approval.

---

## Slide 3: Solution — Amber Conductor
* Accepts plain-English jobs over MCP (`submit_job`) or the web workspace.
* Plans typed execution steps across workspace tools and **3 specialist MCP servers**.
* Persists every job, step, event, session, and outbox action in **SQLite WAL**.
* Pauses in `WAITING_HUMAN` before any irreversible external action, enforced by role-based access control.

---

## Slide 4: System Architecture
* **External MCP Interface:** `amber-conductor-mcp` (`src/mcp/conductor-server.ts`) exposing `submit_job`, `get_job_status`, `approve_action`, `push_event`, `resume_job`, and `list_audit_trail`.
* **Runtime Core:** `AmberConductor` (`src/core/conductor.ts`) + `DurableStore` (`src/core/store.ts`, `node:sqlite` WAL).
* **Specialist MCP Servers (`@modelcontextprotocol/sdk`):**
  1. `spec-compliance-mcp` — CSI Div 26 spec-vs-submittal checks
  2. `bid-leveler-mcp` — Scope normalization and exclusion cost adders
  3. `schedule-risk-mcp` — P6 float impact and P10/P50/P90 delivery windows

---

## Slide 5: Specialist Conflict Detection (`1.2`)
* **Package:** Project Alpha `PKG-26-01` (480V Switchgear, `$850,000` cap, target `2027-03-15`).
* **Apex Power Systems:** `$765,000` base quote, but excluded seismic kit, FAT, and DDP freight—and failed `100 kA` SCCR (`65 kA`) → **Disqualified**.
* **Meridian Switchgear Ltd:** Compliant `100 kA` (`$845,000`), but 22-week lead time (`2027-04-28`) → **`+44d` Schedule Slip**.
* **VoltGrid Engineering:** Compliant `100 kA`, arrives `2027-03-08`, leveled cost `$832,000` (with `$14k` FAT adder) → **Recommended**, paused at PO gate.

---

## Slide 6: Multi-Day Durability & Idempotency (`1.3`)
* **Outbox Idempotency Keys (`<job_id>:<step_id>`):** An approved PO or email transitions `PENDING_APPROVAL -> APPROVED -> EXECUTED`. Restarts skip already-executed actions (`IDEMPOTENT_SKIP`).
* **Event Re-Planning:** Injecting a Day-2 VoltGrid FAT confirmation updates job context, re-runs affected steps, and raises award confidence (`0.84` → `0.95`).
* **Transient Failure Recovery:** A simulated Day-4 `503` ERP outage logs `STEP_TRANSIENT_ERROR` and succeeds on retry.

---

## Slide 7: Generalist Execution Across Job Types (`1.1`)
One runtime executes three distinct job types without hardcoded per-screen logic:
1. **Equipment Procurement (`1.2` + `1.3`):** 480V switchgear evaluation and PO issuance.
2. **Submittal Operations (`1.1`):** Scans `>7d` overdue submittals, maps P6 float (`SUB-23-009` at `0d`, `SUB-26-014` at `3d`), updates status on Day-5 SafeFlow upload.
3. **Ad-Hoc Commercial Risk Audit (`1.1`):** Searches workspace files for copper surcharge and FOB freight terms and gates vendor clarification emails.

---

## Slide 8: Grounding, Citations & RBAC
* Every step returns a Zod-validated `SpecialistEnvelope` (`confidence`, `needs_human_review`, `citations[]`, `telemetry`).
* Missing data returns `needs_human_review: true` (`confidence <= 0.25`) instead of guessing.
* **Session Auth & RBAC:** SQLite-backed `scrypt` login (`pm`, `procurement`, `engineer`); `engineer` accounts are blocked (`403`) from approving POs, and `approved_by` records the actual approver email.

---

## Slide 9: Models, Cost, Latency & Verification
* **Planner:** `gemini-2.5-flash` / `gpt-4o-mini` (`~$0.0004–$0.0012/run`, `~450–900ms`), `ollama/qwen2.5:7b-instruct` (`$0`), or offline `deterministic-rule-planner-v1` (`~2ms`).
* **Specialists:** Deterministic verification engines (`~5–15ms`, `$0.00/run`).
* **Test Suite (`pnpm test`):** **5/5 passing** — switchgear conflict + crash recovery + `503` retry, late submittal workflow, `StdioClientTransport` MCP check, ad-hoc audit, and HTTP auth/RBAC lifecycle.

---

## Slide 10: Round 2 Plan
* Connect `SpecialistMcpBridge` to live Kaya supplier catalogs, email webhooks, and P6/ERP endpoints.
* Integrate PDF layout/table extraction directly into `spec-compliance-mcp` and `bid-leveler-mcp`.
* Add multi-stage approval rules by PO dollar threshold across currencies.
