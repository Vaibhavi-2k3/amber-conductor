import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type {
  AuditLogRow,
  JobEventRow,
  JobPlan,
  JobRow,
  JobStatus,
  JobStepRow,
  OutboxActionRow,
  StepStatus,
} from "./types.ts";

export interface CustomBidRecord {
  bid_id: string;
  package_id: string;
  vendor_id: string;
  vendor_name: string;
  vendor_email: string;
  base_price_usd: number;
  incoterms: string;
  quoted_lead_time_weeks: number;
  projected_delivery_date: string;
  sccr_ka: number;
  seismic_included: boolean;
  witnessed_fat_included: boolean;
  exclusions: Array<{ clause: string; text: string }>;
  notes: string;
  created_at: string;
}

export interface CustomSubmittalRecord {
  submittal_id: string;
  title: string;
  discipline: string;
  vendor_id: string;
  vendor_name: string;
  vendor_email: string;
  due_date: string;
  status: string;
  linked_activity_id: string;
  notes: string;
  created_at: string;
}

export interface UserRecord {
  id: number;
  email: string;
  name: string;
  role: "pm" | "procurement" | "engineer" | "vendor";
  created_at: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(":");
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class DurableStore {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        job_type TEXT NOT NULL,
        status TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        context_json TEXT NOT NULL,
        result_json TEXT,
        total_cost_usd REAL NOT NULL DEFAULT 0,
        total_latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS job_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        step_id TEXT NOT NULL,
        title TEXT NOT NULL,
        tool TEXT NOT NULL,
        args_json TEXT NOT NULL,
        output_json TEXT,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        idempotency_key TEXT NOT NULL UNIQUE,
        irreversible INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(job_id, step_id)
      );

      CREATE TABLE IF NOT EXISTS outbox_actions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        idempotency_key TEXT NOT NULL UNIQUE,
        job_id TEXT NOT NULL,
        step_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        target TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        approval_status TEXT NOT NULL,
        approved_by TEXT,
        approval_note TEXT,
        executed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS job_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        day INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        source TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        processed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        actor TEXT NOT NULL,
        event_type TEXT NOT NULL,
        message TEXT NOT NULL,
        details_json TEXT
      );

      CREATE TABLE IF NOT EXISTS submittal_overrides (
        job_id TEXT NOT NULL,
        submittal_id TEXT NOT NULL,
        status TEXT NOT NULL,
        notes TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (job_id, submittal_id)
      );

      CREATE TABLE IF NOT EXISTS transient_failures (
        key TEXT PRIMARY KEY,
        remaining_failures INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_bids (
        bid_id TEXT PRIMARY KEY,
        package_id TEXT NOT NULL,
        vendor_id TEXT NOT NULL,
        vendor_name TEXT NOT NULL,
        vendor_email TEXT NOT NULL,
        base_price_usd REAL NOT NULL,
        incoterms TEXT NOT NULL,
        quoted_lead_time_weeks INTEGER NOT NULL,
        projected_delivery_date TEXT NOT NULL,
        sccr_ka INTEGER NOT NULL,
        seismic_included INTEGER NOT NULL,
        witnessed_fat_included INTEGER NOT NULL,
        exclusions_json TEXT NOT NULL,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_submittals (
        submittal_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        discipline TEXT NOT NULL,
        vendor_id TEXT NOT NULL,
        vendor_name TEXT NOT NULL,
        vendor_email TEXT NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL,
        linked_activity_id TEXT NOT NULL,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    this.seedDefaultUsers();
  }

  private seedDefaultUsers(): void {
    const ts = this.now();
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`
    );
    insert.run(
      "pm@project-alpha.example.com",
      "Aarav Mehta",
      "pm",
      hashPassword("AmberPM#2026"),
      ts
    );
    insert.run(
      "engineer@project-alpha.example.com",
      "Rohan Kapoor",
      "engineer",
      hashPassword("AmberEng#2026"),
      ts
    );
    insert.run(
      "tenders@voltgrid.example.com",
      "VoltGrid Tenders",
      "vendor",
      hashPassword("AmberVend#2026"),
      ts
    );
  }

  public now(): string {
    return new Date().toISOString();
  }

  public createJob(
    id: string,
    goal: string,
    jobType: string,
    plan: JobPlan,
    context: Record<string, unknown> = {}
  ): JobRow {
    const ts = this.now();
    this.db
      .prepare(
        `INSERT INTO jobs (id, goal, job_type, status, plan_json, context_json, result_json, total_cost_usd, total_latency_ms, created_at, updated_at)
         VALUES (?, ?, ?, 'PENDING', ?, ?, NULL, 0, 0, ?, ?)`
      )
      .run(id, goal, jobType, JSON.stringify(plan), JSON.stringify(context), ts, ts);

    this.syncStepsFromPlan(id, plan);
    this.appendAudit(id, "amber-conductor", "JOB_CREATED", `Created job ${id}: ${goal}`, {
      job_type: jobType,
      step_count: plan.steps.length,
    });
    return this.getJob(id)!;
  }

  public syncStepsFromPlan(jobId: string, plan: JobPlan): void {
    const ts = this.now();
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO job_steps
       (job_id, step_id, title, tool, args_json, output_json, status, attempts, idempotency_key, irreversible, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'PENDING', 0, ?, ?, ?)`
    );

    for (const step of plan.steps) {
      const idempKey = `${jobId}:${step.step_id}`;
      insert.run(
        jobId,
        step.step_id,
        step.title,
        step.tool,
        JSON.stringify(step.args),
        idempKey,
        step.irreversible ? 1 : 0,
        ts
      );
    }
  }

  public updateJobPlan(jobId: string, plan: JobPlan): void {
    const ts = this.now();
    this.db
      .prepare(`UPDATE jobs SET plan_json = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(plan), ts, jobId);
    this.syncStepsFromPlan(jobId, plan);
  }

  public setJobStatus(
    jobId: string,
    status: JobStatus,
    result?: Record<string, unknown> | null
  ): void {
    const ts = this.now();
    if (result !== undefined) {
      this.db
        .prepare(`UPDATE jobs SET status = ?, result_json = ?, updated_at = ? WHERE id = ?`)
        .run(status, result ? JSON.stringify(result) : null, ts, jobId);
    } else {
      this.db
        .prepare(`UPDATE jobs SET status = ?, updated_at = ? WHERE id = ?`)
        .run(status, ts, jobId);
    }
  }

  public addJobTelemetry(jobId: string, costUsd: number, latencyMs: number): void {
    this.db
      .prepare(
        `UPDATE jobs
         SET total_cost_usd = total_cost_usd + ?,
             total_latency_ms = total_latency_ms + ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(costUsd, latencyMs, this.now(), jobId);
  }

  public updateJobContext(jobId: string, patch: Record<string, unknown>): void {
    const job = this.getJob(jobId);
    if (!job) return;
    const current = JSON.parse(job.context_json) as Record<string, unknown>;
    const merged = { ...current, ...patch };
    this.db
      .prepare(`UPDATE jobs SET context_json = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(merged), this.now(), jobId);
  }

  public getJob(jobId: string): JobRow | null {
    const row = this.db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(jobId);
    return (row as unknown as JobRow) ?? null;
  }

  public listJobs(): JobRow[] {
    return this.db
      .prepare(`SELECT * FROM jobs ORDER BY created_at DESC`)
      .all() as unknown as JobRow[];
  }

  public getSteps(jobId: string): JobStepRow[] {
    return this.db
      .prepare(`SELECT * FROM job_steps WHERE job_id = ? ORDER BY id ASC`)
      .all(jobId) as unknown as JobStepRow[];
  }

  public updateStep(
    jobId: string,
    stepId: string,
    status: StepStatus,
    output?: unknown,
    incrementAttempt = false
  ): void {
    const ts = this.now();
    const attemptDelta = incrementAttempt ? 1 : 0;
    if (output !== undefined) {
      this.db
        .prepare(
          `UPDATE job_steps
           SET status = ?, output_json = ?, attempts = attempts + ?, updated_at = ?
           WHERE job_id = ? AND step_id = ?`
        )
        .run(status, JSON.stringify(output), attemptDelta, ts, jobId, stepId);
    } else {
      this.db
        .prepare(
          `UPDATE job_steps
           SET status = ?, attempts = attempts + ?, updated_at = ?
           WHERE job_id = ? AND step_id = ?`
        )
        .run(status, attemptDelta, ts, jobId, stepId);
    }
  }

  public upsertOutboxAction(input: {
    idempotency_key: string;
    job_id: string;
    step_id: string;
    action_type: string;
    target: string;
    payload: Record<string, unknown>;
    reason: string;
  }): OutboxActionRow {
    const existing = this.getOutboxByKey(input.idempotency_key);
    if (existing) return existing;

    this.db
      .prepare(
        `INSERT INTO outbox_actions
         (idempotency_key, job_id, step_id, action_type, target, payload_json, reason, approval_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)`
      )
      .run(
        input.idempotency_key,
        input.job_id,
        input.step_id,
        input.action_type,
        input.target,
        JSON.stringify(input.payload),
        input.reason,
        this.now()
      );

    this.appendAudit(
      input.job_id,
      "amber-gatekeeper",
      "HUMAN_APPROVAL_REQUESTED",
      `Irreversible action '${input.action_type}' targeting ${input.target} queued for human sign-off.`,
      { idempotency_key: input.idempotency_key, reason: input.reason }
    );

    return this.getOutboxByKey(input.idempotency_key)!;
  }

  public getOutboxByKey(idempotencyKey: string): OutboxActionRow | null {
    const row = this.db
      .prepare(`SELECT * FROM outbox_actions WHERE idempotency_key = ?`)
      .get(idempotencyKey);
    return (row as unknown as OutboxActionRow) ?? null;
  }

  public listOutboxForJob(jobId: string): OutboxActionRow[] {
    return this.db
      .prepare(`SELECT * FROM outbox_actions WHERE job_id = ? ORDER BY id ASC`)
      .all(jobId) as unknown as OutboxActionRow[];
  }

  public decideOutboxAction(
    idempotencyKey: string,
    decision: "APPROVED" | "REJECTED",
    approvedBy: string,
    note?: string
  ): OutboxActionRow | null {
    const existing = this.getOutboxByKey(idempotencyKey);
    if (!existing) return null;
    if (existing.approval_status === "EXECUTED") return existing;

    this.db
      .prepare(
        `UPDATE outbox_actions
         SET approval_status = ?, approved_by = ?, approval_note = ?
         WHERE idempotency_key = ?`
      )
      .run(decision, approvedBy, note ?? null, idempotencyKey);

    this.appendAudit(
      existing.job_id,
      approvedBy,
      decision === "APPROVED" ? "HUMAN_APPROVED" : "HUMAN_REJECTED",
      `Action ${idempotencyKey} (${existing.action_type} -> ${existing.target}) marked ${decision}.`,
      { note: note ?? null }
    );
    return this.getOutboxByKey(idempotencyKey);
  }

  public markOutboxExecuted(idempotencyKey: string): boolean {
    const existing = this.getOutboxByKey(idempotencyKey);
    if (!existing || existing.approval_status === "EXECUTED") {
      return false;
    }
    this.db
      .prepare(
        `UPDATE outbox_actions SET approval_status = 'EXECUTED', executed_at = ? WHERE idempotency_key = ?`
      )
      .run(this.now(), idempotencyKey);
    return true;
  }

  public pushEvent(
    jobId: string,
    day: number,
    eventType: string,
    source: string,
    summary: string,
    payload: Record<string, unknown>
  ): JobEventRow {
    const ts = this.now();
    const res = this.db
      .prepare(
        `INSERT INTO job_events (job_id, day, event_type, source, summary, payload_json, processed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(jobId, day, eventType, source, summary, JSON.stringify(payload), ts);

    this.appendAudit(jobId, source, `EVENT_DAY_${day}_${eventType}`, summary, payload);
    return this.db
      .prepare(`SELECT * FROM job_events WHERE id = ?`)
      .get(Number(res.lastInsertRowid)) as unknown as JobEventRow;
  }

  public getUnprocessedEvents(jobId: string): JobEventRow[] {
    return this.db
      .prepare(`SELECT * FROM job_events WHERE job_id = ? AND processed = 0 ORDER BY id ASC`)
      .all(jobId) as unknown as JobEventRow[];
  }

  public getEvents(jobId: string): JobEventRow[] {
    return this.db
      .prepare(`SELECT * FROM job_events WHERE job_id = ? ORDER BY id ASC`)
      .all(jobId) as unknown as JobEventRow[];
  }

  public markEventProcessed(eventId: number): void {
    this.db.prepare(`UPDATE job_events SET processed = 1 WHERE id = ?`).run(eventId);
  }

  public setSubmittalOverride(
    jobId: string,
    submittalId: string,
    status: string,
    notes: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO submittal_overrides (job_id, submittal_id, status, notes, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(job_id, submittal_id) DO UPDATE SET status = excluded.status, notes = excluded.notes, updated_at = excluded.updated_at`
      )
      .run(jobId, submittalId, status, notes, this.now());
  }

  public getSubmittalOverrides(jobId: string): Record<string, { status: string; notes: string }> {
    const rows = this.db
      .prepare(`SELECT submittal_id, status, notes FROM submittal_overrides WHERE job_id = ?`)
      .all(jobId) as Array<{ submittal_id: string; status: string; notes: string }>;
    const map: Record<string, { status: string; notes: string }> = {};
    for (const r of rows) map[r.submittal_id] = { status: r.status, notes: r.notes };
    return map;
  }

  public armTransientFailure(key: string, failures: number): void {
    this.db
      .prepare(
        `INSERT INTO transient_failures (key, remaining_failures) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET remaining_failures = excluded.remaining_failures`
      )
      .run(key, failures);
  }

  public consumeTransientFailure(key: string): boolean {
    const row = this.db
      .prepare(`SELECT remaining_failures FROM transient_failures WHERE key = ?`)
      .get(key) as { remaining_failures: number } | undefined;
    if (!row || row.remaining_failures <= 0) return false;
    this.db
      .prepare(`UPDATE transient_failures SET remaining_failures = remaining_failures - 1 WHERE key = ?`)
      .run(key);
    return true;
  }

  public appendAudit(
    jobId: string,
    actor: string,
    eventType: string,
    message: string,
    details?: Record<string, unknown>
  ): void {
    this.db
      .prepare(
        `INSERT INTO audit_log (job_id, timestamp, actor, event_type, message, details_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        jobId,
        this.now(),
        actor,
        eventType,
        message,
        details ? JSON.stringify(details) : null
      );
  }

  public getAuditLog(jobId: string): AuditLogRow[] {
    return this.db
      .prepare(`SELECT * FROM audit_log WHERE job_id = ? ORDER BY id ASC`)
      .all(jobId) as unknown as AuditLogRow[];
  }

  public registerUser(input: {
    email: string;
    name: string;
    password: string;
    role: "pm" | "procurement" | "engineer" | "vendor";
  }): UserRecord {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new Error("Please enter a valid email address.");
    }
    if (input.name.trim().length < 2) {
      throw new Error("Full name must be at least 2 characters.");
    }
    if (input.password.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }
    const existing = this.db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail);
    if (existing) {
      throw new Error("An account with this email already exists.");
    }

    const ts = this.now();
    const res = this.db
      .prepare(
        `INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`
      )
      .run(normalizedEmail, input.name.trim(), input.role, hashPassword(input.password), ts);

    return this.db
      .prepare(`SELECT id, email, name, role, created_at FROM users WHERE id = ?`)
      .get(Number(res.lastInsertRowid)) as unknown as UserRecord;
  }

  public authenticateUser(email: string, password: string): UserRecord | null {
    const normalizedEmail = email.trim().toLowerCase();
    const row = this.db
      .prepare(`SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = ?`)
      .get(normalizedEmail) as (UserRecord & { password_hash: string }) | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      return null;
    }
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      created_at: row.created_at,
    };
  }

  public createSession(userId: number, ttlDays = 7): string {
    const token = crypto.randomBytes(32).toString("hex");
    const ts = this.now();
    const expiresAt = new Date(Date.now() + ttlDays * 86_400_000).toISOString();
    this.db
      .prepare(`INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`)
      .run(token, userId, expiresAt, ts);
    return token;
  }

  public getSessionUser(token: string): UserRecord | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        `SELECT u.id, u.email, u.name, u.role, u.created_at, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(token) as (UserRecord & { expires_at: string }) | undefined;
    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      this.deleteSession(token);
      return null;
    }
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      created_at: row.created_at,
    };
  }

  public deleteSession(token: string): void {
    this.db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
  }

  public resetWorkflowState(): void {
    this.db.exec(`
      DELETE FROM jobs;
      DELETE FROM job_steps;
      DELETE FROM outbox_actions;
      DELETE FROM job_events;
      DELETE FROM audit_log;
      DELETE FROM submittal_overrides;
      DELETE FROM transient_failures;
      DELETE FROM custom_bids;
      DELETE FROM custom_submittals;
    `);
  }

  public addCustomBid(input: {
    package_id?: string;
    vendor_name: string;
    vendor_email: string;
    base_price_usd: number;
    incoterms: string;
    quoted_lead_time_weeks: number;
    projected_delivery_date: string;
    sccr_ka: number;
    seismic_included: boolean;
    witnessed_fat_included: boolean;
    exclusions?: Array<{ clause: string; text: string }>;
    notes?: string;
  }): CustomBidRecord {
    const slug = input.vendor_name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 14) || "VENDOR";
    const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
    const bid_id = `BID-${slug}-${suffix}`;
    const vendor_id = `VEND-${slug}-${suffix}`;
    const package_id = input.package_id || "PKG-26-01";
    const exclusions = input.exclusions ?? [];
    const notes = input.notes ?? "Imported vendor quote";
    const ts = this.now();

    this.db
      .prepare(
        `INSERT INTO custom_bids
         (bid_id, package_id, vendor_id, vendor_name, vendor_email, base_price_usd, incoterms, quoted_lead_time_weeks, projected_delivery_date, sccr_ka, seismic_included, witnessed_fat_included, exclusions_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bid_id,
        package_id,
        vendor_id,
        input.vendor_name.trim(),
        input.vendor_email.trim(),
        input.base_price_usd,
        input.incoterms.trim(),
        input.quoted_lead_time_weeks,
        input.projected_delivery_date.trim(),
        input.sccr_ka,
        input.seismic_included ? 1 : 0,
        input.witnessed_fat_included ? 1 : 0,
        JSON.stringify(exclusions),
        notes,
        ts
      );

    return {
      bid_id,
      package_id,
      vendor_id,
      vendor_name: input.vendor_name.trim(),
      vendor_email: input.vendor_email.trim(),
      base_price_usd: input.base_price_usd,
      incoterms: input.incoterms.trim(),
      quoted_lead_time_weeks: input.quoted_lead_time_weeks,
      projected_delivery_date: input.projected_delivery_date.trim(),
      sccr_ka: input.sccr_ka,
      seismic_included: input.seismic_included,
      witnessed_fat_included: input.witnessed_fat_included,
      exclusions,
      notes,
      created_at: ts,
    };
  }

  public listCustomBids(): CustomBidRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM custom_bids ORDER BY created_at ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      bid_id: String(r.bid_id),
      package_id: String(r.package_id),
      vendor_id: String(r.vendor_id),
      vendor_name: String(r.vendor_name),
      vendor_email: String(r.vendor_email),
      base_price_usd: Number(r.base_price_usd),
      incoterms: String(r.incoterms),
      quoted_lead_time_weeks: Number(r.quoted_lead_time_weeks),
      projected_delivery_date: String(r.projected_delivery_date),
      sccr_ka: Number(r.sccr_ka),
      seismic_included: Number(r.seismic_included) === 1,
      witnessed_fat_included: Number(r.witnessed_fat_included) === 1,
      exclusions: JSON.parse(String(r.exclusions_json)) as Array<{ clause: string; text: string }>,
      notes: String(r.notes),
      created_at: String(r.created_at),
    }));
  }

  public addCustomSubmittal(input: {
    submittal_id?: string;
    title: string;
    discipline?: string;
    vendor_name: string;
    vendor_email: string;
    due_date: string;
    linked_activity_id?: string;
    notes?: string;
  }): CustomSubmittalRecord {
    const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
    const submittal_id = input.submittal_id?.trim() || `SUB-CUSTOM-${suffix}`;
    const vendor_id = `VEND-${input.vendor_name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 12)}`;
    const discipline = input.discipline || "Electrical (Div 26)";
    const linked_activity_id = input.linked_activity_id || "ACT-3050";
    const status = "OVERDUE";
    const notes = input.notes || "Imported submittal log entry";
    const ts = this.now();

    this.db
      .prepare(
        `INSERT INTO custom_submittals
         (submittal_id, title, discipline, vendor_id, vendor_name, vendor_email, due_date, status, linked_activity_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        submittal_id,
        input.title.trim(),
        discipline,
        vendor_id,
        input.vendor_name.trim(),
        input.vendor_email.trim(),
        input.due_date.trim(),
        status,
        linked_activity_id,
        notes,
        ts
      );

    return {
      submittal_id,
      title: input.title.trim(),
      discipline,
      vendor_id,
      vendor_name: input.vendor_name.trim(),
      vendor_email: input.vendor_email.trim(),
      due_date: input.due_date.trim(),
      status,
      linked_activity_id,
      notes,
      created_at: ts,
    };
  }

  public listCustomSubmittals(): CustomSubmittalRecord[] {
    return this.db
      .prepare(`SELECT * FROM custom_submittals ORDER BY created_at ASC`)
      .all() as unknown as CustomSubmittalRecord[];
  }

  public close(): void {
    this.db.close();
  }
}
