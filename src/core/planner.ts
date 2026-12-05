import { JobPlanSchema, type JobPlan, type Telemetry } from "./types.ts";

export interface PlannerResult {
  plan: JobPlan;
  telemetry: Telemetry;
}

const SYSTEM_PROMPT = `You are Amber Computer, Kaya AI's general-purpose construction & procurement orchestrator.
Given a plain-English construction/procurement job and the list of available tools/specialists, produce a strict JSON execution plan.

Available tools:
1. specialist:spec_compliance -> args: { "package_id": "PKG-26-01" } (checks vendor submittals against Division 26 specs)
2. specialist:bid_leveler -> args: { "package_id": "PKG-26-01", "budget_usd": number } (normalizes vendor quotes & prices hidden exclusions)
3. specialist:schedule_risk -> args: { "package_id"?: string, "mode": "package" | "submittals", "reference_date": "2026-12-06" } (checks delivery & submittal delays against P6 critical path)
4. tool:synthesize_procurement_award -> args: { "package_id": "PKG-26-01", "budget_usd": number, "target_date": string } (cross-checks specialist outputs, catches conflicts, picks compliant award candidate)
5. tool:issue_po -> args: { "package_id": "PKG-26-01" } (IRREVERSIBLE: requires human approval, emits PO to winning compliant vendor)
6. tool:scan_late_submittals -> args: { "min_days_late": number, "reference_date": "2026-12-06" } (finds overdue submittals & reads inbox)
7. tool:send_submittal_chaser -> args: { "min_days_late": number, "reference_date": "2026-12-06" } (IRREVERSIBLE: requires human approval, sends follow-up emails to overdue vendors)
8. tool:inspect_project_workspace -> args: { "query": string, "scope": "all" | "bids" | "specs" | "schedule" | "mailbox" | "submittals" } (general-purpose search & analysis across all project files with citations)
9. tool:draft_vendor_clarifications -> args: { "package_id": "PKG-26-01", "topic": string } (IRREVERSIBLE: requires human approval, prepares vendor clarification emails for commercial/technical gaps)
10. tool:generate_pm_report -> args: { "topic": string } (compiles final cited report for the PM)

Rules:
- Mark any step calling tool:issue_po, tool:send_submittal_chaser, or tool:draft_vendor_clarifications with "irreversible": true.
- Output ONLY valid JSON matching: { "job_type": string, "reasoning": string, "steps": [{ "step_id": string, "title": string, "tool": string, "args": object, "irreversible": boolean, "action_type": string, "depends_on": string[] }] }.`;

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

async function tryOpenAIPlan(goal: string, apiKey: string): Promise<PlannerResult | null> {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const t0 = Date.now();
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Job request: ${goal}` },
      ],
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) return null;
  const parsed = JobPlanSchema.parse(extractJsonObject(content));
  const inTok = json.usage?.prompt_tokens ?? 0;
  const outTok = json.usage?.completion_tokens ?? 0;
  return {
    plan: parsed,
    telemetry: {
      model: `openai/${model}`,
      latency_ms: Date.now() - t0,
      input_tokens: inTok,
      output_tokens: outTok,
      estimated_cost_usd: Number(((inTok * 0.15 + outTok * 0.6) / 1_000_000).toFixed(6)),
    },
  };
}

async function tryGeminiPlan(goal: string, apiKey: string): Promise<PlannerResult | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const t0 = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: `${SYSTEM_PROMPT}\n\nJob request: ${goal}` }],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const content = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) return null;
  const parsed = JobPlanSchema.parse(extractJsonObject(content));
  const inTok = json.usageMetadata?.promptTokenCount ?? 0;
  const outTok = json.usageMetadata?.candidatesTokenCount ?? 0;
  return {
    plan: parsed,
    telemetry: {
      model: `gemini/${model}`,
      latency_ms: Date.now() - t0,
      input_tokens: inTok,
      output_tokens: outTok,
      estimated_cost_usd: Number(((inTok * 0.15 + outTok * 0.6) / 1_000_000).toFixed(6)),
    },
  };
}

async function tryOllamaPlan(goal: string, host: string): Promise<PlannerResult | null> {
  const model = process.env.OLLAMA_MODEL || "qwen2.5:7b-instruct";
  const t0 = Date.now();
  const res = await fetch(`${host.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Job request: ${goal}` },
      ],
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { message?: { content?: string } };
  const content = json.message?.content;
  if (!content) return null;
  const parsed = JobPlanSchema.parse(extractJsonObject(content));
  return {
    plan: parsed,
    telemetry: {
      model: `ollama/${model}`,
      latency_ms: Date.now() - t0,
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
    },
  };
}

export function buildDeterministicPlan(goal: string): PlannerResult {
  const t0 = Date.now();
  const lower = goal.toLowerCase();

  // Extract budget if mentioned (e.g. $850,000 or 850000)
  const budgetMatch = goal.match(/\$\s*([\d,]+)/);
  const budgetUsd = budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) : 850000;
  const dateMatch = goal.match(/(\d{4}-\d{2}-\d{2})/);
  const targetDate = dateMatch ? dateMatch[1] : "2027-03-15";

  if (lower.includes("submittal") || lower.includes("late") || lower.includes("chase")) {
    const daysMatch = goal.match(/(\d+)\s*days?|week/i);
    const minDaysLate = daysMatch
      ? daysMatch[0].toLowerCase().includes("week")
        ? 7
        : Number(daysMatch[1])
      : 7;

    const plan: JobPlan = {
      job_type: "submittal_operations",
      reasoning:
        "Job requests chasing overdue submittals, updating the log on replies, and assessing critical-path schedule risk.",
      steps: [
        {
          step_id: "step-1",
          title: "Scan submittal log & inbox for overdue items",
          tool: "tool:scan_late_submittals",
          args: { min_days_late: minDaysLate, reference_date: "2026-12-06" },
          irreversible: false,
          depends_on: [],
        },
        {
          step_id: "step-2",
          title: "Assess P6 schedule float impact via Schedule Risk Specialist",
          tool: "specialist:schedule_risk",
          args: { mode: "submittals", reference_date: "2026-12-06", min_days_late: minDaysLate },
          irreversible: false,
          depends_on: ["step-1"],
        },
        {
          step_id: "step-3",
          title: "Send overdue chaser emails to vendors (Human Approval Required)",
          tool: "tool:send_submittal_chaser",
          args: { min_days_late: minDaysLate, reference_date: "2026-12-06" },
          irreversible: true,
          action_type: "SEND_VENDOR_CHASER_EMAILS",
          depends_on: ["step-2"],
        },
        {
          step_id: "step-4",
          title: "Generate cited PM schedule-risk report",
          tool: "tool:generate_pm_report",
          args: { topic: "submittal_chasing" },
          irreversible: false,
          depends_on: ["step-3"],
        },
      ],
    };
    return {
      plan,
      telemetry: {
        model: "deterministic-rule-planner-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  // Generalist ad-hoc job (e.g., commercial risk audit, float check, escalation/freight audit, or unseen query)
  if (
    !lower.includes("switchgear") &&
    !lower.includes("order") &&
    !lower.includes("480")
  ) {
    const needsEmail =
      lower.includes("clarif") ||
      lower.includes("email") ||
      lower.includes("ask vendor") ||
      lower.includes("notify") ||
      lower.includes("send");

    const steps: JobPlan["steps"] = [
      {
        step_id: "step-1",
        title: "Search & gather context across specs, bids, mailbox & P6 schedule",
        tool: "tool:inspect_project_workspace",
        args: { query: goal, scope: "all" },
        irreversible: false,
        depends_on: [],
      },
      {
        step_id: "step-2",
        title: "Cross-check commercial exclusions & P6 schedule risk",
        tool: "specialist:bid_leveler",
        args: { package_id: "PKG-26-01", budget_usd: budgetUsd },
        irreversible: false,
        depends_on: ["step-1"],
      },
    ];

    if (needsEmail) {
      steps.push({
        step_id: "step-3",
        title: "Send vendor clarification emails (Human Approval Required)",
        tool: "tool:draft_vendor_clarifications",
        args: { package_id: "PKG-26-01", topic: goal },
        irreversible: true,
        action_type: "SEND_VENDOR_CLARIFICATIONS",
        depends_on: ["step-2"],
      });
    }

    steps.push({
      step_id: needsEmail ? "step-4" : "step-3",
      title: "Compile cited PM findings report",
      tool: "tool:generate_pm_report",
      args: { topic: "ad_hoc_project_ops" },
      irreversible: false,
      depends_on: [needsEmail ? "step-3" : "step-2"],
    });

    return {
      plan: {
        job_type: "generalist_ad_hoc_ops",
        reasoning:
          "Unseen plain-English request: gather multi-source project context, run commercial/schedule checks, gate any external outreach behind human sign-off, and compile a cited PM report.",
        steps,
      },
      telemetry: {
        model: "deterministic-rule-planner-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  // Default: Switchgear / Equipment package procurement orchestration (1.2 + 1.3)
  const plan: JobPlan = {
    job_type: "equipment_procurement",
    reasoning:
      "Multi-specialist procurement goal: verify technical compliance, level commercial bids + exclusions, verify P6 delivery date, resolve specialist disagreements, and gate PO issuance behind human sign-off.",
    steps: [
      {
        step_id: "step-1",
        title: "Verify vendor submittals against Div 26 spec (Spec Compliance MCP)",
        tool: "specialist:spec_compliance",
        args: { package_id: "PKG-26-01" },
        irreversible: false,
        depends_on: [],
      },
      {
        step_id: "step-2",
        title: "Normalize quotes & price buried exclusions (Bid Leveler MCP)",
        tool: "specialist:bid_leveler",
        args: { package_id: "PKG-26-01", budget_usd: budgetUsd },
        irreversible: false,
        depends_on: [],
      },
      {
        step_id: "step-3",
        title: "Evaluate delivery dates vs P6 milestones (Schedule Risk MCP)",
        tool: "specialist:schedule_risk",
        args: {
          package_id: "PKG-26-01",
          mode: "package",
          target_date: targetDate,
          reference_date: "2026-12-06",
        },
        irreversible: false,
        depends_on: [],
      },
      {
        step_id: "step-4",
        title: "Cross-check specialists, detect conflicts & select award candidate",
        tool: "tool:synthesize_procurement_award",
        args: { package_id: "PKG-26-01", budget_usd: budgetUsd, target_date: targetDate },
        irreversible: false,
        depends_on: ["step-1", "step-2", "step-3"],
      },
      {
        step_id: "step-5",
        title: "Issue Purchase Order to winning compliant vendor (Human Approval Required)",
        tool: "tool:issue_po",
        args: { package_id: "PKG-26-01" },
        irreversible: true,
        action_type: "ISSUE_PURCHASE_ORDER",
        depends_on: ["step-4"],
      },
      {
        step_id: "step-6",
        title: "Compile cited PM procurement & audit summary",
        tool: "tool:generate_pm_report",
        args: { topic: "equipment_procurement" },
        irreversible: false,
        depends_on: ["step-5"],
      },
    ],
  };

  return {
    plan,
    telemetry: {
      model: "deterministic-rule-planner-v1",
      latency_ms: Math.max(1, Date.now() - t0),
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
    },
  };
}

export async function planJob(goal: string): Promise<PlannerResult> {
  if (process.env.AMBER_PLANNER_MODE === "deterministic") {
    return buildDeterministicPlan(goal);
  }
  try {
    if (process.env.GEMINI_API_KEY) {
      const res = await tryGeminiPlan(goal, process.env.GEMINI_API_KEY);
      if (res) return res;
    }
    if (process.env.OPENAI_API_KEY) {
      const res = await tryOpenAIPlan(goal, process.env.OPENAI_API_KEY);
      if (res) return res;
    }
    if (process.env.OLLAMA_HOST) {
      const res = await tryOllamaPlan(goal, process.env.OLLAMA_HOST);
      if (res) return res;
    }
  } catch {
    // Fall back safely to deterministic planner on network/parse error
  }
  return buildDeterministicPlan(goal);
}
