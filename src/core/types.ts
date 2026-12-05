import { z } from "zod";

export const CitationSchema = z.object({
  source: z.string(),
  location: z.string(),
  excerpt: z.string(),
});

export type Citation = z.infer<typeof CitationSchema>;

export const TelemetrySchema = z.object({
  model: z.string(),
  latency_ms: z.number(),
  input_tokens: z.number().default(0),
  output_tokens: z.number().default(0),
  estimated_cost_usd: z.number(),
});

export type Telemetry = z.infer<typeof TelemetrySchema>;

export const SpecialistEnvelopeSchema = z.object({
  status: z.enum(["ok", "needs_human_review", "conflict", "error"]),
  specialist: z.string(),
  summary: z.string(),
  data: z.record(z.unknown()),
  confidence: z.number().min(0).max(1),
  needs_human_review: z.boolean(),
  escalation_reason: z.string().nullable(),
  citations: z.array(CitationSchema),
  telemetry: TelemetrySchema,
});

export type SpecialistEnvelope = z.infer<typeof SpecialistEnvelopeSchema>;

export const PlanStepSchema = z.object({
  step_id: z.string(),
  title: z.string(),
  tool: z.string(),
  args: z.record(z.unknown()),
  irreversible: z.boolean().default(false),
  action_type: z.string().optional(),
  depends_on: z.array(z.string()).default([]),
});

export type PlanStep = z.infer<typeof PlanStepSchema>;

export const JobPlanSchema = z.object({
  job_type: z.string(),
  reasoning: z.string(),
  steps: z.array(PlanStepSchema),
});

export type JobPlan = z.infer<typeof JobPlanSchema>;

export type JobStatus =
  | "PENDING"
  | "RUNNING"
  | "WAITING_HUMAN"
  | "WAITING_EVENT"
  | "COMPLETED"
  | "FAILED";

export type StepStatus =
  | "PENDING"
  | "RUNNING"
  | "WAITING_HUMAN"
  | "COMPLETED"
  | "FAILED";

export interface JobRow {
  id: string;
  goal: string;
  job_type: string;
  status: JobStatus;
  plan_json: string;
  context_json: string;
  result_json: string | null;
  total_cost_usd: number;
  total_latency_ms: number;
  created_at: string;
  updated_at: string;
}

export interface JobStepRow {
  id: number;
  job_id: string;
  step_id: string;
  title: string;
  tool: string;
  args_json: string;
  output_json: string | null;
  status: StepStatus;
  attempts: number;
  idempotency_key: string;
  irreversible: number;
  updated_at: string;
}

export interface OutboxActionRow {
  id: number;
  idempotency_key: string;
  job_id: string;
  step_id: string;
  action_type: string;
  target: string;
  payload_json: string;
  reason: string;
  approval_status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "EXECUTED";
  approved_by: string | null;
  approval_note: string | null;
  executed_at: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: number;
  job_id: string;
  timestamp: string;
  actor: string;
  event_type: string;
  message: string;
  details_json: string | null;
}

export interface JobEventRow {
  id: number;
  job_id: string;
  day: number;
  event_type: string;
  source: string;
  summary: string;
  payload_json: string;
  processed: number;
  created_at: string;
}
