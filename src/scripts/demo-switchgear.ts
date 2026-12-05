import fs from "node:fs";
import path from "node:path";
import { AmberConductor } from "../core/conductor.ts";
import { loadProjectData, PROJECT_ROOT } from "../data/project-loader.ts";

const dbPath = path.join(PROJECT_ROOT, "var", "demo-switchgear.sqlite");
if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

let conductor = new AmberConductor(dbPath);
const timeline = loadProjectData().simulatedTimeline;

console.log("=== 1. Submitting Switchgear Procurement Job (1.2 + 1.3) ===");
let snap = await conductor.submitJob(
  "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
  "JOB-SWITCHGEAR-DEMO"
);
console.log("Status after initial orchestration:", snap.job?.status);
console.log("Outbox pending approval:", snap.outbox.map((o) => `${o.action_type} -> ${o.target} [${o.approval_status}]`));

console.log("\n=== 2. Day 2: Vendor Reply + Day 4: Simulated ERP 503 Outage ===");
snap = await conductor.pushEventAndResume("JOB-SWITCHGEAR-DEMO", timeline[0]);
snap = await conductor.pushEventAndResume("JOB-SWITCHGEAR-DEMO", timeline[1]);

console.log("\n=== 3. Simulating Process Crash & Restart Before Approval ===");
await conductor.close();
conductor = new AmberConductor(dbPath);
snap = await conductor.resumeJob("JOB-SWITCHGEAR-DEMO");
console.log("Status after restart:", snap.job?.status);

console.log("\n=== 4. Human Approves PO Issuance (Survives Transient 503 Retry) ===");
snap = await conductor.approveActionAndResume(
  "JOB-SWITCHGEAR-DEMO",
  snap.outbox[0].idempotency_key,
  "APPROVED",
  "chief-engineer@project-alpha.example.com",
  "Confirmed VoltGrid 100kA SCCR + $832k DDP + FAT included."
);
console.log("Final Job Status:", snap.job?.status);
console.log("Outbox Final Status:", snap.outbox[0].approval_status);

console.log("\n=== 5. Restarting Again to Prove Exact-Once Idempotency ===");
await conductor.close();
conductor = new AmberConductor(dbPath);
snap = await conductor.resumeJob("JOB-SWITCHGEAR-DEMO");
const execLogs = snap.audit_log.filter((a) => a.event_type === "IRREVERSIBLE_ACTION_EXECUTED");
console.log("Total PO executions recorded (must be 1):", execLogs.length);

await conductor.close();
