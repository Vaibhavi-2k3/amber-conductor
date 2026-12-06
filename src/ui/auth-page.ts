export const AUTH_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign In — Amber Conductor</title>
  <style>
    :root {
      --bg: #f6f7f9;
      --surface: #ffffff;
      --border: #e3e7ee;
      --border-strong: #cdd4e0;
      --ink: #111827;
      --ink-2: #4b5563;
      --ink-3: #6b7280;
      --bad: #b91c1c;
      --bad-bg: #fef2f2;
      --bad-border: #fecaca;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 13.5px;
      display: grid;
      place-items: center;
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }
    .shell { width: 100%; max-width: 410px; }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
      justify-content: center;
    }
    .brand-mark {
      width: 26px;
      height: 26px;
      border-radius: 6px;
      background: var(--ink);
      color: #fff;
      font-size: 13px;
      font-weight: 700;
      display: grid;
      place-items: center;
    }
    .brand-title { font-size: 16px; font-weight: 600; letter-spacing: -0.01em; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 22px 24px;
      box-shadow: 0 2px 10px rgba(17, 24, 39, 0.04);
    }
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      background: var(--bg);
      padding: 3px;
      border-radius: 7px;
      border: 1px solid var(--border);
      margin-bottom: 18px;
    }
    .tab {
      border: none;
      background: transparent;
      padding: 7px 10px;
      border-radius: 5px;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-3);
      cursor: pointer;
    }
    .tab.active {
      background: var(--surface);
      color: var(--ink);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
    }
    label {
      display: block;
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-2);
      margin-bottom: 5px;
    }
    input, select {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      font-family: var(--sans);
      font-size: 13px;
      color: var(--ink);
      background: var(--surface);
      margin-bottom: 13px;
    }
    input:focus, select:focus { outline: none; border-color: var(--ink); }
    .btn-submit {
      width: 100%;
      padding: 9px 14px;
      border-radius: 6px;
      border: 1px solid var(--ink);
      background: var(--ink);
      color: #fff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      margin-top: 2px;
    }
    .btn-submit:hover { background: #1f2937; }
    .btn-submit:disabled { opacity: 0.6; cursor: wait; }
    .err {
      display: none;
      background: var(--bad-bg);
      border: 1px solid var(--bad-border);
      color: var(--bad);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 12px;
      margin-bottom: 14px;
    }
    .demo-box {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      font-size: 11.5px;
      color: var(--ink-3);
    }
    .demo-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 6px;
      gap: 8px;
    }
    .demo-link {
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--ink);
      border-radius: 5px;
      padding: 4px 8px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
    }
    .demo-link:hover { border-color: var(--ink-2); }
    .foot {
      text-align: center;
      margin-top: 14px;
      font-size: 11.5px;
      color: var(--ink-3);
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="brand">
      <div class="brand-mark">A</div>
      <div class="brand-title">Amber Conductor</div>
    </div>

    <div class="card">
      <div class="tabs">
        <button id="tabLogin" class="tab active" type="button" onclick="switchMode('login')">Sign In</button>
        <button id="tabRegister" class="tab" type="button" onclick="switchMode('register')">Create Account</button>
      </div>

      <div id="errBox" class="err"></div>

      <form id="loginForm" onsubmit="handleLogin(event)">
        <label for="loginEmail">Work Email</label>
        <input id="loginEmail" type="email" required autocomplete="email" placeholder="pm@project-alpha.example.com" />

        <label for="loginPassword">Password</label>
        <input id="loginPassword" type="password" required autocomplete="current-password" placeholder="Enter your password" />

        <button id="loginBtn" class="btn-submit" type="submit">Sign In to Project Alpha</button>
      </form>

      <form id="registerForm" style="display:none;" onsubmit="handleRegister(event)">
        <label for="regName">Full Name</label>
        <input id="regName" type="text" required minlength="2" placeholder="Priya Sharma" />

        <label for="regEmail">Work Email</label>
        <input id="regEmail" type="email" required autocomplete="email" placeholder="priya@project-alpha.example.com" />

        <label for="regRole">Project Role</label>
        <select id="regRole">
          <option value="pm">Project Manager (Can Approve POs &amp; Emails)</option>
          <option value="procurement">Procurement Lead (Can Approve POs &amp; Emails)</option>
          <option value="engineer">Site Engineer (Run &amp; Inspect Only)</option>
          <option value="vendor">Vendor / Supplier (Submit Quotes &amp; Submittals)</option>
        </select>

        <label for="regPassword">Password (min 6 characters)</label>
        <input id="regPassword" type="password" required minlength="6" autocomplete="new-password" placeholder="Create a password" />

        <button id="regBtn" class="btn-submit" type="submit">Create Account</button>
      </form>

      <div class="demo-box">
        <div>Quick-fill seeded Project Alpha accounts:</div>
        <div class="demo-row">
          <span><strong>Project Manager</strong> · Full Approval</span>
          <button class="demo-link" type="button" onclick="fillDemo('pm@project-alpha.example.com', 'AmberPM#2026')">Fill PM</button>
        </div>
        <div class="demo-row">
          <span><strong>Site Engineer</strong> · Restricted RBAC</span>
          <button class="demo-link" type="button" onclick="fillDemo('engineer@project-alpha.example.com', 'AmberEng#2026')">Fill Engineer</button>
        </div>
        <div class="demo-row">
          <span><strong>Vendor Portal</strong> · VoltGrid Supplier</span>
          <button class="demo-link" type="button" onclick="fillDemo('tenders@voltgrid.example.com', 'AmberVend#2026')">Fill Vendor</button>
        </div>
      </div>
    </div>

    <div class="foot">Project Alpha · 40MW Data Center Hall B · Session-backed RBAC</div>
  </div>

  <script>
    function switchMode(mode) {
      document.getElementById('errBox').style.display = 'none';
      const isLogin = mode === 'login';
      document.getElementById('loginForm').style.display = isLogin ? 'block' : 'none';
      document.getElementById('registerForm').style.display = isLogin ? 'none' : 'block';
      document.getElementById('tabLogin').classList.toggle('active', isLogin);
      document.getElementById('tabRegister').classList.toggle('active', !isLogin);
    }

    function showErr(msg) {
      const box = document.getElementById('errBox');
      box.textContent = msg;
      box.style.display = 'block';
    }

    function fillDemo(email, password) {
      switchMode('login');
      document.getElementById('loginEmail').value = email;
      document.getElementById('loginPassword').value = password;
    }

    async function handleLogin(e) {
      e.preventDefault();
      document.getElementById('errBox').style.display = 'none';
      const btn = document.getElementById('loginBtn');
      btn.disabled = true;
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('loginEmail').value,
            password: document.getElementById('loginPassword').value
          })
        });
        const data = await res.json();
        if (!res.ok) return showErr(data.error || 'Sign in failed.');
        window.location.href = '/';
      } catch {
        showErr('Network error while signing in.');
      } finally {
        btn.disabled = false;
      }
    }

    async function handleRegister(e) {
      e.preventDefault();
      document.getElementById('errBox').style.display = 'none';
      const btn = document.getElementById('regBtn');
      btn.disabled = true;
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: document.getElementById('regName').value,
            email: document.getElementById('regEmail').value,
            role: document.getElementById('regRole').value,
            password: document.getElementById('regPassword').value
          })
        });
        const data = await res.json();
        if (!res.ok) return showErr(data.error || 'Registration failed.');
        window.location.href = '/';
      } catch {
        showErr('Network error while creating account.');
      } finally {
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`;
