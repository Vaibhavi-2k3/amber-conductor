import crypto from "node:crypto";
import { loadProjectData } from "../data/project-loader.ts";
import { SpecialistMcpBridge } from "./mcp-bridge.ts";
import { planJob } from "./planner.ts";
import { DurableStore } from "./store.ts";
import type { Citation, JobPlan, JobStepRow, SpecialistEnvelope } from "./types.ts";

export interface JobSnapshot {
  job: ReturnType<DurableStore["getJob"]>;
  plan: JobPlan | null;
  steps: JobStepRow[];
  outbox: ReturnType<DurableStore["listOutboxForJob"]>;
  events: ReturnType<DurableStore["getEvents"]>;
  audit_log: ReturnType<DurableStore["getAuditLog"]>;
}

export class AmberConductor {
  public readonly store: DurableStore;
  public readonly mcp: SpecialistMcpBridge;

  constructor(dbPath: string) {
    this.store = new DurableStore(dbPath);
    this.mcp = new SpecialistMcpBridge();
  }

  public async submitJob(goal: string, customJobId?: string): Promise<JobSnapshot> {
    const jobId = customJobId ?? `JOB-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const existing = this.store.getJob(jobId);
    if (existing) {
      return this.resumeJob(jobId);
    }

    const planned = await planJob(goal);
    this.store.createJob(jobId, goal, planned.plan.job_type, planned.plan, {
      fat_confirmed_vendors: [],
      vendor_price_overrides: {},
    });
    this.store.addJobTelemetry(jobId, planned.telemetry.estimated_cost_usd, planned.telemetry.latency_ms);
    this.store.appendAudit(
      jobId,
      "amber-planner",
      "PLAN_GENERATED",
      `Planned ${planned.plan.steps.length} steps using ${planned.telemetry.model}`,
      { reasoning: planned.plan.reasoning, telemetry: planned.telemetry }
    );

    return this.resumeJob(jobId);
  }

  public getSnapshot(jobId: string): JobSnapshot {
    const job = this.store.getJob(jobId);
    return {
      job,
      plan: job ? (JSON.parse(job.plan_json) as JobPlan) : null,
      steps: job ? this.store.getSteps(jobId) : [],
      outbox: job ? this.store.listOutboxForJob(jobId) : [],
      events: job ? this.store.getEvents(jobId) : [],
      audit_log: job ? this.store.getAuditLog(jobId) : [],
    };
  }

  public async pushEventAndResume(
    jobId: string,
    event: {
      day: number;
      event_type: string;
      source: string;
      summary: string;
      payload: Record<string, unknown>;
    }
  ): Promise<JobSnapshot> {
    const job = this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    this.store.pushEvent(
      jobId,
      event.day,
      event.event_type,
      event.source,
      event.summary,
      event.payload
    );
    return this.resumeJob(jobId);
  }

  public async approveActionAndResume(
    jobId: string,
    idempotencyKey: string,
    decision: "APPROVED" | "REJECTED",
    approvedBy = "pm@project-alpha.example.com",
    note?: string
  ): Promise<JobSnapshot> {
    const updated = this.store.decideOutboxAction(idempotencyKey, decision, approvedBy, note);
    if (!updated) {
      throw new Error(`Outbox action ${idempotencyKey} not found`);
    }
    return this.resumeJob(jobId);
  }

  private applyPendingEvents(jobId: string): boolean {
    const events = this.store.getUnprocessedEvents(jobId);
    if (events.length === 0) return false;

    const job = this.store.getJob(jobId)!;
    const context = JSON.parse(job.context_json) as {
      fat_confirmed_vendors?: string[];
      vendor_price_overrides?: Record<string, { revised_total_usd: number; fat_included?: boolean }>;
    };

    let replanNeeded = false;
    for (const ev of events) {
      const payload = JSON.parse(ev.payload_json) as Record<string, unknown>;
      if (ev.event_type === "VENDOR_EMAIL_REPLY") {
        const vendorId = String(payload.vendor_id ?? "");
        const revisedTotal = Number(payload.revised_total_usd ?? 0);
        const fatIncluded = Boolean(payload.fat_included ?? false);
        if (vendorId && revisedTotal > 0) {
          context.vendor_price_overrides = context.vendor_price_overrides ?? {};
          context.vendor_price_overrides[vendorId] = {
            revised_total_usd: revisedTotal,
            fat_included: fatIncluded,
          };
          if (fatIncluded) {
            const set = new Set(context.fat_confirmed_vendors ?? []);
            set.add(vendorId);
            context.fat_confirmed_vendors = [...set];
          }
          this.store.updateJobContext(jobId, context);
          replanNeeded = true;
          this.resetStepsForReevaluation(jobId, ["step-1", "step-2", "step-4", "step-6"]);
          this.store.appendAudit(
            jobId,
            "amber-conductor",
            "STATE_REPLAN_FROM_EVENT",
            `Applied Day ${ev.day} vendor reply from ${vendorId}; re-running spec, bid leveling, synthesis, and PM report.`
          );
        }
      } else if (ev.event_type === "TOOL_OUTAGE_SIMULATION") {
        this.store.armTransientFailure(`${jobId}:tool:issue_po`, 1);
        this.store.appendAudit(
          jobId,
          "amber-conductor",
          "TRANSIENT_FAILURE_ARMED",
          `Armed simulated ERP 503 outage for next PO issuance attempt.`
        );
      } else if (ev.event_type === "SUBMITTAL_VENDOR_REPLY") {
        const subId = String(payload.submittal_id ?? "");
        const newStatus = String(payload.new_status ?? "SUBMITTED_FOR_REVIEW");
        if (subId) {
          this.store.setSubmittalOverride(jobId, subId, newStatus, ev.summary);
          this.resetStepsForReevaluation(jobId, ["step-1", "step-2", "step-4"]);
          this.store.appendAudit(
            jobId,
            "amber-conductor",
            "SUBMITTAL_LOG_UPDATED",
            `Updated submittal ${subId} -> ${newStatus} from Day ${ev.day} vendor reply; refreshing schedule risk & report.`
          );
        }
      }
      this.store.markEventProcessed(ev.id);
    }

    return replanNeeded;
  }

  private resetStepsForReevaluation(jobId: string, stepIds: string[]): void {
    const steps = this.store.getSteps(jobId);
    const outboxByStep = new Map(
      this.store.listOutboxForJob(jobId).map((o) => [o.step_id, o])
    );
    for (const s of steps) {
      const outbox = outboxByStep.get(s.step_id);
      const alreadyExecuted = outbox?.approval_status === "EXECUTED";
      if (stepIds.includes(s.step_id) && !alreadyExecuted) {
        this.store.updateStep(jobId, s.step_id, "PENDING");
      }
    }
  }

  public async resumeJob(jobId: string): Promise<JobSnapshot> {
    const job = this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);

    await this.mcp.init();
    this.store.setJobStatus(jobId, "RUNNING");
    this.applyPendingEvents(jobId);

    const plan = JSON.parse(job.plan_json) as JobPlan;
    const stepById = new Map(plan.steps.map((s) => [s.step_id, s]));

    // Loop until all steps complete, wait on human, or fail
    for (let guard = 0; guard < 25; guard++) {
      const dbSteps = this.store.getSteps(jobId);
      const completedIds = new Set(dbSteps.filter((s) => s.status === "COMPLETED").map((s) => s.step_id));

      const nextDbStep = dbSteps.find((s) => {
        if (s.status === "COMPLETED") return false;
        if (s.status === "FAILED" && s.attempts >= 3) return false;
        const planDef = stepById.get(s.step_id);
        const deps = planDef?.depends_on ?? [];
        return deps.every((d) => completedIds.has(d));
      });

      if (!nextDbStep) {
        const anyFailed = dbSteps.find((s) => s.status === "FAILED");
        if (anyFailed) {
          this.store.setJobStatus(jobId, "FAILED", {
            reason: `Step ${anyFailed.step_id} failed.`,
          });
        } else if (dbSteps.every((s) => s.status === "COMPLETED")) {
          const lastOutput = dbSteps[dbSteps.length - 1]?.output_json;
          this.store.setJobStatus(
            jobId,
            "COMPLETED",
            lastOutput ? (JSON.parse(lastOutput) as Record<string, unknown>) : {}
          );
          this.store.appendAudit(jobId, "amber-conductor", "JOB_COMPLETED", `Job ${jobId} completed.`);
        }
        break;
      }

      const planDef = stepById.get(nextDbStep.step_id)!;
      const args = JSON.parse(nextDbStep.args_json) as Record<string, unknown>;

      // Gate irreversible steps through durable outbox
      if (nextDbStep.irreversible === 1) {
        const outboxPayload = this.buildOutboxPayload(jobId, nextDbStep, args);
        if (outboxPayload.targets.length === 0) {
          this.store.updateStep(jobId, nextDbStep.step_id, "COMPLETED", {
            status: "ok",
            summary: "No pending external targets; skipped external send.",
          });
          continue;
        }

        const outbox = this.store.upsertOutboxAction({
          idempotency_key: nextDbStep.idempotency_key,
          job_id: jobId,
          step_id: nextDbStep.step_id,
          action_type: planDef.action_type ?? nextDbStep.tool,
          target: outboxPayload.targetSummary,
          payload: outboxPayload.payload,
          reason: outboxPayload.reason,
        });

        if (outbox.approval_status === "PENDING_APPROVAL") {
          this.store.updateStep(jobId, nextDbStep.step_id, "WAITING_HUMAN");
          this.store.setJobStatus(jobId, "WAITING_HUMAN");
          break;
        }

        if (outbox.approval_status === "REJECTED") {
          this.store.updateStep(jobId, nextDbStep.step_id, "FAILED", {
            status: "rejected",
            reason: outbox.approval_note ?? "Rejected by human approver",
          });
          this.store.setJobStatus(jobId, "FAILED", {
            reason: `Human rejected irreversible action ${outbox.action_type}`,
          });
          break;
        }

        if (outbox.approval_status === "EXECUTED") {
          // Idempotent replay safety: never re-execute an already executed outbox action
          this.store.appendAudit(
            jobId,
            "amber-gatekeeper",
            "IDEMPOTENT_SKIP",
            `Outbox action ${outbox.idempotency_key} already EXECUTED; skipping duplicate send.`
          );
          this.store.updateStep(jobId, nextDbStep.step_id, "COMPLETED", {
            status: "ok",
            summary: `Already executed idempotently at ${outbox.executed_at}`,
            idempotency_key: outbox.idempotency_key,
          });
          continue;
        }

        // APPROVED -> attempt execution (supports simulated transient failure + retry)
        try {
          this.store.updateStep(jobId, nextDbStep.step_id, "RUNNING", undefined, true);
          const result = await this.executeIrreversibleAction(jobId, nextDbStep, outboxPayload.payload);
          this.store.markOutboxExecuted(outbox.idempotency_key);
          this.store.updateStep(jobId, nextDbStep.step_id, "COMPLETED", result);
          this.store.appendAudit(
            jobId,
            "amber-executor",
            "IRREVERSIBLE_ACTION_EXECUTED",
            `Executed ${outbox.action_type} -> ${outbox.target} (idempotency=${outbox.idempotency_key}).`,
            result
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.store.appendAudit(
            jobId,
            "amber-executor",
            "STEP_TRANSIENT_ERROR",
            `Attempt failed for ${nextDbStep.step_id}: ${msg}. Retrying cleanly.`,
            { attempt: nextDbStep.attempts + 1 }
          );
          this.store.updateStep(jobId, nextDbStep.step_id, "PENDING", { error: msg });
          continue;
        }
        continue;
      }

      // Standard reversible / read / specialist step
      this.store.updateStep(jobId, nextDbStep.step_id, "RUNNING", undefined, true);
      try {
        const output = await this.executeStepTool(jobId, nextDbStep.tool, args);
        this.store.updateStep(jobId, nextDbStep.step_id, "COMPLETED", output);
        if (output && typeof output === "object" && "telemetry" in output) {
          const tel = (output as SpecialistEnvelope).telemetry;
          this.store.addJobTelemetry(jobId, tel.estimated_cost_usd, tel.latency_ms);
        }
        this.store.appendAudit(
          jobId,
          nextDbStep.tool,
          "STEP_COMPLETED",
          `Completed ${nextDbStep.step_id}: ${nextDbStep.title}`,
          { summary: (output as { summary?: string })?.summary ?? "ok" }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.store.updateStep(jobId, nextDbStep.step_id, "FAILED", { error: msg });
        this.store.appendAudit(jobId, nextDbStep.tool, "STEP_FAILED", msg);
      }
    }

    return this.getSnapshot(jobId);
  }

  private async executeStepTool(
    jobId: string,
    tool: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const freshJob = this.store.getJob(jobId)!;
    const context = JSON.parse(freshJob.context_json) as {
      fat_confirmed_vendors?: string[];
      vendor_price_overrides?: Record<string, { revised_total_usd: number; fat_included?: boolean }>;
    };

    if (tool === "specialist:spec_compliance") {
      const customSpecs = this.store.listCustomBids().map((b) => ({
        submittal_doc_id: `SUBMIT-${b.bid_id}`,
        package_id: b.package_id,
        vendor_id: b.vendor_id,
        vendor_name: b.vendor_name,
        pages: [
          {
            page: 1,
            section: "Imported Vendor Submittal",
            specs: {
              voltage: "480Y/277V, 3-Phase, 4-Wire, 60Hz",
              main_bus_amps: 4000,
              bus_material: "Silver-Plated Copper",
              sccr_ka: b.sccr_ka,
              ul_standard: "UL 1558",
              seismic_included: b.seismic_included,
              witnessed_fat_included: b.witnessed_fat_included,
              incoterms: b.incoterms,
            },
            excerpt: `Imported submittal for ${b.vendor_name}: ${b.sccr_ka} kA SCCR, seismic=${b.seismic_included}, FAT=${b.witnessed_fat_included}, ${b.incoterms}.`,
          },
        ],
      }));
      return this.mcp.callSpecialist("spec_compliance", "check_spec_compliance", {
        ...args,
        fat_confirmed_vendors: context.fat_confirmed_vendors ?? [],
        custom_submittals: customSpecs,
      });
    }

    if (tool === "specialist:bid_leveler") {
      const customBids = this.store.listCustomBids().map((b) => ({
        bid_id: b.bid_id,
        package_id: b.package_id,
        vendor_id: b.vendor_id,
        vendor_name: b.vendor_name,
        vendor_email: b.vendor_email,
        submitted_date: b.created_at.slice(0, 10),
        base_price_usd: b.base_price_usd,
        incoterms: b.incoterms,
        quoted_lead_time_weeks: b.quoted_lead_time_weeks,
        projected_delivery_date: b.projected_delivery_date,
        line_items: [{ item: "Imported Switchgear Lineup", qty: 1, price_usd: b.base_price_usd }],
        exclusions: b.exclusions,
        notes: b.notes,
      }));
      return this.mcp.callSpecialist("bid_leveler", "level_vendor_bids", {
        ...args,
        vendor_price_overrides: context.vendor_price_overrides ?? {},
        custom_bids: customBids,
      });
    }

    if (tool === "specialist:schedule_risk") {
      const customBids = this.store.listCustomBids().map((b) => ({
        bid_id: b.bid_id,
        package_id: b.package_id,
        vendor_id: b.vendor_id,
        vendor_name: b.vendor_name,
        vendor_email: b.vendor_email,
        submitted_date: b.created_at.slice(0, 10),
        base_price_usd: b.base_price_usd,
        incoterms: b.incoterms,
        quoted_lead_time_weeks: b.quoted_lead_time_weeks,
        projected_delivery_date: b.projected_delivery_date,
        line_items: [],
        exclusions: b.exclusions,
        notes: b.notes,
      }));
      return this.mcp.callSpecialist("schedule_risk", "assess_schedule_risk", {
        ...args,
        submittal_overrides: this.store.getSubmittalOverrides(jobId),
        custom_bids: customBids,
        custom_submittal_log: this.store.listCustomSubmittals(),
      });
    }

    if (tool === "tool:synthesize_procurement_award") {
      return this.synthesizeProcurementAward(jobId, args);
    }

    if (tool === "tool:scan_late_submittals") {
      return this.scanLateSubmittals(jobId, args);
    }

    if (tool === "tool:inspect_project_workspace") {
      return this.inspectProjectWorkspace(
        String(args.query ?? ""),
        String(args.scope ?? "all")
      );
    }

    if (tool === "tool:generate_pm_report") {
      return this.generatePmReport(jobId, String(args.topic ?? "general"));
    }

    throw new Error(`Unsupported tool: ${tool}`);
  }

  private inspectProjectWorkspace(query: string, scope: string): SpecialistEnvelope {
    const t0 = Date.now();
    const data = loadProjectData();
    const tokens = query
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 3 && !["and", "the", "for", "with", "all", "check", "find"].includes(w));

    const matches: Array<{ source: string; location: string; excerpt: string; score: number }> = [];
    const scoreText = (text: string) =>
      tokens.reduce((acc, tok) => acc + (text.toLowerCase().includes(tok) ? 1 : 0), 0);

    if (scope === "all" || scope === "bids") {
      for (const b of data.bids) {
        const blob = `${b.vendor_name} ${b.incoterms} ${b.notes} ${b.exclusions.map((e) => e.text).join(" ")}`;
        const score = scoreText(blob);
        if (score > 0 || tokens.length === 0) {
          matches.push({
            source: "data/project_alpha/bids/vendor_bids.json",
            location: b.bid_id,
            excerpt: `${b.vendor_name} ($${b.base_price_usd.toLocaleString("en-US")}, ${b.incoterms}): ${b.exclusions.length} exclusion(s); ${b.notes}`,
            score,
          });
        }
      }
    }

    if (scope === "all" || scope === "schedule") {
      for (const a of data.schedule.activities) {
        const blob = `${a.activity_id} ${a.name} float ${a.total_float_days} critical ${a.is_critical}`;
        const score = scoreText(blob);
        if (score > 0 || tokens.length === 0) {
          matches.push({
            source: "data/project_alpha/schedule/p6_milestones.json",
            location: a.activity_id,
            excerpt: `${a.name}: required ${a.required_date}, float ${a.total_float_days}d, critical=${a.is_critical}`,
            score,
          });
        }
      }
    }

    if (scope === "all" || scope === "mailbox") {
      for (const m of data.inbox) {
        const blob = `${m.from} ${m.subject} ${m.body}`;
        const score = scoreText(blob);
        if (score > 0) {
          matches.push({
            source: "data/project_alpha/mailbox/inbox.json",
            location: m.email_id,
            excerpt: `${m.subject} (${m.from}): ${m.body}`,
            score,
          });
        }
      }
    }

    if (scope === "all" || scope === "submittals") {
      for (const s of data.submittalLog) {
        const blob = `${s.submittal_id} ${s.title} ${s.vendor_name} ${s.status} ${s.notes}`;
        const score = scoreText(blob);
        if (score > 0) {
          matches.push({
            source: "data/project_alpha/submittals/submittal_log.json",
            location: s.submittal_id,
            excerpt: `${s.title} (${s.vendor_name}) status=${s.status}, due=${s.due_date}`,
            score,
          });
        }
      }
    }

    matches.sort((a, b) => b.score - a.score);
    const top = matches.slice(0, 8);
    const empty = top.length === 0;

    return {
      status: empty ? "needs_human_review" : "ok",
      specialist: "amber_workspace_researcher",
      summary: empty
        ? `No verified Project Alpha records matched query "${query}". Escalating rather than guessing.`
        : `Found ${top.length} cited Project Alpha records matching "${query}".`,
      data: {
        query,
        scope,
        matches: top,
      },
      confidence: empty ? 0.25 : 0.9,
      needs_human_review: empty,
      escalation_reason: empty ? "No matching project artifacts found in workspace." : null,
      citations: top.map((m) => ({ source: m.source, location: m.location, excerpt: m.excerpt })),
      telemetry: {
        model: "deterministic-workspace-researcher-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  private synthesizeProcurementAward(jobId: string, args: Record<string, unknown>): SpecialistEnvelope {
    const t0 = Date.now();
    const steps = this.store.getSteps(jobId);
    const getOut = (toolName: string): SpecialistEnvelope | null => {
      const row = steps.find((s) => s.tool === toolName && s.output_json);
      return row ? (JSON.parse(row.output_json!) as SpecialistEnvelope) : null;
    };

    const spec = getOut("specialist:spec_compliance");
    const bid = getOut("specialist:bid_leveler");
    const sched = getOut("specialist:schedule_risk");

    if (!spec || !bid || !sched) {
      throw new Error("Cannot synthesize award without all 3 specialist outputs.");
    }

    const specVendors = spec.data.vendors as Array<{
      vendor_id: string;
      vendor_name: string;
      verdict: string;
      disqualifying_gaps: string[];
      commercial_clarifications: string[];
    }>;
    const rankedBids = bid.data.ranked_bids as Array<{
      vendor_id: string;
      vendor_name: string;
      vendor_email: string;
      base_price_usd: number;
      leveled_total_usd: number;
      within_budget: boolean;
      confirmed_via_vendor_reply: boolean;
    }>;
    const schedVendors = sched.data.vendors as Array<{
      vendor_id: string;
      projected_delivery_date: string;
      on_time_p50: boolean;
      risk_level: string;
    }>;

    const conflicts: string[] = [];
    const lowestBid = [...rankedBids].sort((a, b) => a.base_price_usd - b.base_price_usd)[0];
    const lowestSpec = specVendors.find((v) => v.vendor_id === lowestBid?.vendor_id);
    if (lowestSpec && lowestSpec.verdict === "NON_COMPLIANT") {
      const conflictMsg = `DISAGREEMENT CAUGHT: ${lowestBid.vendor_name} has lowest base bid ($${lowestBid.base_price_usd.toLocaleString("en-US")}), but Spec Compliance DISQUALIFIED them (${lowestSpec.disqualifying_gaps.join("; ")}).`;
      conflicts.push(conflictMsg);
      this.store.appendAudit(jobId, "amber-synthesizer", "SPECIALIST_CONFLICT_DETECTED", conflictMsg);
    }

    const evaluated = rankedBids.map((b) => {
      const sv = specVendors.find((x) => x.vendor_id === b.vendor_id);
      const tv = schedVendors.find((x) => x.vendor_id === b.vendor_id);
      const technicallyOk = sv ? sv.verdict !== "NON_COMPLIANT" : false;
      const scheduleOk = tv ? tv.on_time_p50 : false;
      if (technicallyOk && !scheduleOk) {
        const msg = `SCHEDULE CONFLICT: ${b.vendor_name} is technically compliant, but Schedule Risk flags ${tv?.risk_level} (${tv?.projected_delivery_date} misses target ${args.target_date ?? "2027-03-15"}).`;
        conflicts.push(msg);
        this.store.appendAudit(jobId, "amber-synthesizer", "SPECIALIST_CONFLICT_DETECTED", msg);
      }
      return {
        ...b,
        spec_verdict: sv?.verdict ?? "UNKNOWN",
        commercial_clarifications: sv?.commercial_clarifications ?? [],
        projected_delivery_date: tv?.projected_delivery_date ?? "UNKNOWN",
        schedule_risk: tv?.risk_level ?? "UNKNOWN",
        eligible: technicallyOk && scheduleOk && b.within_budget,
      };
    });

    const winner = evaluated.filter((e) => e.eligible).sort((a, b) => a.leveled_total_usd - b.leveled_total_usd)[0];
    const closestSpecAndSched = evaluated
      .filter((e) => e.spec_verdict !== "NON_COMPLIANT" && e.schedule_risk !== "CRITICAL_SLIP")
      .sort((a, b) => a.leveled_total_usd - b.leveled_total_usd)[0];
    const budgetCap = Number(args.budget_usd ?? 850000);
    const citations: Citation[] = [...spec.citations, ...bid.citations, ...sched.citations];

    const confidence = winner
      ? winner.confirmed_via_vendor_reply
        ? 0.95
        : 0.84
      : 0.35;

    const noWinnerSummary = closestSpecAndSched
      ? `No vendor meets the $${budgetCap.toLocaleString("en-US")} budget cap; closest compliant option is ${closestSpecAndSched.vendor_name} ($${closestSpecAndSched.leveled_total_usd.toLocaleString("en-US")}, $${(closestSpecAndSched.leveled_total_usd - budgetCap).toLocaleString("en-US")} over cap). Negotiate or raise cap.`
      : "No vendor satisfies spec, budget, and schedule simultaneously; human escalation required.";

    return {
      status: !winner || conflicts.length > 0 ? "conflict" : "ok",
      specialist: "amber_synthesizer",
      summary: winner
        ? `Selected ${winner.vendor_name} ($${winner.leveled_total_usd.toLocaleString("en-US")} leveled, arrives ${winner.projected_delivery_date}) after resolving ${conflicts.length} specialist conflict(s).`
        : noWinnerSummary,
      data: {
        package_id: args.package_id ?? "PKG-26-01",
        conflicts_detected: conflicts,
        recommended_vendor: winner ?? null,
        closest_over_budget: !winner ? (closestSpecAndSched ?? null) : null,
        vendor_matrix: evaluated,
      },
      confidence,
      needs_human_review: !winner || conflicts.length > 0 || !winner.confirmed_via_vendor_reply,
      escalation_reason: !winner
        ? noWinnerSummary
        : conflicts.length > 0
          ? `Caught ${conflicts.length} cross-specialist conflict(s); PM approval required before PO issuance.`
          : null,
      citations: citations.slice(0, 10),
      telemetry: {
        model: "amber-cross-check-synthesizer-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  private scanLateSubmittals(jobId: string, args: Record<string, unknown>): SpecialistEnvelope {
    const t0 = Date.now();
    const data = loadProjectData();
    const minDays = Number(args.min_days_late ?? 7);
    const refDate = String(args.reference_date ?? "2026-12-06");
    const overrides = this.store.getSubmittalOverrides(jobId);

    const allSubs = [...data.submittalLog, ...this.store.listCustomSubmittals()];
    const rows = allSubs.map((s) => {
      const ov = overrides[s.submittal_id];
      const status = ov ? ov.status : s.status;
      const daysLate =
        status === "APPROVED" || status === "SUBMITTED_FOR_REVIEW"
          ? 0
          : Math.max(
              0,
              Math.round((new Date(refDate).getTime() - new Date(s.due_date).getTime()) / 86_400_000)
            );
      const relatedEmail = data.inbox.find((m) => m.from === s.vendor_email);
      return {
        ...s,
        effective_status: status,
        days_late: daysLate,
        latest_inbox_note: ov?.notes ?? relatedEmail?.body ?? null,
      };
    });

    const overdue = rows.filter((r) => r.days_late >= minDays && r.effective_status === "OVERDUE");
    return {
      status: "ok",
      specialist: "amber_workspace_scanner",
      summary: `Scanned ${rows.length} submittals and ${data.inbox.length} emails; found ${overdue.length} submittals >= ${minDays} days overdue.`,
      data: {
        reference_date: refDate,
        min_days_late: minDays,
        overdue_submittals: overdue,
        all_submittals: rows,
      },
      confidence: 0.97,
      needs_human_review: false,
      escalation_reason: null,
      citations: overdue.map((o) => ({
        source: "data/project_alpha/submittals/submittal_log.json",
        location: o.submittal_id,
        excerpt: `${o.title} (${o.vendor_name}) due ${o.due_date} -> ${o.days_late} days late`,
      })),
      telemetry: {
        model: "deterministic-workspace-scanner-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  private buildOutboxPayload(
    jobId: string,
    step: JobStepRow,
    _args: Record<string, unknown>
  ): {
    targetSummary: string;
    targets: string[];
    reason: string;
    payload: Record<string, unknown>;
  } {
    const steps = this.store.getSteps(jobId);

    if (step.tool === "tool:issue_po") {
      const synthStep = steps.find((s) => s.tool === "tool:synthesize_procurement_award" && s.output_json);
      const synth = synthStep ? (JSON.parse(synthStep.output_json!) as SpecialistEnvelope) : null;
      const winner = (synth?.data?.recommended_vendor ?? null) as {
        vendor_id: string;
        vendor_name: string;
        vendor_email: string;
        leveled_total_usd: number;
        projected_delivery_date: string;
      } | null;

      if (!winner) {
        return {
          targetSummary: "NO_ELIGIBLE_VENDOR",
          targets: [],
          reason: "No eligible vendor found",
          payload: {},
        };
      }
      return {
        targetSummary: `${winner.vendor_name} ($${winner.leveled_total_usd.toLocaleString("en-US")})`,
        targets: [winner.vendor_email],
        reason: `Irreversible Purchase Order for PKG-26-01 ($${winner.leveled_total_usd.toLocaleString("en-US")} DDP, delivery ${winner.projected_delivery_date}).`,
        payload: {
          po_number: `PO-ALPHA-${jobId}`,
          package_id: "PKG-26-01",
          vendor_id: winner.vendor_id,
          vendor_name: winner.vendor_name,
          vendor_email: winner.vendor_email,
          amount_usd: winner.leveled_total_usd,
          delivery_date: winner.projected_delivery_date,
        },
      };
    }

    if (step.tool === "tool:draft_vendor_clarifications") {
      const bidStep = steps.find((s) => s.tool === "specialist:bid_leveler" && s.output_json);
      const bid = bidStep ? (JSON.parse(bidStep.output_json!) as SpecialistEnvelope) : null;
      const ranked = (bid?.data?.ranked_bids ?? []) as Array<{
        vendor_name: string;
        vendor_email: string;
        commercial_risk_flags: string[];
        normalized_adders: Array<{ clause: string; description: string }>;
      }>;
      const risky = ranked.filter(
        (r) => r.commercial_risk_flags.length > 0 || r.normalized_adders.length > 0
      );

      return {
        targetSummary: `${risky.length} vendor(s) with commercial risks/exclusions`,
        targets: risky.map((r) => r.vendor_email),
        reason: `Send commercial clarification emails regarding exclusions/surcharges/Incoterms.`,
        payload: {
          emails: risky.map((r) => ({
            to: r.vendor_email,
            subject: `[Clarification Required] Project Alpha PKG-26-01 Commercial Terms`,
            body: `Hi ${r.vendor_name}, please clarify and firm up pricing for: ${[
              ...r.commercial_risk_flags,
              ...r.normalized_adders.map((a) => `${a.clause} (${a.description})`),
            ].join("; ")}.`,
          })),
        },
      };
    }

    // tool:send_submittal_chaser
    const schedStep = steps.find((s) => s.tool === "specialist:schedule_risk" && s.output_json);
    const sched = schedStep ? (JSON.parse(schedStep.output_json!) as SpecialistEnvelope) : null;
    const targets = (sched?.data?.chaser_targets ?? []) as Array<{
      submittal_id: string;
      title: string;
      vendor_name: string;
      vendor_email: string;
      days_late: number;
      risk_tier: string;
    }>;

    return {
      targetSummary: `${targets.length} overdue vendor(s)`,
      targets: targets.map((t) => t.vendor_email),
      reason: `Send external escalation emails for ${targets.length} overdue submittals (>7 days late).`,
      payload: {
        emails: targets.map((t) => ({
          to: t.vendor_email,
          submittal_id: t.submittal_id,
          subject: `[URGENT - ${t.risk_tier}] Overdue Submittal ${t.submittal_id}: ${t.title}`,
          body: `Hi ${t.vendor_name}, ${t.submittal_id} is ${t.days_late} days overdue and impacts Project Alpha schedule (${t.risk_tier}). Please upload today.`,
        })),
      },
    };
  }

  private async executeIrreversibleAction(
    jobId: string,
    step: JobStepRow,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (this.store.consumeTransientFailure(`${jobId}:${step.tool}`)) {
      throw new Error("503 Service Unavailable from ERP / Mail Gateway (simulated transient outage)");
    }

    if (step.tool === "tool:issue_po") {
      return {
        status: "ok",
        summary: `Issued PO ${String(payload.po_number)} to ${String(payload.vendor_name)} ($${Number(payload.amount_usd).toLocaleString("en-US")}).`,
        po_issued: true,
        ...payload,
        issued_at: this.store.now(),
      };
    }

    const emailCount = Array.isArray(payload.emails) ? payload.emails.length : 0;
    return {
      status: "ok",
      summary: `Dispatched ${emailCount} approved vendor chaser email(s).`,
      emails_dispatched: emailCount,
      emails: payload.emails,
      dispatched_at: this.store.now(),
    };
  }

  private generatePmReport(jobId: string, topic: string): SpecialistEnvelope {
    const t0 = Date.now();
    const steps = this.store.getSteps(jobId);
    const outbox = this.store.listOutboxForJob(jobId);
    const allCitations: Citation[] = [];
    const highlights: string[] = [];

    for (const s of steps) {
      if (!s.output_json || s.step_id === steps[steps.length - 1]?.step_id) continue;
      const parsed = JSON.parse(s.output_json) as { summary?: string; citations?: Citation[] };
      if (parsed.summary) highlights.push(`[${s.step_id}] ${parsed.summary}`);
      if (Array.isArray(parsed.citations)) allCitations.push(...parsed.citations);
    }

    return {
      status: "ok",
      specialist: "amber_pm_reporter",
      summary: `PM report compiled for ${topic}: ${highlights.length} steps verified, ${outbox.filter((o) => o.approval_status === "EXECUTED").length} approved external action(s) executed.`,
      data: {
        job_id: jobId,
        topic,
        highlights,
        executed_actions: outbox.filter((o) => o.approval_status === "EXECUTED"),
      },
      confidence: 0.96,
      needs_human_review: false,
      escalation_reason: null,
      citations: allCitations.slice(0, 12),
      telemetry: {
        model: "deterministic-report-compiler-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  public async close(): Promise<void> {
    await this.mcp.close();
    this.store.close();
  }
}
