import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import path from "node:path";
import { z } from "zod";
import { AmberConductor } from "../core/conductor.ts";
import { PROJECT_ROOT } from "../data/project-loader.ts";

const dbPath = process.env.AMBER_DB_PATH || path.join(PROJECT_ROOT, "var", "amber.sqlite");
const conductor = new AmberConductor(dbPath);

const server = new McpServer({
  name: "amber-conductor-mcp",
  version: "1.0.0",
});

server.tool(
  "submit_job",
  "Submit a plain-English construction procurement or operations job to Amber Computer. Plans steps, runs specialists, persists state in SQLite, and pauses for human approval before irreversible actions.",
  {
    goal: z.string().describe("Plain-English job description"),
    job_id: z.string().optional().describe("Optional deterministic job ID"),
  },
  async ({ goal, job_id }) => {
    const snap = await conductor.submitJob(goal, job_id);
    return { content: [{ type: "text", text: JSON.stringify(snap, null, 2) }] };
  }
);

server.tool(
  "get_job_status",
  "Inspect a durable job's current state, step outputs, pending human approvals, citations, and model telemetry.",
  { job_id: z.string() },
  async ({ job_id }) => {
    const snap = conductor.getSnapshot(job_id);
    return { content: [{ type: "text", text: JSON.stringify(snap, null, 2) }] };
  }
);

server.tool(
  "approve_action",
  "Approve or reject a pending irreversible outbox action (e.g., PO issuance or vendor chaser email) and resume the job idempotently.",
  {
    job_id: z.string(),
    idempotency_key: z.string(),
    decision: z.enum(["APPROVED", "REJECTED"]),
    approved_by: z.string().default("pm@project-alpha.example.com"),
    note: z.string().optional(),
  },
  async ({ job_id, idempotency_key, decision, approved_by, note }) => {
    const snap = await conductor.approveActionAndResume(
      job_id,
      idempotency_key,
      decision,
      approved_by,
      note
    );
    return { content: [{ type: "text", text: JSON.stringify(snap, null, 2) }] };
  }
);

server.tool(
  "push_event",
  "Inject a multi-day external event (vendor reply, price revision, submittal upload, or simulated tool outage) and trigger Amber re-evaluation.",
  {
    job_id: z.string(),
    day: z.number().int().min(1),
    event_type: z.enum(["VENDOR_EMAIL_REPLY", "SUBMITTAL_VENDOR_REPLY", "TOOL_OUTAGE_SIMULATION"]),
    source: z.string(),
    summary: z.string(),
    payload: z.record(z.unknown()),
  },
  async ({ job_id, day, event_type, source, summary, payload }) => {
    const snap = await conductor.pushEventAndResume(job_id, {
      day,
      event_type,
      source,
      summary,
      payload,
    });
    return { content: [{ type: "text", text: JSON.stringify(snap, null, 2) }] };
  }
);

server.tool(
  "resume_job",
  "Resume an existing job from SQLite after process restart or transient failure without duplicating already-executed external actions.",
  { job_id: z.string() },
  async ({ job_id }) => {
    const snap = await conductor.resumeJob(job_id);
    return { content: [{ type: "text", text: JSON.stringify(snap, null, 2) }] };
  }
);

server.tool(
  "list_audit_trail",
  "Return the full timestamped audit trail of decisions, specialist calls, conflicts, and approvals for a job.",
  { job_id: z.string() },
  async ({ job_id }) => {
    const log = conductor.store.getAuditLog(job_id);
    return { content: [{ type: "text", text: JSON.stringify(log, null, 2) }] };
  }
);

await server.connect(new StdioServerTransport());
