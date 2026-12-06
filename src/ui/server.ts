import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AmberConductor } from "../core/conductor.ts";
import { loadProjectData, PROJECT_ROOT } from "../data/project-loader.ts";
import { AUTH_HTML } from "./auth-page.ts";

const DEFAULT_DB_PATH = process.env.AMBER_DB_PATH || path.join(PROJECT_ROOT, "var", "amber.sqlite");
const port = Number(process.env.PORT || 4100);

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Amber — Project Alpha Procurement & Ops</title>
  <style>
    :root {
      --bg: #f6f7f9;
      --surface: #ffffff;
      --surface-subtle: #fbfcfd;
      --border: #e3e7ee;
      --border-strong: #cdd4e0;
      --ink: #111827;
      --ink-2: #4b5563;
      --ink-3: #6b7280;
      --accent: #b45309;
      --accent-bg: #fffbeb;
      --accent-border: #fde68a;
      --ok: #047857;
      --ok-bg: #ecfdf5;
      --ok-border: #a7f3d0;
      --bad: #b91c1c;
      --bad-bg: #fef2f2;
      --bad-border: #fecaca;
      --info: #1d4ed8;
      --info-bg: #eff6ff;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 13.5px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    .topbar {
      height: 52px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 0 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 600;
      font-size: 14px;
      letter-spacing: -0.01em;
    }
    .brand-mark {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      background: var(--ink);
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      display: grid;
      place-items: center;
    }
    .divider-v { width: 1px; height: 16px; background: var(--border); }
    .project-ctx { color: var(--ink-3); font-weight: 400; font-size: 12.5px; }
    .topbar-actions { display: flex; align-items: center; gap: 8px; }

    .layout {
      max-width: 1400px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 300px 1fr;
      min-height: calc(100vh - 52px);
    }
    @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } }

    .rail {
      background: var(--surface);
      border-right: 1px solid var(--border);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .rail-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-3);
      margin-bottom: 8px;
    }

    .btn {
      font-family: var(--sans);
      font-size: 12.5px;
      font-weight: 500;
      border-radius: 6px;
      padding: 6px 11px;
      cursor: pointer;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--ink);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .btn:hover { background: var(--bg); }
    .btn-primary {
      background: var(--ink);
      color: #fff;
      border-color: var(--ink);
    }
    .btn-primary:hover { background: #1f2937; }
    .btn-approve {
      background: var(--ok);
      color: #fff;
      border-color: var(--ok);
    }
    .btn-approve:hover { background: #065f46; }
    .btn-reject {
      background: var(--surface);
      color: var(--bad);
      border-color: var(--bad-border);
    }
    .btn-reject:hover { background: var(--bad-bg); }
    .select-input {
      font-family: var(--sans);
      font-size: 12.5px;
      font-weight: 500;
      border-radius: 6px;
      padding: 6px 10px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--ink);
      cursor: pointer;
    }
    .select-input:focus { outline: none; border-color: var(--ink); }

    .preset-list { display: flex; flex-direction: column; gap: 6px; }
    .preset-item {
      width: 100%;
      text-align: left;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 9px 10px;
      cursor: pointer;
      transition: border-color 0.12s ease, background 0.12s ease;
    }
    .preset-item:hover { border-color: var(--ink-2); background: var(--surface); }
    .preset-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px; }
    .preset-title { font-weight: 600; font-size: 12.5px; color: var(--ink); }
    .preset-tag { font-family: var(--mono); font-size: 10.5px; color: var(--ink-3); }
    .preset-desc { font-size: 11.5px; color: var(--ink-3); line-height: 1.35; }

    textarea {
      width: 100%;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      padding: 8px 10px;
      font-family: var(--sans);
      font-size: 12.5px;
      color: var(--ink);
      background: var(--surface);
      resize: vertical;
    }
    textarea:focus { outline: none; border-color: var(--ink); }

    .job-list { display: flex; flex-direction: column; gap: 4px; }
    .job-row {
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid transparent;
      cursor: pointer;
    }
    .job-row:hover { background: var(--bg); }
    .job-row.active {
      background: var(--bg);
      border-color: var(--border-strong);
    }
    .job-row-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
    .job-id { font-family: var(--mono); font-size: 11.5px; font-weight: 600; color: var(--ink); }
    .job-snippet { font-size: 11.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }

    .workspace { padding: 20px 26px; min-width: 0; }

    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      margin-bottom: 16px;
    }
    .panel-head {
      padding: 11px 16px;
      border-bottom: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-2);
    }
    .panel-body { padding: 14px 16px; }

    .job-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .job-goal { font-size: 17px; font-weight: 600; letter-spacing: -0.015em; margin: 4px 0 0; color: var(--ink); }
    .meta-strip {
      display: flex;
      align-items: center;
      gap: 12px;
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--ink-3);
    }

    .status-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid transparent;
      white-space: nowrap;
    }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .st-wait { color: var(--accent); background: var(--accent-bg); border-color: var(--accent-border); }
    .st-ok { color: var(--ok); background: var(--ok-bg); border-color: var(--ok-border); }
    .st-bad { color: var(--bad); background: var(--bad-bg); border-color: var(--bad-border); }
    .st-info { color: var(--info); background: var(--info-bg); border-color: #bfdbfe; }

    .gate-bar {
      background: var(--accent-bg);
      border: 1px solid var(--accent-border);
      border-left: 3px solid var(--accent);
      border-radius: 7px;
      padding: 12px 14px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }
    .conflict-bar {
      background: var(--bad-bg);
      border: 1px solid var(--bad-border);
      border-left: 3px solid var(--bad);
      border-radius: 7px;
      padding: 11px 14px;
      margin-bottom: 16px;
      font-size: 12.5px;
    }

    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { padding: 9px 12px; border-bottom: 1px solid var(--border); text-align: left; }
    th {
      font-size: 11px;
      font-weight: 600;
      color: var(--ink-3);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: var(--surface-subtle);
    }
    tr:last-child td { border-bottom: none; }
    .num { text-align: right; font-family: var(--mono); font-variant-numeric: tabular-nums; }
    tr.row-win { background: #f3faf7; }

    .tabs {
      display: flex;
      gap: 18px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 14px;
    }
    .tab-btn {
      background: none;
      border: none;
      border-bottom: 2px solid transparent;
      padding: 8px 2px;
      font-size: 13px;
      font-weight: 500;
      color: var(--ink-3);
      cursor: pointer;
    }
    .tab-btn.active { color: var(--ink); border-bottom-color: var(--ink); }

    .step-row {
      padding: 11px 0;
      border-bottom: 1px solid var(--border);
    }
    .step-row:last-child { border-bottom: none; }
    .step-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .step-title { font-weight: 600; font-size: 13px; color: var(--ink); }
    .step-sub { font-size: 12px; color: var(--ink-2); margin-top: 3px; }
    .cite {
      display: inline-block;
      font-family: var(--mono);
      font-size: 11px;
      color: var(--ink-2);
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 1px 6px;
      margin: 5px 5px 0 0;
    }
    details summary {
      cursor: pointer;
      font-size: 11.5px;
      color: var(--ink-3);
      margin-top: 6px;
      user-select: none;
    }
    pre {
      margin: 6px 0 0;
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 10px;
      font-family: var(--mono);
      font-size: 11px;
      color: #334155;
      overflow: auto;
      max-height: 220px;
    }

    .empty {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 40px 24px;
      text-align: center;
      max-width: 620px;
      margin: 28px auto;
    }
    .toast {
      position: fixed;
      bottom: 16px;
      right: 20px;
      background: var(--ink);
      color: #fff;
      padding: 8px 13px;
      border-radius: 6px;
      font-size: 12.5px;
      display: none;
      z-index: 50;
      box-shadow: 0 6px 18px rgba(0,0,0,0.16);
    }

    .vendor-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
      padding: 14px 16px;
    }
    .vendor-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vendor-card.win {
      border-color: var(--ok);
      box-shadow: 0 0 0 1px var(--ok);
      background: #fbfefd;
    }
    .vendor-card.disq {
      background: var(--surface-subtle);
    }
    .vc-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
    }
    .vc-name { font-size: 14px; font-weight: 600; color: var(--ink); }
    .vc-email { font-size: 11.5px; color: var(--ink-3); font-family: var(--mono); }
    .price-box {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 9px 10px;
      font-size: 12px;
    }
    .price-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 0;
    }
    .price-total {
      border-top: 1px solid var(--border);
      margin-top: 5px;
      padding-top: 6px;
      font-weight: 600;
      font-size: 13px;
      color: var(--ink);
    }
    .chk-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .chk-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .chk-pass { color: var(--ok); font-weight: 600; font-size: 11px; }
    .chk-fail { color: var(--bad); font-weight: 600; font-size: 11px; }
    .seg-group {
      display: inline-flex;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 5px;
      padding: 2px;
      gap: 2px;
    }
    .seg-btn {
      border: none;
      background: transparent;
      color: var(--ink-3);
      font-size: 11.5px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 4px;
      cursor: pointer;
    }
    .seg-btn.active {
      background: var(--surface);
      color: var(--ink);
      box-shadow: 0 1px 2px rgba(0,0,0,0.06);
    }
    .form-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    @media (max-width: 720px) { .form-grid { grid-template-columns: 1fr; } }
    .field-label {
      display: block;
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-2);
      margin-bottom: 4px;
    }
    .input-ctrl {
      width: 100%;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 13px;
      font-family: var(--sans);
      color: var(--ink);
      background: var(--surface);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">A</div>
      <span>Amber Conductor</span>
      <span class="divider-v"></span>
      <span class="project-ctx">Project Alpha · 40MW Data Center Hall B</span>
    </div>
    <div class="topbar-actions">
      <select id="currencySelect" class="select-input" onchange="changeCurrency(this.value)" aria-label="Display currency">
        <option value="USD">USD ($) · United States</option>
        <option value="INR">INR (₹) · India</option>
        <option value="EUR">EUR (€) · Eurozone</option>
        <option value="GBP">GBP (£) · United Kingdom</option>
        <option value="AED">AED · UAE</option>
        <option value="SGD">SGD (S$) · Singapore</option>
        <option value="JPY">JPY (¥) · Japan</option>
        <option value="AUD">AUD (A$) · Australia</option>
        <option value="CAD">CAD (C$) · Canada</option>
        <option value="SAR">SAR · Saudi Arabia</option>
      </select>
      <button id="btnRestart" class="btn" onclick="simulateRestart()" title="Close SQLite handle and re-hydrate active job">Simulate Restart</button>
      <button id="btnReset" class="btn" onclick="resetDemo()">Reset</button>
      <span class="divider-v"></span>
      <span id="userBadge" style="font-size:12px;color:var(--ink-2);font-weight:500;"></span>
      <button class="btn" onclick="logout()">Sign Out</button>
    </div>
  </header>

  <div class="layout">
    <aside class="rail">
      <div>
        <div class="rail-label">Workflows</div>
        <div class="preset-list">
          <button class="preset-item" onclick="launchPreset('switchgear')">
            <div class="preset-top">
              <span class="preset-title">480V Switchgear Award</span>
              <span class="preset-tag">PKG-26-01</span>
            </div>
            <div class="preset-desc">Level 3 bids, verify 100kA SCCR spec, check P6 delivery, gate PO.</div>
          </button>
          <button class="preset-item" onclick="launchPreset('submittals')">
            <div class="preset-top">
              <span class="preset-title">Late Submittal Chaser</span>
              <span class="preset-tag">SUB-LOG</span>
            </div>
            <div class="preset-desc">Find submittals &gt;7d overdue, score float risk, draft emails.</div>
          </button>
          <button class="preset-item" onclick="launchPreset('audit')">
            <div class="preset-top">
              <span class="preset-title">Commercial Risk Audit</span>
              <span class="preset-tag">AD-HOC</span>
            </div>
            <div class="preset-desc">Audit copper surcharge &amp; FOB freight terms across open bids.</div>
          </button>
        </div>
      </div>

      <div>
        <div class="rail-label">Custom Instruction</div>
        <textarea id="goal" rows="3" placeholder="Assign any procurement or schedule job..."></textarea>
        <div style="margin-top:8px;display:flex;justify-content:flex-end;">
          <button class="btn btn-primary" onclick="submitGoal()">Run Job</button>
        </div>
      </div>

      <div>
        <div class="rail-label">Simulate Multi-Day Events</div>
        <div id="eventButtons" class="preset-desc">Select a job to inject incoming vendor replies or outages.</div>
      </div>

      <div>
        <div class="rail-label">Job Ledger (SQLite)</div>
        <div id="jobsList" class="preset-desc">No jobs recorded yet.</div>
      </div>
    </aside>

    <main class="workspace" id="detailPane">
      <div class="empty">
        <div style="font-size:15px;font-weight:600;margin-bottom:6px;">Ready for assignment</div>
        <div style="color:var(--ink-2);font-size:13px;margin-bottom:16px;">
          Choose a workflow from the left rail or enter a plain-English instruction. Amber plans the execution graph, invokes specialist MCP servers, detects disagreements, and pauses before irreversible actions.
        </div>
        <button class="btn btn-primary" onclick="launchPreset('switchgear')">Run 480V Switchgear Procurement</button>
      </div>
    </main>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let activeJobId = null;
    let activeTab = 'overview';
    let vendorViewMode = 'cards';
    let currentUser = null;
    let activeCurrency = localStorage.getItem('amber_currency') || 'USD';

    const CURRENCIES = {
      USD: { code: 'USD', locale: 'en-US', rate: 1, decimals: 0, costDecimals: 4, label: 'United States' },
      INR: { code: 'INR', locale: 'en-IN', rate: 85.5, decimals: 0, costDecimals: 2, label: 'India' },
      EUR: { code: 'EUR', locale: 'en-IE', rate: 0.95, decimals: 0, costDecimals: 4, label: 'Eurozone' },
      GBP: { code: 'GBP', locale: 'en-GB', rate: 0.79, decimals: 0, costDecimals: 4, label: 'United Kingdom' },
      AED: { code: 'AED', locale: 'en-AE', rate: 3.6725, decimals: 0, costDecimals: 3, label: 'UAE' },
      SGD: { code: 'SGD', locale: 'en-SG', rate: 1.34, decimals: 0, costDecimals: 4, label: 'Singapore' },
      JPY: { code: 'JPY', locale: 'ja-JP', rate: 150, decimals: 0, costDecimals: 2, label: 'Japan' },
      AUD: { code: 'AUD', locale: 'en-AU', rate: 1.56, decimals: 0, costDecimals: 4, label: 'Australia' },
      CAD: { code: 'CAD', locale: 'en-CA', rate: 1.41, decimals: 0, costDecimals: 4, label: 'Canada' },
      SAR: { code: 'SAR', locale: 'en-SA', rate: 3.75, decimals: 0, costDecimals: 3, label: 'Saudi Arabia' }
    };

    if (!CURRENCIES[activeCurrency]) activeCurrency = 'USD';
    document.getElementById('currencySelect').value = activeCurrency;

    function fmtUsd(usdAmount, isMicroCost = false) {
      const cfg = CURRENCIES[activeCurrency] || CURRENCIES.USD;
      const converted = Number(usdAmount || 0) * cfg.rate;
      const dec = isMicroCost ? cfg.costDecimals : cfg.decimals;
      return new Intl.NumberFormat(cfg.locale, {
        style: 'currency',
        currency: cfg.code,
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
      }).format(converted);
    }

    function convertInlineUsd(text) {
      if (!text || activeCurrency === 'USD') return String(text || '');
      return String(text).replace(/\\$([\\d,]+(?:\\.\\d+)?)(k|K)?/g, (_, numStr, suffix) => {
        const raw = Number(numStr.replace(/,/g, '')) * (suffix ? 1000 : 1);
        return Number.isFinite(raw) ? fmtUsd(raw, false) : _;
      });
    }

    function changeCurrency(code) {
      activeCurrency = CURRENCIES[code] ? code : 'USD';
      localStorage.setItem('amber_currency', activeCurrency);
      if (activeJobId) loadDetail(activeJobId);
      notify('Currency switched to ' + activeCurrency);
    }

    const PRESETS = {
      switchgear: 'Get the 480 V switchgear package for Project Alpha ordered by 2027-03-15 within budget $850,000',
      submittals: 'Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk',
      audit: 'Audit vendor bids for copper surcharge or FOB freight risks and send clarification emails to affected vendors'
    };

    function notify(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.style.display = 'block';
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2800);
    }

    function escapeHtml(str) {
      return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }

    function statusClass(status) {
      if (['COMPLETED','EXECUTED','COMPLIANT','ON_TRACK','RESOLVED'].includes(status)) return 'st-ok';
      if (['WAITING_HUMAN','PENDING_APPROVAL'].includes(status)) return 'st-wait';
      if (['FAILED','NON_COMPLIANT','CRITICAL_SLIP','CRITICAL_SCHEDULE_RISK','REJECTED'].includes(status)) return 'st-bad';
      return 'st-info';
    }

    function statusLabel(status) {
      const map = {
        WAITING_HUMAN: 'Needs Approval',
        PENDING_APPROVAL: 'Pending Approval',
        COMPLETED: 'Completed',
        EXECUTED: 'Executed',
        NON_COMPLIANT: 'Non-Compliant',
        TECHNICALLY_COMPLIANT_PENDING_SCOPE: 'Spec OK · FAT Optional',
        COMPLIANT: 'Compliant',
        CRITICAL_SLIP: 'Schedule Slip',
        ON_TRACK: 'On Track',
        CRITICAL_SCHEDULE_RISK: 'Critical Risk',
        MODERATE_RISK: 'Moderate Risk',
        RESOLVED: 'Resolved',
        FAILED: 'Failed',
        REJECTED: 'Rejected',
        RUNNING: 'Running'
      };
      return map[status] || status;
    }

    async function api(path, opts) {
      const res = await fetch(path, opts);
      if (res.status === 401) {
        window.location.href = '/';
        throw new Error('Authentication required');
      }
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Request failed');
        throw new Error(data.error || 'Request failed');
      }
      return data;
    }

    async function loadCurrentUser() {
      try {
        const user = await api('/api/auth/me');
        currentUser = user;
        document.getElementById('userBadge').textContent = user.name + ' (' + user.role.toUpperCase() + ')';
        if (user.role === 'vendor') {
          activeTab = 'vendor';
          document.getElementById('btnRestart').style.display = 'none';
          document.getElementById('btnReset').style.display = 'none';
        }
      } catch {
        // Redirect handled in api()
      }
    }

    async function logout() {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.href = '/';
    }

    async function launchPreset(kind) {
      document.getElementById('goal').value = PRESETS[kind];
      await submitGoal(PRESETS[kind]);
    }

    async function submitGoal(overrideGoal) {
      const goal = (overrideGoal || document.getElementById('goal').value || '').trim();
      if (!goal) return notify('Enter a job instruction first.');
      const snap = await api('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal })
      });
      activeJobId = snap.job.id;
      activeTab = 'overview';
      notify(activeJobId + ' · ' + statusLabel(snap.job.status));
      await refreshJobs();
    }

    async function refreshJobs() {
      const jobs = await api('/api/jobs');
      const container = document.getElementById('jobsList');
      if (!jobs.length) {
        container.innerHTML = '<div class="preset-desc">No jobs recorded yet.</div>';
        return;
      }
      if (!activeJobId || !jobs.some(j => j.id === activeJobId)) {
        activeJobId = jobs[0].id;
      }
      container.innerHTML = '<div class="job-list">' + jobs.map(j => \`
        <div class="job-row \${j.id === activeJobId ? 'active' : ''}" onclick="selectJob('\${j.id}')">
          <div class="job-row-top">
            <span class="job-id">\${j.id}</span>
            <span class="status-tag \${statusClass(j.status)}"><span class="dot"></span>\${statusLabel(j.status)}</span>
          </div>
          <div class="job-snippet">\${escapeHtml(j.goal)}</div>
        </div>
      \`).join('') + '</div>';
      if (activeJobId) await loadDetail(activeJobId);
    }

    async function selectJob(id) {
      activeJobId = id;
      await refreshJobs();
    }

    async function approve(key, decision) {
      await api(\`/api/jobs/\${activeJobId}/approve\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotency_key: key, decision })
      });
      notify(decision === 'APPROVED' ? 'Approved and executed' : 'Action rejected');
      await refreshJobs();
    }

    async function pushTimelineEvent(idx) {
      if (!activeJobId) return notify('Run a job first.');
      await api(\`/api/jobs/\${activeJobId}/timeline-event\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index: idx })
      });
      notify('External event applied');
      await refreshJobs();
    }

    async function simulateRestart() {
      await api('/api/simulate-restart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job_id: activeJobId })
      });
      notify('Process restarted from SQLite WAL');
      await refreshJobs();
    }

    async function resetDemo() {
      await api('/api/reset', { method: 'POST' });
      activeJobId = null;
      document.getElementById('eventButtons').innerHTML = '<span class="preset-desc">Select a job to inject incoming vendor replies or outages.</span>';
      document.getElementById('detailPane').innerHTML = \`
        <div class="empty">
          <div style="font-size:15px;font-weight:600;margin-bottom:6px;">Workspace cleared</div>
          <div style="color:var(--ink-2);font-size:13px;margin-bottom:16px;">Pick a workflow from the left rail to run a fresh scenario.</div>
          <button class="btn btn-primary" onclick="launchPreset('switchgear')">Run 480V Switchgear Procurement</button>
        </div>\`;
      notify('Workspace reset');
      await refreshJobs();
    }

    function renderEventButtons(job) {
      const box = document.getElementById('eventButtons');
      if (!job) return;
      if (job.job_type === 'submittal_operations') {
        box.innerHTML = \`
          <div class="preset-list">
            <button class="preset-item" onclick="pushTimelineEvent(2)">
              <div class="preset-top">
                <span class="preset-title">SafeFlow Submittal Reply</span>
                <span class="preset-tag">DAY +5</span>
              </div>
              <div class="preset-desc">Uploads SUB-21-004 Rev 2 cutsheet and refreshes float risk.</div>
            </button>
          </div>\`;
      } else {
        box.innerHTML = \`
          <div class="preset-list">
            <button class="preset-item" onclick="pushTimelineEvent(0)">
              <div class="preset-top">
                <span class="preset-title">VoltGrid FAT Confirmation</span>
                <span class="preset-tag">DAY +2</span>
              </div>
              <div class="preset-desc">Confirms \${fmtUsd(832000)} DDP + FAT included; re-runs spec &amp; bid check.</div>
            </button>
            <button class="preset-item" onclick="pushTimelineEvent(1)">
              <div class="preset-top">
                <span class="preset-title">Arm ERP 503 Outage</span>
                <span class="preset-tag">DAY +4</span>
              </div>
              <div class="preset-desc">Forces a transient 503 failure on next PO send to test retry.</div>
            </button>
          </div>\`;
      }
    }

    function setVendorView(mode) {
      vendorViewMode = mode;
      if (activeJobId) loadDetail(activeJobId);
    }

    function renderDecisionSummary(snap) {
      const stepOutputs = snap.steps.map(s => ({ step: s, out: s.output_json ? JSON.parse(s.output_json) : null }));
      const spec = stepOutputs.find(x => x.step.tool === 'specialist:spec_compliance')?.out;
      const bid = stepOutputs.find(x => x.step.tool === 'specialist:bid_leveler')?.out;
      const sched = stepOutputs.find(x => x.step.tool === 'specialist:schedule_risk' && x.out?.data?.mode === 'package')?.out;
      const synth = stepOutputs.find(x => x.step.tool === 'tool:synthesize_procurement_award')?.out;
      const schedSub = stepOutputs.find(x => x.step.tool === 'specialist:schedule_risk' && x.out?.data?.mode === 'submittals')?.out;
      const research = stepOutputs.find(x => x.step.tool === 'tool:inspect_project_workspace')?.out;

      if (synth?.data?.vendor_matrix) {
        const conflicts = synth.data.conflicts_detected || [];
        const winner = synth.data.recommended_vendor;
        const rankedBids = bid?.data?.ranked_bids || [];
        const specVendors = spec?.data?.vendors || [];
        const schedVendors = sched?.data?.vendors || [];
        const budgetUsd = bid?.data?.budget_usd || 850000;

        const cardsHtml = synth.data.vendor_matrix.map(v => {
          const isWin = winner && winner.vendor_id === v.vendor_id;
          const bInfo = rankedBids.find(x => x.vendor_id === v.vendor_id) || {};
          const sInfo = specVendors.find(x => x.vendor_id === v.vendor_id) || {};
          const tInfo = schedVendors.find(x => x.vendor_id === v.vendor_id) || {};
          const adders = bInfo.normalized_adders || [];
          const checks = sInfo.checks || [];
          const delta = budgetUsd - Number(v.leveled_total_usd || 0);
          const verdictLabel = isWin
            ? 'Recommended'
            : v.spec_verdict === 'NON_COMPLIANT'
              ? 'Failed Safety Spec'
              : v.schedule_risk === 'CRITICAL_SLIP'
                ? 'Misses Deadline'
                : 'Excluded';
          const verdictCls = isWin ? 'st-ok' : 'st-bad';

          return \`
            <div class="vendor-card \${isWin ? 'win' : 'disq'}">
              <div class="vc-head">
                <div>
                  <div class="vc-name">\${escapeHtml(v.vendor_name)}</div>
                  <div class="vc-email">\${escapeHtml(v.vendor_email || bInfo.vendor_email || '')}</div>
                </div>
                <span class="status-tag \${verdictCls}"><span class="dot"></span>\${verdictLabel}</span>
              </div>

              <div class="price-box">
                <div class="price-row">
                  <span style="color:var(--ink-2);">Base Quote</span>
                  <span class="num">\${fmtUsd(v.base_price_usd)}</span>
                </div>
                \${adders.length ? adders.map(a => \`
                  <div class="price-row" style="color:var(--accent);">
                    <span>+ \${escapeHtml(a.description)}</span>
                    <span class="num">+\${fmtUsd(a.estimated_usd)}</span>
                  </div>
                \`).join('') : '<div class="price-row" style="color:var(--ink-3);"><span>Hidden exclusions</span><span>None</span></div>'}
                <div class="price-row price-total">
                  <span>True Total Cost</span>
                  <span class="num">\${fmtUsd(v.leveled_total_usd)}</span>
                </div>
                <div style="font-size:11px;margin-top:4px;color:\${delta >= 0 ? 'var(--ok)' : 'var(--bad)'};">
                  \${delta >= 0 ? fmtUsd(delta) + ' under ' + fmtUsd(budgetUsd) + ' budget' : fmtUsd(Math.abs(delta)) + ' over budget'}
                </div>
              </div>

              <div class="chk-list">
                \${checks.map(c => \`
                  <div class="chk-item">
                    <span style="color:var(--ink-2);">\${escapeHtml(c.req.replace(/^REQ-\\d+\\s*/, ''))}</span>
                    <span class="\${c.passed ? 'chk-pass' : 'chk-fail'}">\${c.passed ? 'PASS' : 'FAIL'}</span>
                  </div>
                \`).join('')}
                <div class="chk-item">
                  <span style="color:var(--ink-2);">Delivery (\${v.projected_delivery_date})</span>
                  <span class="\${tInfo.on_time_p50 ? 'chk-pass' : 'chk-fail'}">\${tInfo.days_before_target >= 0 ? tInfo.days_before_target + 'd early' : Math.abs(tInfo.days_before_target || 0) + 'd late'}</span>
                </div>
              </div>

              \${!isWin && (sInfo.disqualifying_gaps?.length || tInfo.mitigation) ? \`
                <div style="font-size:11.5px;color:var(--bad);border-top:1px solid var(--border);padding-top:7px;">
                  \${escapeHtml((sInfo.disqualifying_gaps && sInfo.disqualifying_gaps[0]) || tInfo.mitigation || '')}
                </div>
              \` : \`
                <div style="font-size:11.5px;color:var(--ok);border-top:1px solid var(--border);padding-top:7px;">
                  Meets 100 kA SCCR, budget cap, and site delivery milestone.
                </div>
              \`}
            </div>
          \`;
        }).join('');

        const tableHtml = \`
          <div style="overflow-x:auto;">
            <table>
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th class="num">Base Bid (\${activeCurrency})</th>
                  <th class="num">Leveled Cost (\${activeCurrency})</th>
                  <th>Spec Compliance</th>
                  <th>Delivery (P50)</th>
                  <th>Recommendation</th>
                </tr>
              </thead>
              <tbody>
                \${synth.data.vendor_matrix.map(v => \`
                  <tr class="\${winner && winner.vendor_id === v.vendor_id ? 'row-win' : ''}">
                    <td><strong>\${escapeHtml(v.vendor_name)}</strong></td>
                    <td class="num">\${fmtUsd(v.base_price_usd)}</td>
                    <td class="num"><strong>\${fmtUsd(v.leveled_total_usd)}</strong></td>
                    <td><span class="status-tag \${statusClass(v.spec_verdict)}">\${statusLabel(v.spec_verdict)}</span></td>
                    <td><span style="font-family:var(--mono);font-size:12px;">\${v.projected_delivery_date}</span> · <span style="color:var(--ink-3);">\${statusLabel(v.schedule_risk)}</span></td>
                    <td>\${winner && winner.vendor_id === v.vendor_id ? '<span class="status-tag st-ok">Recommended</span>' : '<span style="color:var(--ink-3);">Excluded</span>'}</td>
                  </tr>
                \`).join('')}
              </tbody>
            </table>
          </div>
        \`;

        return \`
          \${conflicts.length ? \`
            <div class="conflict-bar">
              <strong style="color:var(--bad);">Why the lowest quote was not picked</strong>
              <ul style="margin:5px 0 0;padding-left:18px;color:var(--ink);">
                \${conflicts.map(c => '<li>' + escapeHtml(convertInlineUsd(c)) + '</li>').join('')}
              </ul>
            </div>
          \` : ''}
          \${!winner && synth.data.closest_over_budget ? \`
            <div class="gate-bar">
              <div>
                <div style="font-weight:600;color:var(--ink);">Budget Escalation: No Vendor Under Cap</div>
                <div style="font-size:12px;color:var(--ink-2);margin-top:2px;">\${escapeHtml(convertInlineUsd(synth.summary))}</div>
              </div>
              <span class="status-tag st-bad">Over Budget</span>
            </div>
          \` : ''}
          <div class="panel">
            <div class="panel-head">
              <span>Vendor Comparison · \${synth.data.package_id}</span>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <span style="font-family:var(--mono);font-weight:400;">
                  \${activeCurrency !== 'USD' ? '1 USD = ' + CURRENCIES[activeCurrency].rate + ' ' + activeCurrency + ' · ' : ''}Confidence \${Math.round((synth.confidence || 0) * 100)}%
                </span>
                <a class="btn" style="text-decoration:none;padding:3px 9px;font-size:11.5px;" href="/api/jobs/\${snap.job.id}/export/bid-sheet.csv">Download Bid CSV</a>
                <a class="btn" style="text-decoration:none;padding:3px 9px;font-size:11.5px;" href="/api/jobs/\${snap.job.id}/export/po.txt">Download PO Memo</a>
                <div class="seg-group">
                  <button class="seg-btn \${vendorViewMode === 'cards' ? 'active' : ''}" onclick="setVendorView('cards')">Cards</button>
                  <button class="seg-btn \${vendorViewMode === 'table' ? 'active' : ''}" onclick="setVendorView('table')">Table</button>
                </div>
              </div>
            </div>
            \${vendorViewMode === 'cards' ? '<div class="vendor-grid">' + cardsHtml + '</div>' : tableHtml}
          </div>
        \`;
      }

      if (schedSub?.data?.submittals) {
        return \`
          <div class="panel">
            <div class="panel-head">
              <span>Submittal Schedule Risk · P6 Critical Path</span>
              <a class="btn" style="text-decoration:none;padding:3px 9px;font-size:11.5px;" href="/api/jobs/\${snap.job.id}/export/submittals.csv">Download Tracker CSV</a>
            </div>
            <div style="overflow-x:auto;">
              <table>
                <thead>
                  <tr><th>ID</th><th>Submittal</th><th>Vendor</th><th class="num">Days Late</th><th class="num">Float</th><th>Risk</th></tr>
                </thead>
                <tbody>
                  \${schedSub.data.submittals.map(s => \`
                    <tr>
                      <td style="font-family:var(--mono);">\${s.submittal_id}</td>
                      <td>\${escapeHtml(s.title)}</td>
                      <td>\${escapeHtml(s.vendor_name)}</td>
                      <td class="num">\${s.days_late}d</td>
                      <td class="num">\${s.linked_activity ? s.linked_activity.total_float_days + 'd' : '—'}</td>
                      <td><span class="status-tag \${statusClass(s.risk_tier)}">\${statusLabel(s.risk_tier)}</span></td>
                    </tr>
                  \`).join('')}
                </tbody>
              </table>
            </div>
          </div>
        \`;
      }

      if (research?.data?.matches) {
        return \`
          <div class="panel">
            <div class="panel-head"><span>Workspace Findings (\${research.data.matches.length} cited records)</span></div>
            <div class="panel-body">
              \${research.data.matches.map(m => \`
                <div class="step-row">
                  <div style="font-family:var(--mono);font-size:11px;color:var(--ink-3);">\${escapeHtml(m.source)} · \${escapeHtml(m.location)}</div>
                  <div style="margin-top:3px;">\${escapeHtml(m.excerpt)}</div>
                </div>
              \`).join('')}
            </div>
          </div>
        \`;
      }

      return '';
    }

    function renderVendorPortal(snap) {
      const isSubmittalJob = snap.job.job_type === 'submittal_operations';
      if (isSubmittalJob) {
        return \`
          <div class="panel">
            <div class="panel-head"><span>Vendor Submittal Upload</span><span style="font-family:var(--mono);font-weight:400;">SUB-LOG</span></div>
            <div class="panel-body">
              <p style="margin:0 0 12px;color:var(--ink-2);font-size:13px;">Submit a revised engineering cutsheet or calculation package for Project Alpha. Amber updates the submittal log and re-evaluates P6 critical-path float immediately.</p>
              <form onsubmit="submitVendorForm(event, 'submittal')">
                <div class="form-grid">
                  <div>
                    <label class="field-label" for="vpSubId">Submittal Package</label>
                    <select id="vpSubId" class="input-ctrl">
                      <option value="SUB-21-004">SUB-21-004 · Pre-Action Sprinkler Valve (SafeFlow)</option>
                      <option value="SUB-23-009">SUB-23-009 · CRAH Cooling Units Shop Drawings (ThermoCool)</option>
                      <option value="SUB-26-014">SUB-26-014 · UPS Battery Rack Seismic Calcs (VoltGrid)</option>
                    </select>
                  </div>
                  <div>
                    <label class="field-label" for="vpSubStatus">Submission Status</label>
                    <select id="vpSubStatus" class="input-ctrl">
                      <option value="SUBMITTED_FOR_REVIEW">Submitted for Review (Rev 2)</option>
                      <option value="APPROVED">Approved by EOR</option>
                    </select>
                  </div>
                </div>
                <div style="margin-top:12px;">
                  <label class="field-label" for="vpSubNote">Vendor Note / Transmittal Reference</label>
                  <input id="vpSubNote" class="input-ctrl" type="text" required value="Uploaded signed Rev 2 cutsheet and mounting details." />
                </div>
                <div style="margin-top:14px;display:flex;justify-content:flex-end;">
                  <button class="btn btn-primary" type="submit">Submit Document Update</button>
                </div>
              </form>
            </div>
          </div>
        \`;
      }

      return \`
        <div class="panel">
          <div class="panel-head"><span>Supplier Quote &amp; Scope Response</span><span style="font-family:var(--mono);font-weight:400;">PKG-26-01</span></div>
          <div class="panel-body">
            <p style="margin:0 0 12px;color:var(--ink-2);font-size:13px;">Submit an updated commercial offer or confirm Witnessed FAT testing for 480V Switchgear (PKG-26-01). Amber re-runs bid leveling and spec compliance automatically.</p>
            <form onsubmit="submitVendorForm(event, 'quote')">
              <div class="form-grid">
                <div>
                  <label class="field-label" for="vpVendorId">Vendor Company</label>
                  <select id="vpVendorId" class="input-ctrl">
                    <option value="VEND-VOLTGRID">VoltGrid Engineering (tenders@voltgrid.example.com)</option>
                    <option value="VEND-MERIDIAN">Meridian Switchgear Ltd (bids@meridiansg.example.com)</option>
                    <option value="VEND-APEX">Apex Power Systems (quotes@apexpower.example.com)</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="vpTotalUsd">Revised Firm Total (USD)</label>
                  <input id="vpTotalUsd" class="input-ctrl" type="number" min="100000" step="1000" required value="832000" />
                </div>
              </div>
              <div style="margin-top:12px;display:flex;align-items:center;gap:8px;">
                <input id="vpFat" type="checkbox" checked style="width:auto;" />
                <label for="vpFat" style="font-size:13px;color:var(--ink);">Include 3-day Witnessed Factory Acceptance Test (FAT) in firm price</label>
              </div>
              <div style="margin-top:12px;">
                <label class="field-label" for="vpQuoteNote">Clarification Note</label>
                <input id="vpQuoteNote" class="input-ctrl" type="text" required value="Confirmed firm DDP Navi Mumbai pricing with Witnessed FAT included; slot held until 2026-12-18." />
              </div>
              <div style="margin-top:14px;display:flex;justify-content:flex-end;">
                <button class="btn btn-primary" type="submit">Submit Quote Response</button>
              </div>
            </form>
          </div>
        </div>
      \`;
    }

    async function submitVendorForm(e, kind) {
      e.preventDefault();
      if (!activeJobId) return notify('Select a job first.');
      const body = kind === 'submittal'
        ? {
            kind: 'submittal',
            submittal_id: document.getElementById('vpSubId').value,
            new_status: document.getElementById('vpSubStatus').value,
            note: document.getElementById('vpSubNote').value
          }
        : {
            kind: 'quote',
            vendor_id: document.getElementById('vpVendorId').value,
            revised_total_usd: Number(document.getElementById('vpTotalUsd').value),
            fat_included: document.getElementById('vpFat').checked,
            note: document.getElementById('vpQuoteNote').value
          };
      await api('/api/jobs/' + activeJobId + '/vendor-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      notify('Vendor response submitted and re-evaluated');
      activeTab = 'overview';
      await refreshJobs();
    }

    function renderDataManager(ws) {
      const bids = ws?.bids || [];
      const subs = ws?.submittals || [];
      return \`
        <div class="panel">
          <div class="panel-head"><span>Add Real Vendor Quote (PKG-26-01)</span><span style="font-family:var(--mono);font-weight:400;">\${bids.length} total bids loaded</span></div>
          <div class="panel-body">
            <form onsubmit="importBid(event)">
              <div class="form-grid">
                <div>
                  <label class="field-label" for="impVendor">Vendor Name</label>
                  <input id="impVendor" class="input-ctrl" required placeholder="e.g. Schneider Partner Switchgear" />
                </div>
                <div>
                  <label class="field-label" for="impEmail">Vendor Email</label>
                  <input id="impEmail" class="input-ctrl" type="email" required placeholder="bids@partner.example.com" />
                </div>
                <div>
                  <label class="field-label" for="impPrice">Base Quote (USD)</label>
                  <input id="impPrice" class="input-ctrl" type="number" min="1000" step="500" required value="798000" />
                </div>
                <div>
                  <label class="field-label" for="impSccr">SCCR Rating (kA, spec requires &ge; 100)</label>
                  <input id="impSccr" class="input-ctrl" type="number" min="10" required value="100" />
                </div>
                <div>
                  <label class="field-label" for="impDelivery">Projected Delivery Date</label>
                  <input id="impDelivery" class="input-ctrl" type="date" required value="2027-03-02" />
                </div>
                <div>
                  <label class="field-label" for="impInco">Incoterms</label>
                  <select id="impInco" class="input-ctrl">
                    <option value="DDP Jobsite (Navi Mumbai)">DDP Jobsite (Navi Mumbai)</option>
                    <option value="FOB Factory">FOB Factory</option>
                  </select>
                </div>
              </div>
              <div style="margin-top:10px;display:flex;gap:18px;flex-wrap:wrap;">
                <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;"><input id="impSeismic" type="checkbox" checked /> Seismic SDC-D Included</label>
                <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;"><input id="impFat" type="checkbox" checked /> Witnessed FAT Included</label>
              </div>
              <div style="margin-top:10px;">
                <label class="field-label" for="impExcl">Exclusions (comma-separated clauses, optional)</label>
                <input id="impExcl" class="input-ctrl" placeholder="e.g. Excludes witnessed FAT, FOB Factory freight excluded" />
              </div>
              <div style="margin-top:12px;display:flex;justify-content:flex-end;gap:8px;">
                <button class="btn btn-primary" type="submit">Add Bid &amp; Re-Run Evaluation</button>
              </div>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><span>Add Submittal Log Item</span><span style="font-family:var(--mono);font-weight:400;">\${subs.length} total submittals</span></div>
          <div class="panel-body">
            <form onsubmit="importSubmittal(event)">
              <div class="form-grid">
                <div>
                  <label class="field-label" for="impSubTitle">Submittal Title</label>
                  <input id="impSubTitle" class="input-ctrl" required placeholder="e.g. Chilled Water Pump VFD Submittal" />
                </div>
                <div>
                  <label class="field-label" for="impSubVendor">Vendor Name</label>
                  <input id="impSubVendor" class="input-ctrl" required placeholder="FlowTech Pumps" />
                </div>
                <div>
                  <label class="field-label" for="impSubEmail">Vendor Email</label>
                  <input id="impSubEmail" class="input-ctrl" type="email" required placeholder="docs@flowtech.example.com" />
                </div>
                <div>
                  <label class="field-label" for="impSubDue">Due Date</label>
                  <input id="impSubDue" class="input-ctrl" type="date" required value="2026-11-20" />
                </div>
              </div>
              <div style="margin-top:10px;">
                <label class="field-label" for="impSubAct">Linked P6 Activity</label>
                <select id="impSubAct" class="input-ctrl">
                  <option value="ACT-3020">ACT-3020 · Hall B CRAH Pads (0d Float — Critical)</option>
                  <option value="ACT-3050">ACT-3050 · UPS Battery Anchors (3d Float — Critical)</option>
                  <option value="ACT-4100">ACT-4100 · Fire Protection Riser (28d Float)</option>
                </select>
              </div>
              <div style="margin-top:12px;display:flex;justify-content:flex-end;">
                <button class="btn btn-primary" type="submit">Add Submittal &amp; Run Chaser Check</button>
              </div>
            </form>
          </div>
        </div>
      \`;
    }

    async function importBid(e) {
      e.preventDefault();
      const rawExcl = document.getElementById('impExcl').value.trim();
      const exclusions = rawExcl
        ? rawExcl.split(',').map((t, i) => ({ clause: 'Excl. Custom.' + (i + 1), text: t.trim() })).filter(x => x.text)
        : [];
      await api('/api/workspace/bids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor_name: document.getElementById('impVendor').value,
          vendor_email: document.getElementById('impEmail').value,
          base_price_usd: Number(document.getElementById('impPrice').value),
          sccr_ka: Number(document.getElementById('impSccr').value),
          projected_delivery_date: document.getElementById('impDelivery').value,
          quoted_lead_time_weeks: 14,
          incoterms: document.getElementById('impInco').value,
          seismic_included: document.getElementById('impSeismic').checked,
          witnessed_fat_included: document.getElementById('impFat').checked,
          exclusions
        })
      });
      notify('Bid imported into SQLite');
      await launchPreset('switchgear');
    }

    async function importSubmittal(e) {
      e.preventDefault();
      await api('/api/workspace/submittals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: document.getElementById('impSubTitle').value,
          vendor_name: document.getElementById('impSubVendor').value,
          vendor_email: document.getElementById('impSubEmail').value,
          due_date: document.getElementById('impSubDue').value,
          linked_activity_id: document.getElementById('impSubAct').value
        })
      });
      notify('Submittal added to log');
      await launchPreset('submittals');
    }

    function setTab(tab) {
      activeTab = tab;
      loadDetail(activeJobId);
    }

    async function loadDetail(id) {
      const [snap, ws] = await Promise.all([
        api('/api/jobs/' + id),
        activeTab === 'data' ? api('/api/workspace/summary') : Promise.resolve(null)
      ]);
      const pane = document.getElementById('detailPane');
      if (!snap.job) return;
      renderEventButtons(snap.job);

      const pendingOutbox = snap.outbox.filter(o => o.approval_status === 'PENDING_APPROVAL');
      const executedOutbox = snap.outbox.filter(o => o.approval_status !== 'PENDING_APPROVAL');

      const isVendor = currentUser && currentUser.role === 'vendor';
      const gateHtml = !isVendor ? pendingOutbox.map(o => \`
        <div class="gate-bar">
          <div>
            <div style="font-weight:600;color:var(--ink);">Approval Required: \${escapeHtml(o.action_type)} &rarr; \${escapeHtml(convertInlineUsd(o.target))}</div>
            <div style="font-size:12px;color:var(--ink-2);margin-top:2px;">\${escapeHtml(convertInlineUsd(o.reason))} · <span style="font-family:var(--mono);">\${escapeHtml(o.idempotency_key)}</span></div>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-approve" onclick="approve('\${o.idempotency_key}', 'APPROVED')">Approve &amp; Execute</button>
            <button class="btn btn-reject" onclick="approve('\${o.idempotency_key}', 'REJECTED')">Reject</button>
          </div>
        </div>
      \`).join('') : '';

      const stepsHtml = snap.steps.map(s => {
        const out = s.output_json ? JSON.parse(s.output_json) : null;
        const cites = Array.isArray(out?.citations) ? out.citations.slice(0, 4) : [];
        return \`
          <div class="step-row">
            <div class="step-head">
              <div>
                <span style="font-family:var(--mono);font-size:11.5px;color:var(--ink-3);margin-right:6px;">\${s.step_id}</span>
                <span class="step-title">\${escapeHtml(s.title)}</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                \${out && out.confidence !== undefined ? '<span style="font-family:var(--mono);font-size:11px;color:var(--ink-3);">' + Math.round(out.confidence * 100) + '% conf</span>' : ''}
                <span class="status-tag \${statusClass(s.status)}"><span class="dot"></span>\${statusLabel(s.status)} (\${s.attempts})</span>
              </div>
            </div>
            \${out && out.summary ? '<div class="step-sub">' + escapeHtml(convertInlineUsd(out.summary)) + '</div>' : ''}
            \${cites.length ? '<div>' + cites.map(c => '<span class="cite" title="' + escapeHtml(c.excerpt) + '">' + escapeHtml(c.source.split('/').pop() + ' · ' + c.location) + '</span>').join('') + '</div>' : ''}
            \${out ? '<details><summary>Inspect JSON payload</summary><pre>' + escapeHtml(JSON.stringify(out, null, 2)) + '</pre></details>' : ''}
          </div>
        \`;
      }).join('');

      const auditHtml = \`
        <table>
          <thead><tr><th>Time (UTC)</th><th>Event</th><th>Actor</th><th>Detail</th></tr></thead>
          <tbody>
            \${snap.audit_log.slice().reverse().map(a => \`
              <tr>
                <td style="font-family:var(--mono);font-size:11.5px;white-space:nowrap;color:var(--ink-3);">\${a.timestamp.slice(11,19)}</td>
                <td style="font-family:var(--mono);font-size:11.5px;font-weight:600;white-space:nowrap;">\${escapeHtml(a.event_type)}</td>
                <td style="font-family:var(--mono);font-size:11.5px;color:var(--ink-3);white-space:nowrap;">\${escapeHtml(a.actor)}</td>
                <td>\${escapeHtml(a.message)}</td>
              </tr>
            \`).join('')}
          </tbody>
        </table>
      \`;

      pane.innerHTML = \`
        <div class="job-header">
          <div>
            <div class="meta-strip">
              <span>\${snap.job.id}</span>
              <span>·</span>
              <span>\${snap.job.job_type}</span>
              <span>·</span>
              <span>\${fmtUsd(snap.job.total_cost_usd, true)}</span>
              <span>·</span>
              <span>\${snap.job.total_latency_ms}ms</span>
            </div>
            <h2 class="job-goal">\${escapeHtml(snap.job.goal)}</h2>
          </div>
          <span class="status-tag \${statusClass(snap.job.status)}"><span class="dot"></span>\${statusLabel(snap.job.status)}</span>
        </div>

        \${gateHtml}

        <div class="tabs">
          <button class="tab-btn \${activeTab === 'overview' ? 'active' : ''}" onclick="setTab('overview')">Vendor &amp; Plan Overview</button>
          <button class="tab-btn \${activeTab === 'vendor' ? 'active' : ''}" onclick="setTab('vendor')">Vendor Portal</button>
          \${!isVendor ? '<button class="tab-btn ' + (activeTab === 'data' ? 'active' : '') + '" onclick="setTab(\\'data\\')">Project Data</button>' : ''}
          <button class="tab-btn \${activeTab === 'audit' ? 'active' : ''}" onclick="setTab('audit')">Audit Ledger (\${snap.audit_log.length})</button>
        </div>

        \${activeTab === 'overview' ? \`
          \${renderDecisionSummary(snap)}
          \${executedOutbox.length ? \`
            <div class="panel">
              <div class="panel-head"><span>Outbox Actions (Idempotent)</span></div>
              <div class="panel-body">
                \${executedOutbox.map(o => \`
                  <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;">
                    <div><strong>\${escapeHtml(o.action_type)}</strong> &rarr; \${escapeHtml(convertInlineUsd(o.target))} <span class="cite">\${escapeHtml(o.idempotency_key)}</span></div>
                    <span class="status-tag \${statusClass(o.approval_status)}">\${statusLabel(o.approval_status)}</span>
                  </div>
                \`).join('')}
              </div>
            </div>
          \` : ''}
          <div class="panel">
            <div class="panel-head"><span>Execution Plan</span><span style="font-family:var(--mono);font-weight:400;">\${snap.steps.length} steps</span></div>
            <div class="panel-body">\${stepsHtml}</div>
          </div>
        \` : activeTab === 'vendor' ? renderVendorPortal(snap) : activeTab === 'data' ? renderDataManager(ws) : \`
          <div class="panel" style="overflow-x:auto;">\${auditHtml}</div>
        \`}
      \`;
    }

    loadCurrentUser();
    refreshJobs();
  </script>
</body>
</html>`;

const SESSION_COOKIE = "amber_session";

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createAmberServer(dbPath = DEFAULT_DB_PATH) {
  let conductor = new AmberConductor(dbPath);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://localhost:${port}`);
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[SESSION_COOKIE] || "";
    const user = conductor.store.getSessionUser(sessionToken);

    try {
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(user ? HTML : AUTH_HTML);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/auth/register") {
        const body = await readBody(req);
        const roleInput = String(body.role ?? "pm");
        const role =
          roleInput === "procurement" || roleInput === "engineer" || roleInput === "vendor"
            ? roleInput
            : "pm";
        const created = conductor.store.registerUser({
          email: String(body.email ?? ""),
          name: String(body.name ?? ""),
          password: String(body.password ?? ""),
          role,
        });
        const token = conductor.store.createSession(created.id);
        sendJson(res, 201, { user: created }, {
          "Set-Cookie": `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/auth/login") {
        const body = await readBody(req);
        const found = conductor.store.authenticateUser(
          String(body.email ?? ""),
          String(body.password ?? "")
        );
        if (!found) {
          sendJson(res, 401, { error: "Invalid email or password." });
          return;
        }
        const token = conductor.store.createSession(found.id);
        sendJson(res, 200, { user: found }, {
          "Set-Cookie": `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/auth/logout") {
        if (sessionToken) conductor.store.deleteSession(sessionToken);
        sendJson(res, 200, { ok: true }, {
          "Set-Cookie": `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/auth/me") {
        if (!user) {
          sendJson(res, 401, { error: "Authentication required" });
          return;
        }
        sendJson(res, 200, user);
        return;
      }

      // All endpoints below require an authenticated session
      if (!user) {
        sendJson(res, 401, { error: "Authentication required" });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/jobs") {
        sendJson(res, 200, conductor.store.listJobs());
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/jobs") {
        const body = await readBody(req);
        const goal = String(body.goal ?? "").trim();
        if (!goal) {
          sendJson(res, 400, { error: "Goal must not be empty" });
          return;
        }
        const snap = await conductor.submitJob(goal);
        conductor.store.appendAudit(
          snap.job!.id,
          user.email,
          "USER_SUBMITTED_JOB",
          `Job submitted by ${user.name} (${user.role}).`
        );
        sendJson(res, 200, snap);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/reset") {
        if (user.role === "vendor") {
          sendJson(res, 403, { error: "Vendors cannot reset the project workspace." });
          return;
        }
        conductor.store.resetWorkflowState();
        sendJson(res, 200, { reset: true });
        return;
      }

      const vendorReplyMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/vendor-reply$/);
      if (req.method === "POST" && vendorReplyMatch) {
        const body = await readBody(req);
        const kind = String(body.kind ?? "quote");
        const note = String(body.note ?? "").trim() || "Vendor response submitted via Vendor Portal.";
        if (kind === "submittal") {
          const subId = String(body.submittal_id ?? "SUB-21-004");
          const newStatus = String(body.new_status ?? "SUBMITTED_FOR_REVIEW");
          const snap = await conductor.pushEventAndResume(vendorReplyMatch[1], {
            day: 5,
            event_type: "SUBMITTAL_VENDOR_REPLY",
            source: user.email,
            summary: note,
            payload: { submittal_id: subId, new_status: newStatus },
          });
          sendJson(res, 200, snap);
          return;
        }
        const vendorId = String(body.vendor_id ?? "VEND-VOLTGRID");
        const revisedTotal = Number(body.revised_total_usd ?? 832000);
        const fatIncluded = Boolean(body.fat_included ?? true);
        const snap = await conductor.pushEventAndResume(vendorReplyMatch[1], {
          day: 2,
          event_type: "VENDOR_EMAIL_REPLY",
          source: user.email,
          summary: note,
          payload: {
            vendor_id: vendorId,
            revised_total_usd: revisedTotal,
            fat_included: fatIncluded,
          },
        });
        sendJson(res, 200, snap);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/workspace/summary") {
        const seed = loadProjectData();
        const customBids = conductor.store.listCustomBids();
        const customSubs = conductor.store.listCustomSubmittals();
        sendJson(res, 200, {
          bids: [...seed.bids, ...customBids],
          submittals: [...seed.submittalLog, ...customSubs],
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/workspace/bids") {
        if (user.role === "vendor") {
          sendJson(res, 403, { error: "Vendors must submit updates via Vendor Portal." });
          return;
        }
        const body = await readBody(req);
        const created = conductor.store.addCustomBid({
          package_id: body.package_id ? String(body.package_id) : "PKG-26-01",
          vendor_name: String(body.vendor_name ?? ""),
          vendor_email: String(body.vendor_email ?? ""),
          base_price_usd: Number(body.base_price_usd ?? 0),
          incoterms: String(body.incoterms ?? "DDP Jobsite (Navi Mumbai)"),
          quoted_lead_time_weeks: Number(body.quoted_lead_time_weeks ?? 14),
          projected_delivery_date: String(body.projected_delivery_date ?? "2027-03-01"),
          sccr_ka: Number(body.sccr_ka ?? 100),
          seismic_included: Boolean(body.seismic_included ?? true),
          witnessed_fat_included: Boolean(body.witnessed_fat_included ?? true),
          exclusions: Array.isArray(body.exclusions)
            ? (body.exclusions as Array<{ clause: string; text: string }>)
            : [],
          notes: body.notes ? String(body.notes) : `Added by ${user.email}`,
        });
        sendJson(res, 201, created);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/workspace/submittals") {
        if (user.role === "vendor") {
          sendJson(res, 403, { error: "Vendors must submit updates via Vendor Portal." });
          return;
        }
        const body = await readBody(req);
        const created = conductor.store.addCustomSubmittal({
          title: String(body.title ?? ""),
          vendor_name: String(body.vendor_name ?? ""),
          vendor_email: String(body.vendor_email ?? ""),
          due_date: String(body.due_date ?? "2026-11-20"),
          linked_activity_id: String(body.linked_activity_id ?? "ACT-3050"),
          notes: `Added by ${user.email}`,
        });
        sendJson(res, 201, created);
        return;
      }

      const exportMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/export\/(bid-sheet\.csv|submittals\.csv|po\.txt)$/);
      if (req.method === "GET" && exportMatch) {
        const snap = conductor.getSnapshot(exportMatch[1]);
        if (!snap.job) {
          res.writeHead(404);
          res.end("Job not found");
          return;
        }
        const kind = exportMatch[2];
        const csvEsc = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;

        if (kind === "bid-sheet.csv") {
          const synthStep = snap.steps.find((s) => s.tool === "tool:synthesize_procurement_award" && s.output_json);
          const synth = synthStep ? JSON.parse(synthStep.output_json!) : null;
          const matrix = (synth?.data?.vendor_matrix ?? []) as Array<Record<string, unknown>>;
          const winnerId = synth?.data?.recommended_vendor?.vendor_id;
          const header = [
            "Package",
            "Vendor",
            "Email",
            "Base_Bid_USD",
            "Exclusions_Count",
            "Leveled_Total_USD",
            "Budget_Delta_USD",
            "Spec_Verdict",
            "Projected_Delivery",
            "Schedule_Risk",
            "Recommendation",
          ].join(",");
          const rows = matrix.map((v) =>
            [
              synth?.data?.package_id ?? "PKG-26-01",
              v.vendor_name,
              v.vendor_email,
              v.base_price_usd,
              v.exclusion_count,
              v.leveled_total_usd,
              v.budget_delta_usd,
              v.spec_verdict,
              v.projected_delivery_date,
              v.schedule_risk,
              winnerId === v.vendor_id ? "RECOMMENDED" : "EXCLUDED",
            ]
              .map(csvEsc)
              .join(",")
          );
          res.writeHead(200, {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${snap.job.id}-bid-sheet.csv"`,
          });
          res.end([header, ...rows].join("\n"));
          return;
        }

        if (kind === "submittals.csv") {
          const schedStep = snap.steps.find((s) => s.tool === "specialist:schedule_risk" && s.output_json);
          const sched = schedStep ? JSON.parse(schedStep.output_json!) : null;
          const subs = (sched?.data?.submittals ?? []) as Array<{
            submittal_id: string;
            title: string;
            vendor_name: string;
            vendor_email: string;
            due_date: string;
            days_late: number;
            effective_status: string;
            risk_tier: string;
            linked_activity: { activity_id: string; total_float_days: number } | null;
          }>;
          const header = [
            "Submittal_ID",
            "Title",
            "Vendor",
            "Email",
            "Due_Date",
            "Days_Late",
            "Status",
            "P6_Activity",
            "Float_Days",
            "Risk_Tier",
          ].join(",");
          const rows = subs.map((s) =>
            [
              s.submittal_id,
              s.title,
              s.vendor_name,
              s.vendor_email,
              s.due_date,
              s.days_late,
              s.effective_status,
              s.linked_activity?.activity_id ?? "",
              s.linked_activity?.total_float_days ?? "",
              s.risk_tier,
            ]
              .map(csvEsc)
              .join(",")
          );
          res.writeHead(200, {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${snap.job.id}-submittals.csv"`,
          });
          res.end([header, ...rows].join("\n"));
          return;
        }

        // po.txt
        const synthStep = snap.steps.find((s) => s.tool === "tool:synthesize_procurement_award" && s.output_json);
        const synth = synthStep ? JSON.parse(synthStep.output_json!) : null;
        const winner = synth?.data?.recommended_vendor;
        const outboxPo = snap.outbox.find((o) => o.action_type === "ISSUE_PURCHASE_ORDER");
        const poPayload = outboxPo ? JSON.parse(outboxPo.payload_json) : {};
        const memo = [
          `PROJECT ALPHA — PROCUREMENT AWARD & PURCHASE ORDER MEMO`,
          `========================================================`,
          `Job ID:           ${snap.job.id}`,
          `Goal:             ${snap.job.goal}`,
          `Status:           ${snap.job.status}`,
          `PO Number:        ${poPayload.po_number ?? `PO-ALPHA-${snap.job.id}`}`,
          `Approval Status:  ${outboxPo?.approval_status ?? "PENDING"}`,
          `Approved By:      ${outboxPo?.approved_by ?? "Pending PM Sign-Off"}`,
          `Executed At:      ${outboxPo?.executed_at ?? "Not yet executed"}`,
          ``,
          `AWARDED VENDOR`,
          `--------------`,
          `Vendor:           ${winner?.vendor_name ?? "None selected (Escalated)"}`,
          `Email:            ${winner?.vendor_email ?? "-"}`,
          `Leveled Total:    ${winner ? "$" + Number(winner.leveled_total_usd).toLocaleString("en-US") + " USD" : "-"}`,
          `Delivery Target:  ${winner?.projected_delivery_date ?? "-"}`,
          ``,
          `CONFLICT & COMPLIANCE RESOLUTION`,
          `--------------------------------`,
          ...((synth?.data?.conflicts_detected ?? []) as string[]).map((c) => `- ${c}`),
          ``,
          `CITATIONS`,
          `---------`,
          ...((synth?.citations ?? []) as Array<{ source: string; location: string; excerpt: string }>).map(
            (c) => `- [${c.source} | ${c.location}] ${c.excerpt}`
          ),
        ].join("\n");
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="${snap.job.id}-po-memo.txt"`,
        });
        res.end(memo);
        return;
      }

      const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/);
      if (req.method === "GET" && jobMatch) {
        const snap = conductor.getSnapshot(jobMatch[1]);
        sendJson(res, 200, snap);
        return;
      }

      const approveMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/approve$/);
      if (req.method === "POST" && approveMatch) {
        if (user.role !== "pm" && user.role !== "procurement") {
          sendJson(res, 403, {
            error: `Role '${user.role}' cannot approve irreversible PO/email actions. Sign in as Project Manager or Procurement Lead.`,
          });
          return;
        }
        const body = await readBody(req);
        const snap = await conductor.approveActionAndResume(
          approveMatch[1],
          String(body.idempotency_key),
          body.decision === "REJECTED" ? "REJECTED" : "APPROVED",
          user.email,
          body.note ? String(body.note) : undefined
        );
        sendJson(res, 200, snap);
        return;
      }

      const evMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/timeline-event$/);
      if (req.method === "POST" && evMatch) {
        const body = await readBody(req);
        const timeline = loadProjectData().simulatedTimeline;
        const ev = timeline[Number(body.index ?? 0)];
        if (!ev) throw new Error("Timeline event index not found");
        const snap = await conductor.pushEventAndResume(evMatch[1], ev);
        sendJson(res, 200, snap);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/simulate-restart") {
        const body = await readBody(req);
        const jobId = body.job_id ? String(body.job_id) : null;
        await conductor.close();
        conductor = new AmberConductor(dbPath);
        if (jobId) {
          conductor.store.appendAudit(
            jobId,
            user.email,
            "PROCESS_RESTARTED",
            "Simulated process crash & restart; re-hydrating from SQLite WAL."
          );
          const snap = await conductor.resumeJob(jobId);
          sendJson(res, 200, snap);
          return;
        }
        sendJson(res, 200, { restarted: true });
        return;
      }

      res.writeHead(404);
      res.end("Not Found");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes("already exists") || msg.includes("valid email") || msg.includes("at least") ? 400 : 500;
      sendJson(res, status, { error: msg });
    }
  });

  server.on("close", () => {
    void conductor.close();
  });

  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAmberServer(DEFAULT_DB_PATH);
  server.listen(port, () => {
    console.log(`Amber Conductor listening at http://localhost:${port}`);
  });
}
