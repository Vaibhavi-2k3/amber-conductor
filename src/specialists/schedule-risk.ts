import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadProjectData, type SubmittalLogItem, type VendorBid } from "../data/project-loader.ts";
import type { Citation, SpecialistEnvelope } from "../core/types.ts";

function daysBetween(startIso: string, endIso: string): number {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function evaluateScheduleRisk(input: {
  mode: "package" | "submittals";
  package_id?: string;
  target_date?: string;
  reference_date?: string;
  min_days_late?: number;
  submittal_overrides?: Record<string, { status: string; notes: string }>;
  custom_bids?: VendorBid[];
  custom_submittal_log?: SubmittalLogItem[];
}): SpecialistEnvelope {
  const t0 = Date.now();
  const data = loadProjectData();
  const refDate = input.reference_date ?? data.schedule.reference_date;
  const citations: Citation[] = [];

  if (input.mode === "package") {
    const pkgId = input.package_id ?? "PKG-26-01";
    const milestone = data.schedule.activities.find((a) => a.package_id === pkgId);
    const targetDate = input.target_date ?? milestone?.required_date ?? "2027-03-15";
    const allBids = [...data.bids, ...(input.custom_bids ?? [])];
    const bids = allBids.filter((b) => b.package_id === pkgId);

    if (milestone) {
      citations.push({
        source: "data/project_alpha/schedule/p6_milestones.json",
        location: milestone.activity_id,
        excerpt: `${milestone.name}: required ${milestone.required_date}, total float ${milestone.total_float_days} days, critical=${milestone.is_critical}`,
      });
    }

    const vendorSchedules = bids.map((bid) => {
      const marginDays = daysBetween(bid.projected_delivery_date, targetDate);
      const p10Date = addDays(bid.projected_delivery_date, -7);
      const p50Date = bid.projected_delivery_date;
      const p90Date = addDays(bid.projected_delivery_date, bid.incoterms.startsWith("FOB") ? 21 : 10);
      const p90Margin = daysBetween(p90Date, targetDate);

      citations.push({
        source: "data/project_alpha/bids/vendor_bids.json",
        location: `${bid.bid_id}:projected_delivery_date`,
        excerpt: `${bid.vendor_name} quotes ${bid.quoted_lead_time_weeks} weeks -> ${bid.projected_delivery_date} (${bid.incoterms})`,
      });

      return {
        vendor_id: bid.vendor_id,
        vendor_name: bid.vendor_name,
        projected_delivery_date: bid.projected_delivery_date,
        delivery_range: { p10: p10Date, p50: p50Date, p90: p90Date },
        days_before_target: marginDays,
        on_time_p50: marginDays >= 0,
        on_time_p90: p90Margin >= 0,
        risk_level: marginDays < 0 ? "CRITICAL_SLIP" : p90Margin < 0 ? "MODERATE_BUFFER_RISK" : "ON_TRACK",
        mitigation:
          marginDays < 0
            ? `Slips critical milestone by ${Math.abs(marginDays)} days; do not award unless factory slot expedited.`
            : p90Margin < 0
              ? "Reserve factory slot immediately and enforce DDP tracking milestones."
              : "Meets P6 milestone with buffer.",
      };
    });

    return {
      status: "ok",
      specialist: "schedule_risk_mcp",
      summary: `Evaluated delivery schedules for ${pkgId} against target ${targetDate}.`,
      data: {
        mode: "package",
        package_id: pkgId,
        target_date: targetDate,
        milestone,
        vendors: vendorSchedules,
      },
      confidence: 0.92,
      needs_human_review: false,
      escalation_reason: null,
      citations,
      telemetry: {
        model: "deterministic-p6-float-engine-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  // mode === "submittals"
  const minDays = input.min_days_late ?? 7;
  const overrides = input.submittal_overrides ?? {};
  const allSubmittals = [...data.submittalLog, ...(input.custom_submittal_log ?? [])];
  const assessed = allSubmittals.map((sub) => {
    const override = overrides[sub.submittal_id];
    const effectiveStatus = override ? override.status : sub.status;
    const daysLate = effectiveStatus === "APPROVED" || effectiveStatus === "SUBMITTED_FOR_REVIEW"
      ? 0
      : Math.max(0, daysBetween(sub.due_date, refDate));
    const activity = data.schedule.activities.find((a) => a.activity_id === sub.linked_activity_id);

    if (daysLate >= minDays || override) {
      citations.push({
        source: "data/project_alpha/submittals/submittal_log.json",
        location: sub.submittal_id,
        excerpt: `${sub.title} (${sub.vendor_name}) due ${sub.due_date}, status=${effectiveStatus}`,
      });
      if (activity) {
        citations.push({
          source: "data/project_alpha/schedule/p6_milestones.json",
          location: activity.activity_id,
          excerpt: `${activity.name}: total_float=${activity.total_float_days}d, critical=${activity.is_critical}`,
        });
      }
    }

    const riskTier =
      effectiveStatus === "APPROVED" || effectiveStatus === "SUBMITTED_FOR_REVIEW"
        ? "RESOLVED"
        : activity && (activity.is_critical || activity.total_float_days <= 5)
          ? "CRITICAL_SCHEDULE_RISK"
          : daysLate >= minDays
            ? "MODERATE_RISK"
            : "LOW_RISK";

    return {
      submittal_id: sub.submittal_id,
      title: sub.title,
      vendor_name: sub.vendor_name,
      vendor_email: sub.vendor_email,
      due_date: sub.due_date,
      days_late: daysLate,
      effective_status: effectiveStatus,
      linked_activity: activity ?? null,
      risk_tier: riskTier,
      requires_chaser: daysLate >= minDays && effectiveStatus === "OVERDUE",
    };
  });

  const criticalItems = assessed.filter((a) => a.risk_tier === "CRITICAL_SCHEDULE_RISK");
  const chaserTargets = assessed.filter((a) => a.requires_chaser);

  return {
    status: "ok",
    specialist: "schedule_risk_mcp",
    summary: `Found ${chaserTargets.length} submittals >${minDays}d late; ${criticalItems.length} directly threaten P6 critical path activities.`,
    data: {
      mode: "submittals",
      reference_date: refDate,
      min_days_late: minDays,
      submittals: assessed,
      critical_risk_submittals: criticalItems.map((c) => c.submittal_id),
      chaser_targets: chaserTargets,
    },
    confidence: 0.95,
    needs_human_review: false,
    escalation_reason: null,
    citations,
    telemetry: {
      model: "deterministic-p6-float-engine-v1",
      latency_ms: Math.max(1, Date.now() - t0),
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
    },
  };
}

export function registerScheduleRiskTools(server: McpServer): void {
  server.tool(
    "assess_schedule_risk",
    "Analyze vendor equipment delivery dates or late submittals against P6 critical-path milestones and total float.",
    {
      mode: z.enum(["package", "submittals"]),
      package_id: z.string().optional(),
      target_date: z.string().optional(),
      reference_date: z.string().optional(),
      min_days_late: z.number().optional(),
      submittal_overrides: z
        .record(z.object({ status: z.string(), notes: z.string() }))
        .optional(),
      custom_bids: z.array(z.any()).optional(),
      custom_submittal_log: z.array(z.any()).optional(),
    },
    async (args) => {
      const result = evaluateScheduleRisk(args);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    }
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = new McpServer({ name: "schedule-risk-mcp", version: "1.0.0" });
  registerScheduleRiskTools(server);
  await server.connect(new StdioServerTransport());
}
