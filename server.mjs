import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";
const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, "assets");
const README_PATH = path.join(ROOT_DIR, "README.md");

const MIME_TYPES = {
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
};

function renderInlineMarkdown(text) {
  let out = text;
  // Inline code: `code`
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  // Markdown links: [label](url)
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    (_, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
  );
  // Bold: **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Italic: *text*
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  return out;
}

function renderMarkdownToHtml(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let inList = false;
  let i = 0;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      closeList();
      i++;
      continue;
    }

    // HTML comment
    if (trimmed.startsWith("<!--") && trimmed.endsWith("-->")) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      closeList();
      html.push("<hr />");
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())
    ) {
      closeList();
      const parseRow = (row) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(trimmed);
      const alignments = parseRow(lines[i + 1]).map((cell) => {
        if (cell.startsWith(":") && cell.endsWith(":")) return "center";
        if (cell.endsWith(":")) return "right";
        return "left";
      });

      html.push('<div class="table-wrap"><table><thead><tr>');
      headers.forEach((h, idx) => {
        html.push(`<th style="text-align:${alignments[idx] || "left"}">${renderInlineMarkdown(h)}</th>`);
      });
      html.push("</tr></thead><tbody>");

      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cols = parseRow(lines[i]);
        html.push("<tr>");
        cols.forEach((c, idx) => {
          html.push(`<td style="text-align:${alignments[idx] || "left"}">${renderInlineMarkdown(c)}</td>`);
        });
        html.push("</tr>");
        i++;
      }
      html.push("</tbody></table></div>");
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Unordered list items
    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (listMatch) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${renderInlineMarkdown(listMatch[1])}</li>`);
      i++;
      continue;
    }

    // Raw HTML block or inline HTML line
    if (trimmed.startsWith("<")) {
      closeList();
      // Cache-bust local SVG assets on preview load so live syncs always show immediately
      const bust = Date.now();
      const rewritten = line.replace(
        /src="\.\/assets\/([^"?]+\.svg)(?:\?[^"]*)?"/g,
        `src="/assets/$1?t=${bust}"`
      );
      html.push(rewritten);
      i++;
      continue;
    }

    // Standard paragraph
    closeList();
    html.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
    i++;
  }

  closeList();
  return html.join("\n");
}

function buildPreviewPage(readmeHtml, state) {
  const total = state?.totalContributions ?? "—";
  const streak = state?.currentStreak ?? "—";
  const today = state?.todayCount ?? "—";
  const latestSha = state?.latestCommitSha || "—";

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pratik-dotcom-11 • Live GitHub Profile Preview</title>
  <style>
    :root {
      --bg-canvas: #0d1117;
      --bg-card: #0d1117;
      --bg-bar: #161b22;
      --bg-subtle: #161b22;
      --border: #30363d;
      --text-primary: #e6edf3;
      --text-muted: #8b949e;
      --accent: #58a6ff;
      --code-bg: rgba(110, 118, 129, 0.25);
    }
    [data-theme="light"] {
      --bg-canvas: #f6f8fa;
      --bg-card: #ffffff;
      --bg-bar: #ffffff;
      --bg-subtle: #f6f8fa;
      --border: #d0d7de;
      --text-primary: #1f2328;
      --text-muted: #656d76;
      --accent: #0969da;
      --code-bg: rgba(175, 184, 193, 0.25);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg-canvas);
      color: var(--text-primary);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 24px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
    }
    .brand a {
      color: var(--accent);
      text-decoration: none;
    }
    .brand a:hover { text-decoration: underline; }
    .metrics {
      display: flex;
      align-items: center;
      gap: 16px;
      font-size: 13px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .metrics strong { color: var(--text-primary); }
    .actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    button {
      cursor: pointer;
      border-radius: 8px;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text-primary);
      transition: background 150ms ease, border-color 150ms ease, opacity 150ms ease;
      white-space: nowrap;
    }
    button:hover { border-color: var(--accent); }
    button.primary {
      background: #7c3aed;
      border-color: #8b5cf6;
      color: #ffffff;
    }
    button.primary:hover { background: #6d28d9; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .shell {
      max-width: 980px;
      margin: 28px auto 56px;
      padding: 0 20px;
    }
    .readme-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .readme-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 20px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-subtle);
      font-size: 13px;
      color: var(--text-muted);
    }
    .readme-header strong { color: var(--text-primary); }
    .markdown-body {
      padding: 32px;
      font-size: 16px;
      word-wrap: break-word;
    }
    .markdown-body h1, .markdown-body h2, .markdown-body h3 {
      margin-top: 24px;
      margin-bottom: 16px;
      font-weight: 600;
      line-height: 1.25;
    }
    .markdown-body h2 {
      padding-bottom: 0.3em;
      font-size: 1.5em;
      border-bottom: 1px solid var(--border);
    }
    .markdown-body h3 { font-size: 1.25em; }
    .markdown-body p { margin-top: 0; margin-bottom: 16px; }
    .markdown-body ul { padding-left: 1.8em; margin-top: 0; margin-bottom: 16px; }
    .markdown-body li { margin-bottom: 6px; }
    .markdown-body a { color: var(--accent); text-decoration: none; }
    .markdown-body a:hover { text-decoration: underline; }
    .markdown-body img { max-width: 100%; height: auto; vertical-align: middle; }
    .markdown-body code {
      padding: 0.2em 0.45em;
      font-size: 85%;
      background: var(--code-bg);
      border-radius: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .markdown-body hr {
      height: 1px;
      border: 0;
      background: var(--border);
      margin: 24px 0;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      margin: 16px 0;
    }
    .markdown-body table {
      width: 100%;
      border-collapse: collapse;
      border-spacing: 0;
      font-size: 14px;
    }
    .markdown-body th, .markdown-body td {
      padding: 9px 14px;
      border: 1px solid var(--border);
    }
    .markdown-body thead tr { background: var(--bg-subtle); }
    .markdown-body tbody tr:nth-child(even) { background: rgba(128, 128, 128, 0.04); }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      padding: 10px 16px;
      border-radius: 8px;
      background: #161b22;
      color: #e6edf3;
      border: 1px solid #8b5cf6;
      font-size: 13px;
      font-weight: 500;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
      opacity: 0;
      transform: translateY(8px);
      pointer-events: none;
      transition: opacity 180ms ease, transform 180ms ease;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    @media (max-width: 760px) {
      .metrics { display: none; }
      .markdown-body { padding: 18px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <a href="https://github.com/Pratik-dotcom-11" target="_blank" rel="noopener noreferrer">Pratik-dotcom-11</a>
      <span>/</span>
      <span>README.md</span>
    </div>
    <div class="metrics">
      <span>Contributions: <strong>${total}</strong></span>
      <span>·</span>
      <span>Streak: <strong>${streak}d</strong></span>
      <span>·</span>
      <span>Today: <strong>${today}</strong></span>
      <span>·</span>
      <span>Latest: <strong>${latestSha}</strong></span>
    </div>
    <div class="actions">
      <button id="themeBtn" type="button">Light Mode</button>
      <button id="syncBtn" class="primary" type="button">Sync Live GitHub Data</button>
    </div>
  </header>

  <main class="shell">
    <section class="readme-card">
      <div class="readme-header">
        <span><strong>Pratik-dotcom-11</strong> / README.md</span>
        <span>Live GitHub Profile Preview</span>
      </div>
      <article class="markdown-body">
        ${readmeHtml}
      </article>
    </section>
  </main>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>
    const themeBtn = document.getElementById("themeBtn");
    const syncBtn = document.getElementById("syncBtn");
    const toast = document.getElementById("toast");

    function showToast(msg) {
      toast.textContent = msg;
      toast.classList.add("show");
      setTimeout(() => toast.classList.remove("show"), 3200);
    }

    themeBtn.addEventListener("click", () => {
      const root = document.documentElement;
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      themeBtn.textContent = next === "dark" ? "Light Mode" : "Dark Mode";
    });

    syncBtn.addEventListener("click", async () => {
      syncBtn.disabled = true;
      syncBtn.textContent = "Syncing...";
      try {
        const res = await fetch("/api/sync", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Sync failed");
        showToast("Synced live data (" + data.state.totalContributions + " contributions). Reloading...");
        setTimeout(() => window.location.reload(), 650);
      } catch (err) {
        showToast("Sync error: " + err.message);
        syncBtn.disabled = false;
        syncBtn.textContent = "Sync Live GitHub Data";
      }
    });

    // Auto-poll live tracker state every 20s and refresh preview whenever new commits arrive
    let knownTotal = ${JSON.stringify(state?.totalContributions ?? null)};
    let knownToday = ${JSON.stringify(state?.todayCount ?? null)};
    let knownSha = ${JSON.stringify(state?.latestCommitSha ?? null)};

    setInterval(async () => {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const s = data.state;
        if (!s) return;
        if (
          s.totalContributions !== knownTotal ||
          s.todayCount !== knownToday ||
          s.latestCommitSha !== knownSha
        ) {
          knownTotal = s.totalContributions;
          knownToday = s.todayCount;
          knownSha = s.latestCommitSha;
          showToast("New GitHub commit detected (" + s.totalContributions + " total). Refreshing...");
          setTimeout(() => window.location.reload(), 650);
        }
      } catch {
        // Ignore transient network polling failures
      }
    }, 20000);
  </script>
</body>
</html>`;
}

function readTrackerState() {
  try {
    const raw = fs.readFileSync(path.join(ASSETS_DIR, "tracker-state.json"), "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let syncInFlight = null;
let lastSyncCheckAt = 0;

function runTrackerSync(force = false) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [path.join(ROOT_DIR, "scripts", "update-tracker.mjs")],
      {
        cwd: ROOT_DIR,
        env: { ...process.env, ...(force ? { FORCE_UPDATE: "true" } : {}) },
        timeout: 30000,
      },
      (err, stdout, stderr) => {
        lastSyncCheckAt = Date.now();
        syncInFlight = null;
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
  return syncInFlight;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === "GET" && pathname === "/api/state") {
    if (Date.now() - lastSyncCheckAt > 45000) {
      runTrackerSync(false).catch(() => {});
    }
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ ok: true, state: readTrackerState(), lastCheckedAt: lastSyncCheckAt }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/sync") {
    runTrackerSync(true)
      .then((output) => {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, output, state: readTrackerState() }));
      })
      .catch((err) => {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: err.message }));
      });
    return;
  }

  if (req.method === "GET" && pathname.startsWith("/assets/")) {
    const safeRel = pathname.replace(/^\/assets\//, "");
    const target = path.resolve(ASSETS_DIR, safeRel);
    if (!target.startsWith(ASSETS_DIR + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Asset not found");
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(target).pipe(res);
    return;
  }

  if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    if (Date.now() - lastSyncCheckAt > 30000) {
      runTrackerSync(false).catch(() => {});
    }
    const md = fs.existsSync(README_PATH) ? fs.readFileSync(README_PATH, "utf8") : "# README.md not found";
    const rendered = renderMarkdownToHtml(md);
    const html = buildPreviewPage(rendered, readTrackerState());
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(html);
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not Found");
});

server.listen(PORT, HOST, () => {
  console.log(`GitHub Profile Live Preview Server running at http://localhost:${PORT}`);
  // Sync immediately on boot and every 45 seconds in background
  runTrackerSync(false).catch(() => {});
  setInterval(() => {
    runTrackerSync(false).catch(() => {});
  }, 45000);
});
