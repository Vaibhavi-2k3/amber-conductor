import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
export const DEFAULT_DATA_DIR = path.join(PROJECT_ROOT, "data", "project_alpha");

export interface VendorBid {
  bid_id: string;
  package_id: string;
  vendor_id: string;
  vendor_name: string;
  vendor_email: string;
  submitted_date: string;
  base_price_usd: number;
  incoterms: string;
  quoted_lead_time_weeks: number;
  projected_delivery_date: string;
  line_items: Array<{ item: string; qty: number; price_usd: number }>;
  exclusions: Array<{ clause: string; text: string }>;
  notes: string;
}

export interface VendorSubmittal {
  submittal_doc_id: string;
  package_id: string;
  vendor_id: string;
  vendor_name: string;
  pages: Array<{
    page: number;
    section: string;
    specs: {
      voltage?: string;
      main_bus_amps?: number;
      bus_material?: string;
      sccr_ka?: number;
      ul_standard?: string;
      seismic_included?: boolean;
      witnessed_fat_included?: boolean;
      incoterms?: string;
    };
    excerpt: string;
  }>;
}

export interface SubmittalLogItem {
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
}

export interface P6Activity {
  activity_id: string;
  name: string;
  package_id: string;
  required_date: string;
  late_finish_date: string;
  total_float_days: number;
  is_critical: boolean;
}

export interface P6Schedule {
  project_id: string;
  project_name: string;
  reference_date: string;
  activities: P6Activity[];
}

export interface EmailMessage {
  email_id: string;
  date: string;
  from: string;
  subject: string;
  body: string;
}

export function loadProjectData(dataDir = DEFAULT_DATA_DIR) {
  const readJson = <T>(relPath: string): T =>
    JSON.parse(fs.readFileSync(path.join(dataDir, relPath), "utf8")) as T;

  return {
    specMarkdown: fs.readFileSync(
      path.join(dataDir, "specs", "div26_480v_switchgear_spec.md"),
      "utf8"
    ),
    bids: readJson<VendorBid[]>("bids/vendor_bids.json"),
    switchgearSubmittals: readJson<VendorSubmittal[]>("submittals/switchgear_submittals.json"),
    submittalLog: readJson<SubmittalLogItem[]>("submittals/submittal_log.json"),
    schedule: readJson<P6Schedule>("schedule/p6_milestones.json"),
    inbox: readJson<EmailMessage[]>("mailbox/inbox.json"),
    simulatedTimeline: readJson<
      Array<{
        day: number;
        event_type: string;
        source: string;
        summary: string;
        payload: Record<string, unknown>;
      }>
    >("events/simulated_timeline.json"),
  };
}
