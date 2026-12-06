import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadProjectData, type VendorSubmittal } from "../data/project-loader.ts";
import type { Citation, SpecialistEnvelope } from "../core/types.ts";

export function evaluateSpecCompliance(input: {
  package_id: string;
  fat_confirmed_vendors?: string[];
  custom_submittals?: VendorSubmittal[];
}): SpecialistEnvelope {
  const t0 = Date.now();
  const data = loadProjectData();
  const allSubmittals = [...data.switchgearSubmittals, ...(input.custom_submittals ?? [])];
  const submittals = allSubmittals.filter((s) => s.package_id === input.package_id);
  const citations: Citation[] = [
    {
      source: "data/project_alpha/specs/div26_480v_switchgear_spec.md",
      location: "REQ-01..REQ-06",
      excerpt: "480Y/277V 4000A Copper Bus, min 100 kA SCCR, UL 1558, IBC SDC-D seismic, witnessed FAT, DDP Mumbai.",
    },
  ];

  if (submittals.length === 0) {
    return {
      status: "needs_human_review",
      specialist: "spec_compliance_mcp",
      summary: `No submittals found for package ${input.package_id}.`,
      data: { package_id: input.package_id, vendors: [] },
      confidence: 0.2,
      needs_human_review: true,
      escalation_reason: `Missing submittal documents for package ${input.package_id}; cannot guess compliance.`,
      citations,
      telemetry: {
        model: "deterministic-spec-rule-engine-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  const fatConfirmed = new Set(input.fat_confirmed_vendors ?? []);
  const vendorResults = submittals.map((sub) => {
    const mergedSpecs: Record<string, unknown> = {};
    for (const p of sub.pages) {
      Object.assign(mergedSpecs, p.specs);
      citations.push({
        source: "data/project_alpha/submittals/switchgear_submittals.json",
        location: `${sub.submittal_doc_id}:page_${p.page}`,
        excerpt: p.excerpt,
      });
    }

    const checks = [
      {
        req: "REQ-01 (4000A Copper Bus)",
        passed:
          mergedSpecs.main_bus_amps === 4000 &&
          String(mergedSpecs.bus_material ?? "").toLowerCase().includes("copper"),
        detail: `${mergedSpecs.main_bus_amps ?? "missing"}A / ${mergedSpecs.bus_material ?? "missing"}`,
      },
      {
        req: "REQ-02 (Min 100 kA SCCR)",
        passed: Number(mergedSpecs.sccr_ka ?? 0) >= 100,
        detail: `${mergedSpecs.sccr_ka ?? "missing"} kA SCCR (required >= 100 kA)`,
      },
      {
        req: "REQ-03 (UL 1558 Listed)",
        passed: String(mergedSpecs.ul_standard ?? "").includes("UL 1558"),
        detail: String(mergedSpecs.ul_standard ?? "missing"),
      },
      {
        req: "REQ-04 (Seismic SDC-D Kit)",
        passed: mergedSpecs.seismic_included === true,
        detail: mergedSpecs.seismic_included ? "Included" : "Excluded / optional",
      },
      {
        req: "REQ-05 (Witnessed FAT)",
        passed: mergedSpecs.witnessed_fat_included === true || fatConfirmed.has(sub.vendor_id),
        detail:
          mergedSpecs.witnessed_fat_included === true
            ? "Included in submittal"
            : fatConfirmed.has(sub.vendor_id)
              ? "Confirmed via vendor reply addendum"
              : "Excluded in base submittal (commercial adder required)",
      },
    ];

    const failedCritical = checks.filter(
      (c) => !c.passed && (c.req.includes("REQ-01") || c.req.includes("REQ-02") || c.req.includes("REQ-03"))
    );
    const failedCommercial = checks.filter(
      (c) => !c.passed && (c.req.includes("REQ-04") || c.req.includes("REQ-05"))
    );

    const verdict =
      failedCritical.length > 0
        ? "NON_COMPLIANT"
        : failedCommercial.length > 0
          ? "TECHNICALLY_COMPLIANT_PENDING_SCOPE"
          : "COMPLIANT";

    return {
      vendor_id: sub.vendor_id,
      vendor_name: sub.vendor_name,
      submittal_doc_id: sub.submittal_doc_id,
      verdict,
      checks,
      disqualifying_gaps: failedCritical.map((c) => `${c.req}: ${c.detail}`),
      commercial_clarifications: failedCommercial.map((c) => `${c.req}: ${c.detail}`),
    };
  });

  const compliantCount = vendorResults.filter((v) => v.verdict !== "NON_COMPLIANT").length;
  return {
    status: "ok",
    specialist: "spec_compliance_mcp",
    summary: `Checked ${vendorResults.length} submittals against Div 26 23 00: ${compliantCount} technically compliant, ${vendorResults.length - compliantCount} disqualified on SCCR/technical spec.`,
    data: {
      package_id: input.package_id,
      vendors: vendorResults,
    },
    confidence: 0.96,
    needs_human_review: false,
    escalation_reason: null,
    citations,
    telemetry: {
      model: "deterministic-spec-rule-engine-v1",
      latency_ms: Math.max(1, Date.now() - t0),
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
    },
  };
}

export function registerSpecComplianceTools(server: McpServer): void {
  server.tool(
    "check_spec_compliance",
    "Verify vendor equipment submittals line-by-line against CSI Division 26 project specifications with exact citations.",
    {
      package_id: z.string().describe("Procurement package ID, e.g. PKG-26-01"),
      fat_confirmed_vendors: z.array(z.string()).optional(),
      custom_submittals: z.array(z.any()).optional(),
    },
    async (args) => {
      const result = evaluateSpecCompliance(args);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    }
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = new McpServer({ name: "spec-compliance-mcp", version: "1.0.0" });
  registerSpecComplianceTools(server);
  await server.connect(new StdioServerTransport());
}
