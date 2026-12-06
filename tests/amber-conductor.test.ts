import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AmberConductor } from "../src/core/conductor.ts";
import { loadProjectData } from "../src/data/project-loader.ts";
import type { SpecialistEnvelope } from "../src/core/types.ts";
import { createAmberServer } from "../src/ui/server.ts";

function tempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "amber-test-"));
  return path.join(dir, `${name}.sqlite`);
}

test("Switchgear procurement catches specialist conflict, enforces HITL, survives restart & 503 retry, and guarantees exact-once PO", async () => {
  process.env.AMBER_PLANNER_MODE = "deterministic";
  const dbPath = tempDb("switchgear");
  const timeline = loadProjectData().simulatedTimeline;

  let conductor = new AmberConductor(dbPath);
  let snap = await conductor.submitJob(
    "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
    "JOB-TEST-SG"
  );

  // Must pause at human gate before issuing PO
  assert.equal(snap.job?.status, "WAITING_HUMAN");
  assert.equal(snap.outbox.length, 1);
  assert.equal(snap.outbox[0].approval_status, "PENDING_APPROVAL");
  assert.ok(snap.outbox[0].target.includes("VoltGrid Engineering"));

  // Verify specialist disagreement was caught (Apex lowest bid vs 65kA SCCR failure)
  const synthStep = snap.steps.find((s) => s.tool === "tool:synthesize_procurement_award");
  assert.ok(synthStep?.output_json);
  const synth = JSON.parse(synthStep.output_json) as SpecialistEnvelope;
  assert.equal(synth.status, "conflict");
  assert.ok((synth.data.conflicts_detected as string[]).some((c) => c.includes("Apex Power Systems")));

  // Day 2 vendor reply confirms $832k + FAT, Day 4 arms transient 503 outage
  snap = await conductor.pushEventAndResume("JOB-TEST-SG", timeline[0]);
  snap = await conductor.pushEventAndResume("JOB-TEST-SG", timeline[1]);
  assert.equal(snap.job?.status, "WAITING_HUMAN");

  // Simulate process crash & restart BEFORE approval
  await conductor.close();
  conductor = new AmberConductor(dbPath);
  snap = await conductor.resumeJob("JOB-TEST-SG");
  assert.equal(snap.job?.status, "WAITING_HUMAN");

  // Approve PO -> survives armed 503 failure via retry and completes
  snap = await conductor.approveActionAndResume(
    "JOB-TEST-SG",
    snap.outbox[0].idempotency_key,
    "APPROVED",
    "pm@project-alpha.example.com"
  );
  assert.equal(snap.job?.status, "COMPLETED");
  assert.equal(snap.outbox[0].approval_status, "EXECUTED");

  // Simulate another restart & resume -> PO must NEVER execute twice
  await conductor.close();
  conductor = new AmberConductor(dbPath);
  snap = await conductor.resumeJob("JOB-TEST-SG");
  assert.equal(snap.job?.status, "COMPLETED");

  const execEvents = snap.audit_log.filter((a) => a.event_type === "IRREVERSIBLE_ACTION_EXECUTED");
  assert.equal(execEvents.length, 1);

  const retryEvents = snap.audit_log.filter((a) => a.event_type === "STEP_TRANSIENT_ERROR");
  assert.equal(retryEvents.length, 1);

  await conductor.close();
});

test("Generalist ops job chases late submittals, requires approval, and updates state on vendor reply", async () => {
  process.env.AMBER_PLANNER_MODE = "deterministic";
  const dbPath = tempDb("submittals");
  const timeline = loadProjectData().simulatedTimeline;
  const conductor = new AmberConductor(dbPath);

  let snap = await conductor.submitJob(
    "Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk",
    "JOB-TEST-SUB"
  );

  assert.equal(snap.job?.status, "WAITING_HUMAN");
  assert.equal(snap.outbox.length, 1);
  const payload = JSON.parse(snap.outbox[0].payload_json) as { emails: Array<{ submittal_id: string }> };
  assert.equal(payload.emails.length, 3); // SUB-23-009, SUB-26-014, SUB-21-004

  snap = await conductor.approveActionAndResume(
    "JOB-TEST-SUB",
    snap.outbox[0].idempotency_key,
    "APPROVED",
    "pm@project-alpha.example.com"
  );
  assert.equal(snap.job?.status, "COMPLETED");

  // Day 5: SafeFlow replies with SUB-21-004 cutsheet
  snap = await conductor.pushEventAndResume("JOB-TEST-SUB", timeline[2]);
  assert.equal(snap.job?.status, "COMPLETED");

  const schedStep = snap.steps.find((s) => s.tool === "specialist:schedule_risk");
  assert.ok(schedStep?.output_json);
  const sched = JSON.parse(schedStep.output_json) as SpecialistEnvelope;
  assert.deepEqual(sched.data.critical_risk_submittals, ["SUB-23-009", "SUB-26-014"]);

  await conductor.close();
});

test("Amber Conductor exposes callable MCP server over stdio", async () => {
  const dbPath = tempDb("mcp-stdio");
  const transport = new StdioClientTransport({
    command: "node",
    args: ["src/mcp/conductor-server.ts"],
    env: {
      ...process.env,
      AMBER_DB_PATH: dbPath,
      AMBER_PLANNER_MODE: "deterministic",
    },
  });
  const client = new Client({ name: "test-amber-caller", version: "1.0.0" });
  await client.connect(transport);

  const listed = await client.listTools();
  const names = listed.tools.map((t) => t.name);
  assert.ok(names.includes("submit_job"));
  assert.ok(names.includes("approve_action"));
  assert.ok(names.includes("push_event"));
  assert.ok(names.includes("resume_job"));

  const callRes = await client.callTool({
    name: "submit_job",
    arguments: {
      goal: "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
      job_id: "JOB-MCP-STDIO",
    },
  });
  const text = (callRes.content as Array<{ type: string; text?: string }>).find((c) => c.type === "text")?.text;
  assert.ok(text);
  const parsed = JSON.parse(text);
  assert.equal(parsed.job.id, "JOB-MCP-STDIO");
  assert.equal(parsed.job.status, "WAITING_HUMAN");

  await client.close();
});

test("Unseen ad-hoc commercial risk audit executes via workspace inspection and HITL clarification gate", async () => {
  process.env.AMBER_PLANNER_MODE = "deterministic";
  const dbPath = tempDb("adhoc");
  const conductor = new AmberConductor(dbPath);

  let snap = await conductor.submitJob(
    "Audit vendor bids for copper surcharge or FOB freight risks and send clarification emails to affected vendors",
    "JOB-TEST-ADHOC"
  );

  assert.equal(snap.job?.job_type, "generalist_ad_hoc_ops");
  assert.equal(snap.job?.status, "WAITING_HUMAN");
  assert.equal(snap.outbox.length, 1);
  assert.equal(snap.outbox[0].action_type, "SEND_VENDOR_CLARIFICATIONS");

  snap = await conductor.approveActionAndResume(
    "JOB-TEST-ADHOC",
    snap.outbox[0].idempotency_key,
    "APPROVED",
    "pm@project-alpha.example.com"
  );
  assert.equal(snap.job?.status, "COMPLETED");
  assert.equal(snap.outbox[0].approval_status, "EXECUTED");

  await conductor.close();
});

test("Amber HTTP server enforces session auth, registration, RBAC on approvals, and logout", async () => {
  process.env.AMBER_PLANNER_MODE = "deterministic";
  const dbPath = tempDb("http-auth");
  const server = createAmberServer(dbPath);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Unauthenticated root shows login screen & API returns 401
    const loginHtmlRes = await fetch(`${baseUrl}/`);
    assert.equal(loginHtmlRes.status, 200);
    const loginHtml = await loginHtmlRes.text();
    assert.ok(loginHtml.includes("Sign In to Project Alpha"));
    const authScript = loginHtml.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(authScript);
    new Function(authScript[1]);

    const unauthApi = await fetch(`${baseUrl}/api/jobs`);
    assert.equal(unauthApi.status, 401);

    // 2. Register a Site Engineer account
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Priya Nair",
        email: "priya@project-alpha.example.com",
        role: "engineer",
        password: "StrongPassword123",
      }),
    });
    assert.equal(regRes.status, 201);
    const engCookie = regRes.headers.get("set-cookie")!.split(";")[0];

    // Authenticated root now serves full Amber workspace
    const appHtmlRes = await fetch(`${baseUrl}/`, { headers: { Cookie: engCookie } });
    const appHtml = await appHtmlRes.text();
    assert.ok(appHtml.includes("currencySelect"));
    const appScript = appHtml.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(appScript);
    new Function(appScript[1]);

    // Engineer can submit a job
    const jobRes = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: engCookie },
      body: JSON.stringify({
        goal: "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
      }),
    });
    assert.equal(jobRes.status, 200);
    const snap = await jobRes.json();
    assert.equal(snap.job.status, "WAITING_HUMAN");

    // 3. Engineer is blocked (403) from approving irreversible PO
    const forbiddenApprove = await fetch(`${baseUrl}/api/jobs/${snap.job.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: engCookie },
      body: JSON.stringify({
        idempotency_key: snap.outbox[0].idempotency_key,
        decision: "APPROVED",
      }),
    });
    assert.equal(forbiddenApprove.status, 403);

    // 4. Sign in as seeded PM and approve PO
    const pmLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pm@project-alpha.example.com",
        password: "AmberPM#2026",
      }),
    });
    assert.equal(pmLogin.status, 200);
    const pmCookie = pmLogin.headers.get("set-cookie")!.split(";")[0];

    const pmApprove = await fetch(`${baseUrl}/api/jobs/${snap.job.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: pmCookie },
      body: JSON.stringify({
        idempotency_key: snap.outbox[0].idempotency_key,
        decision: "APPROVED",
      }),
    });
    assert.equal(pmApprove.status, 200);
    const completedSnap = await pmApprove.json();
    assert.equal(completedSnap.job.status, "COMPLETED");
    assert.equal(completedSnap.outbox[0].approved_by, "pm@project-alpha.example.com");

    // 5. Logout invalidates PM session
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: pmCookie },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: pmCookie } });
    assert.equal(afterLogout.status, 401);

    // 6. Vendor role can submit a quote update via Vendor Portal, but cannot reset or approve POs
    const vendLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "tenders@voltgrid.example.com",
        password: "AmberVend#2026",
      }),
    });
    assert.equal(vendLogin.status, 200);
    const vendCookie = vendLogin.headers.get("set-cookie")!.split(";")[0];

    const job2Res = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: vendCookie },
      body: JSON.stringify({
        goal: "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
      }),
    });
    const job2 = await job2Res.json();

    const vendReset = await fetch(`${baseUrl}/api/reset`, {
      method: "POST",
      headers: { Cookie: vendCookie },
    });
    assert.equal(vendReset.status, 403);

    const vendReply = await fetch(`${baseUrl}/api/jobs/${job2.job.id}/vendor-reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: vendCookie },
      body: JSON.stringify({
        kind: "quote",
        vendor_id: "VEND-VOLTGRID",
        revised_total_usd: 832000,
        fat_included: true,
        note: "Confirmed $832k firm DDP + FAT",
      }),
    });
    assert.equal(vendReply.status, 200);
    const updatedJob2 = await vendReply.json();
    const synthStep = updatedJob2.steps.find((s: { tool: string }) => s.tool === "tool:synthesize_procurement_award");
    assert.equal(JSON.parse(synthStep.output_json).confidence, 0.95);

    // 7. PM can import a custom vendor bid, re-evaluate, and export CSV + PO memo
    const importRes = await fetch(`${baseUrl}/api/workspace/bids`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: pmCookie },
      body: JSON.stringify({
        vendor_name: "Schneider Partner Switchgear",
        vendor_email: "bids@schneiderpartner.example.com",
        base_price_usd: 790000,
        sccr_ka: 100,
        projected_delivery_date: "2027-03-01",
        quoted_lead_time_weeks: 13,
        incoterms: "DDP Jobsite (Navi Mumbai)",
        seismic_included: true,
        witnessed_fat_included: true,
        exclusions: [],
      }),
    });
    // pmCookie was logged out above; sign in again first
    assert.equal(importRes.status, 401);

    const pmLogin2 = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pm@project-alpha.example.com",
        password: "AmberPM#2026",
      }),
    });
    const pmCookie2 = pmLogin2.headers.get("set-cookie")!.split(";")[0];

    const importOk = await fetch(`${baseUrl}/api/workspace/bids`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: pmCookie2 },
      body: JSON.stringify({
        vendor_name: "Schneider Partner Switchgear",
        vendor_email: "bids@schneiderpartner.example.com",
        base_price_usd: 790000,
        sccr_ka: 100,
        projected_delivery_date: "2027-03-01",
        quoted_lead_time_weeks: 13,
        incoterms: "DDP Jobsite (Navi Mumbai)",
        seismic_included: true,
        witnessed_fat_included: true,
        exclusions: [],
      }),
    });
    assert.equal(importOk.status, 201);

    const job3Res = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: pmCookie2 },
      body: JSON.stringify({
        goal: "Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000",
      }),
    });
    const job3 = await job3Res.json();
    assert.ok(job3.outbox[0].target.includes("Schneider Partner Switchgear"));

    const csvRes = await fetch(`${baseUrl}/api/jobs/${job3.job.id}/export/bid-sheet.csv`, {
      headers: { Cookie: pmCookie2 },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("Schneider Partner Switchgear"));
    assert.ok(csvText.includes("RECOMMENDED"));

    const poRes = await fetch(`${baseUrl}/api/jobs/${job3.job.id}/export/po.txt`, {
      headers: { Cookie: pmCookie2 },
    });
    assert.equal(poRes.status, 200);
    const poText = await poRes.text();
    assert.ok(poText.includes("PROCUREMENT AWARD & PURCHASE ORDER MEMO"));
    assert.ok(poText.includes("$790,000 USD"));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
