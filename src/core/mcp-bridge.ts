import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSpecComplianceTools } from "../specialists/spec-compliance.ts";
import { registerBidLevelerTools } from "../specialists/bid-leveler.ts";
import { registerScheduleRiskTools } from "../specialists/schedule-risk.ts";
import { SpecialistEnvelopeSchema, type SpecialistEnvelope } from "./types.ts";

export class SpecialistMcpBridge {
  private clients = new Map<string, Client>();
  private cleanupFns: Array<() => Promise<void>> = [];
  private initialized = false;

  public async init(): Promise<void> {
    if (this.initialized) return;

    await this.mount("spec_compliance", "spec-compliance-mcp", registerSpecComplianceTools);
    await this.mount("bid_leveler", "bid-leveler-mcp", registerBidLevelerTools);
    await this.mount("schedule_risk", "schedule-risk-mcp", registerScheduleRiskTools);
    this.initialized = true;
  }

  private async mount(
    key: string,
    serverName: string,
    registerFn: (server: McpServer) => void
  ): Promise<void> {
    const server = new McpServer({ name: serverName, version: "1.0.0" });
    registerFn(server);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "amber-conductor-client", version: "1.0.0" });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    this.clients.set(key, client);
    this.cleanupFns.push(async () => {
      await client.close();
      await server.close();
    });
  }

  public async callSpecialist(
    specialistKey: "spec_compliance" | "bid_leveler" | "schedule_risk",
    toolName: string,
    args: Record<string, unknown>
  ): Promise<SpecialistEnvelope> {
    await this.init();
    const client = this.clients.get(specialistKey);
    if (!client) {
      throw new Error(`Unknown specialist MCP: ${specialistKey}`);
    }

    const response = await client.callTool({
      name: toolName,
      arguments: args,
    });

    const contentArr = response.content as Array<{ type: string; text?: string }>;
    const textPayload = contentArr.find((c) => c.type === "text")?.text;
    if (!textPayload) {
      throw new Error(`Specialist ${specialistKey}.${toolName} returned empty MCP content`);
    }
    return SpecialistEnvelopeSchema.parse(JSON.parse(textPayload));
  }

  public async close(): Promise<void> {
    for (const fn of this.cleanupFns) {
      await fn();
    }
    this.clients.clear();
    this.cleanupFns = [];
    this.initialized = false;
  }
}
