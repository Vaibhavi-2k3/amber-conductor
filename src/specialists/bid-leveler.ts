import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadProjectData, type VendorBid } from "../data/project-loader.ts";
import type { Citation, SpecialistEnvelope } from "../core/types.ts";

const EXCLUSION_ADDER_TABLE = [
  { pattern: /seismic/i, label: "Missing IBC SDC-D Seismic Bracing Kit", estimated_adder_usd: 22000 },
  { pattern: /fat|factory acceptance/i, label: "Excluded Witnessed FAT Testing", estimated_adder_usd: 14000 },
  { pattern: /freight|fob/i, label: "FOB Factory -> DDP Navi Mumbai Freight & Rigging", estimated_adder_usd: 34000 },
];

export function evaluateBidLeveling(input: {
  package_id: string;
  budget_usd: number;
  vendor_price_overrides?: Record<string, { revised_total_usd: number; fat_included?: boolean }>;
  custom_bids?: VendorBid[];
}): SpecialistEnvelope {
  const t0 = Date.now();
  const data = loadProjectData();
  const allBids = [...data.bids, ...(input.custom_bids ?? [])];
  const bids = allBids.filter((b) => b.package_id === input.package_id);
  const citations: Citation[] = [];

  if (bids.length === 0) {
    return {
      status: "needs_human_review",
      specialist: "bid_leveler_mcp",
      summary: `No vendor bids found for ${input.package_id}.`,
      data: { package_id: input.package_id, bids: [] },
      confidence: 0.2,
      needs_human_review: true,
      escalation_reason: `Missing bid records for ${input.package_id}.`,
      citations,
      telemetry: {
        model: "deterministic-bid-leveler-v1",
        latency_ms: Math.max(1, Date.now() - t0),
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost_usd: 0,
      },
    };
  }

  const overrides = input.vendor_price_overrides ?? {};
  const leveled = bids.map((bid) => {
    const override = overrides[bid.vendor_id];
    const adders: Array<{ clause: string; description: string; estimated_usd: number }> = [];

    for (const excl of bid.exclusions) {
      if (override?.fat_included && /fat|factory acceptance/i.test(excl.text)) {
        continue;
      }
      const matched = EXCLUSION_ADDER_TABLE.find((a) => a.pattern.test(excl.text));
      adders.push({
        clause: excl.clause,
        description: matched ? matched.label : excl.text,
        estimated_usd: matched ? matched.estimated_adder_usd : 15000,
      });
      citations.push({
        source: "data/project_alpha/bids/vendor_bids.json",
        location: `${bid.bid_id}:${excl.clause}`,
        excerpt: excl.text,
      });
    }

    citations.push({
      source: "data/project_alpha/bids/vendor_bids.json",
      location: `${bid.bid_id}:base_price_usd`,
      excerpt: `${bid.vendor_name} base quote $${bid.base_price_usd.toLocaleString("en-US")} (${bid.incoterms}), notes: ${bid.notes}`,
    });

    const adderSum = adders.reduce((acc, a) => acc + a.estimated_usd, 0);
    const leveledTotal = override ? override.revised_total_usd : bid.base_price_usd + adderSum;
    const withinBudget = leveledTotal <= input.budget_usd;

    return {
      bid_id: bid.bid_id,
      vendor_id: bid.vendor_id,
      vendor_name: bid.vendor_name,
      vendor_email: bid.vendor_email,
      base_price_usd: bid.base_price_usd,
      exclusion_count: bid.exclusions.length,
      normalized_adders: adders,
      leveled_total_usd: leveledTotal,
      confirmed_via_vendor_reply: Boolean(override),
      within_budget: withinBudget,
      budget_delta_usd: input.budget_usd - leveledTotal,
      commercial_risk_flags: [
        ...(bid.notes.toLowerCase().includes("surcharge") ? ["Copper escalation clause unhedged"] : []),
        ...(bid.incoterms.startsWith("FOB") ? ["Transit risk on owner (FOB Factory)"] : []),
      ],
    };
  });

  leveled.sort((a, b) => a.leveled_total_usd - b.leveled_total_usd);
  const lowestCommercial = leveled[0];

  return {
    status: "ok",
    specialist: "bid_leveler_mcp",
    summary: `Leveled ${leveled.length} bids against $${input.budget_usd.toLocaleString("en-US")} budget. Lowest true landed cost: ${lowestCommercial.vendor_name} ($${lowestCommercial.leveled_total_usd.toLocaleString("en-US")}).`,
    data: {
      package_id: input.package_id,
      budget_usd: input.budget_usd,
      lowest_leveled_vendor_id: lowestCommercial.vendor_id,
      lowest_leveled_vendor_name: lowestCommercial.vendor_name,
      ranked_bids: leveled,
    },
    confidence: 0.93,
    needs_human_review: false,
    escalation_reason: null,
    citations,
    telemetry: {
      model: "deterministic-bid-leveler-v1",
      latency_ms: Math.max(1, Date.now() - t0),
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
    },
  };
}

export function registerBidLevelerTools(server: McpServer): void {
  server.tool(
    "level_vendor_bids",
    "Normalize construction bids onto a common scope, surface hidden exclusions, calculate true landed cost, and rank vendors.",
    {
      package_id: z.string(),
      budget_usd: z.number().default(850000),
      vendor_price_overrides: z
        .record(
          z.object({
            revised_total_usd: z.number(),
            fat_included: z.boolean().optional(),
          })
        )
        .optional(),
      custom_bids: z.array(z.any()).optional(),
    },
    async (args) => {
      const result = evaluateBidLeveling(args);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    }
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = new McpServer({ name: "bid-leveler-mcp", version: "1.0.0" });
  registerBidLevelerTools(server);
  await server.connect(new StdioServerTransport());
}
