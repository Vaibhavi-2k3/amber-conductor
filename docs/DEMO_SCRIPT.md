# Round 1 Demo Script (Target: 4:30 – 4:50)

## Pre-Recording Setup
1. Start the server:
   ```powershell
   cd C:\Users\HP\.gemini\antigravity\scratch\amber-conductor
   pnpm ui
   ```
2. Open `http://localhost:4100` in your browser.
3. Keep a second terminal ready for `pnpm test`.

---

## Walkthrough

### 0:00 – 0:40 | Problem & Sign-In
* **Show:** Sign-in screen at `http://localhost:4100`.
* **Action:** Click **Fill Engineer** → **Sign In** (briefly note role-based access), or go straight to **Fill PM** → **Sign In to Project Alpha** (`pm@project-alpha.example.com`).
* **Talk track:** *"Construction procurement breaks stateless agents—jobs span days, specialists disagree, and a crash can cause duplicate orders. Amber Conductor is a durable Track 01 orchestrator with SQLite WAL state, MCP specialists, and role-based approval."*

### 0:40 – 2:00 | Job 1: 480V Switchgear Award & Conflict Detection (`1.2`)
* **Action:** Click **480V Switchgear Award (`PKG-26-01`)** in the left rail.
* **Show:**
  1. Job pauses at **`Needs Approval`** (`WAITING_HUMAN`).
  2. Point out the **Specialist Disagreement Resolved** banner and **Vendor Evaluation Matrix**: Apex (`$765,000`) failed `100 kA` SCCR (`65 kA`), Meridian slips delivery by 44 days (`2027-04-28`), and VoltGrid (`$832,000` leveled, `2027-03-08`) is recommended.
  3. Switch the top-bar currency selector from **USD** to **INR** (`₹`) to show instant localized cost conversion.

### 2:00 – 3:15 | Multi-Day Events, `503` Retry & Crash Recovery (`1.3`)
* **Action:**
  1. Click **VoltGrid FAT Confirmation (`DAY +2`)** → show confidence rising to `95%`.
  2. Click **Arm ERP 503 Outage (`DAY +4`)**.
  3. Click **Simulate Restart** in the top bar → switch to **Audit Ledger** tab to show `PROCESS_RESTARTED` and that the job remains safely in `WAITING_HUMAN` with no duplicate PO.
  4. Click **Approve & Execute** → job retries past the `503` error, marks outbox **`Executed`**, and completes.
  5. Click **Simulate Restart** again → show `IDEMPOTENT_SKIP` in the Audit Ledger: the PO executes exact-once.

### 3:15 – 4:10 | Jobs 2 & 3: Generalist Execution (`1.1`)
* **Action:**
  1. Click **Late Submittal Chaser (`SUB-LOG`)** → show `SUB-23-009` (`0d` float) and `SUB-26-014` (`3d` float) flagged as Critical Risk → click **Approve & Execute** → click **SafeFlow Submittal Reply (`DAY +5`)** to watch the log update.
  2. Click **Commercial Risk Audit (`AD-HOC`)** → show cited workspace findings for copper surcharge and FOB terms.

### 4:10 – 4:45 | MCP Verification & Automated Tests
* **Action:** Run `pnpm test` in the terminal.
* **Show:** 5/5 tests passing, including live MCP `stdio` client calls and HTTP auth/RBAC checks.
