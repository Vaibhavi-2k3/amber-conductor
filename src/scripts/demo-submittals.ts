import fs from "node:fs";
import path from "node:path";
import { AmberConductor } from "../core/conductor.ts";
import { loadProjectData, PROJECT_ROOT } from "../data/project-loader.ts";

const dbPath = path.join(PROJECT_ROOT, "var", "demo-submittals.sqlite");
if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

const conductor = new AmberConductor(dbPath);
const timeline = loadProjectData().simulatedTimeline;

console.log("=== 1. Submitting Generalist Ops Job (1.1) ===");
let snap = await conductor.submitJob(
  "Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk",
  "JOB-SUBMITTAL-DEMO"
);
console.log("Status:", snap.job?.status);
console.log("Pending Outbox:", snap.outbox[0]?.target);

console.log("\n=== 2. Approving Chaser Emails ===");
snap = await conductor.approveActionAndResume(
  "JOB-SUBMITTAL-DEMO",
  snap.outbox[0].idempotency_key,
  "APPROVED",
  "pm@project-alpha.example.com"
);
console.log("Status after chaser emails:", snap.job?.status);

console.log("\n=== 3. Day 5: SafeFlow Replies With Rev 2 Cutsheet ===");
snap = await conductor.pushEventAndResume("JOB-SUBMITTAL-DEMO", timeline[2]);
console.log("Updated Final Report Summary:", JSON.parse(snap.job?.result_json || "{}").summary);

await conductor.close();
