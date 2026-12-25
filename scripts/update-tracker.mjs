#!/usr/bin/env node
/**
 * Live GitHub Contribution Tracker Generator
 * Fetches real-time GitHub contributions, streaks, velocity, repos, and recent commits,
 * then renders custom animated neon SVG dashboards and updates README.md automatically.
 *
 * Zero external dependencies — runs natively on Node.js 20+.
 */

import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "Pratik-dotcom-11";
const TOKEN = process.env.GH_PAT || process.env.GITHUB_TOKEN || "";
const DAILY_GOAL = Number(process.env.DAILY_COMMIT_GOAL || 5);
const TIMEZONE_OFFSET_MINUTES = Number(process.env.TIMEZONE_OFFSET_MINUTES || 330); // IST (UTC+5:30)
const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, "assets");
const README_PATH = path.join(ROOT_DIR, "README.md");

const API_HEADERS = {
  "User-Agent": `${USERNAME}-live-contribution-tracker`,
  Accept: "application/vnd.github+json",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function escapeXml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeMd(str = "") {
  return String(str)
    .replace(/\|/g, "\\|")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, " ")
    .trim();
}

function classifyCommit(message = "") {
  const lower = String(message).trim().toLowerCase();
  const match = lower.match(/^(feat|fix|refactor|chore|docs|style|perf|test|build|ci)(\([^)]+\))?:/);
  const type = match ? match[1] : "";
  if (type === "feat" || lower.startsWith("add ") || lower.startsWith("create ")) {
    return { tag: "FEAT", md: "✨ feat", color: "#10B981" };
  }
  if (type === "fix" || lower.includes("fix ")) {
    return { tag: "FIX", md: "🐛 fix", color: "#F43F5E" };
  }
  if (type === "refactor") {
    return { tag: "REFACTOR", md: "♻️ refactor", color: "#38BDF8" };
  }
  if (type === "perf") {
    return { tag: "PERF", md: "⚡ perf", color: "#F59E0B" };
  }
  if (type === "style") {
    return { tag: "STYLE", md: "🎨 style", color: "#EC4899" };
  }
  if (type === "docs" || lower.includes("readme")) {
    return { tag: "DOCS", md: "📝 docs", color: "#A855F7" };
  }
  if (type === "chore" || type === "build" || type === "ci") {
    return { tag: type.toUpperCase(), md: `⚙️ ${type}`, color: "#94A3B8" };
  }
  return { tag: "PUSH", md: "🚀 push", color: "#818CF8" };
}

function truncate(str, max) {
  const clean = String(str || "").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatShortDate(isoDate) {
  if (!isoDate) return "";
  const [, m, d] = isoDate.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${d}`;
}

function getLocalTodayDate(dateObj = new Date()) {
  const local = new Date(dateObj.getTime() + TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

function shiftIsoDate(isoDate, deltaDays) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function formatIST(dateObj = new Date()) {
  const ist = new Date(dateObj.getTime() + TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  const mon = MONTHS[ist.getUTCMonth()];
  const day = ist.getUTCDate();
  const yr = ist.getUTCFullYear();
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${yr} • ${hh}:${mm} IST`;
}

function formatCommitTimeIST(isoTimestamp) {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return "Recent";
  const ist = new Date(d.getTime() + TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  const mon = MONTHS[ist.getUTCMonth()];
  const day = ist.getUTCDate();
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${hh}:${mm} IST`;
}

function levelFromCount(count, maxCount) {
  if (count <= 0) return 0;
  const scale = Math.max(maxCount, 12);
  const ratio = count / scale;
  if (ratio <= 0.2) return 1;
  if (ratio <= 0.45) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function getRankTier(total) {
  const tiers = [
    { level: 1, name: "CODE SPARK", min: 0, next: 50, color: "#38BDF8" },
    { level: 2, name: "ACTIVE BUILDER", min: 50, next: 150, color: "#818CF8" },
    { level: 3, name: "CODE SHIPPER", min: 150, next: 300, color: "#A855F7" },
    { level: 4, name: "HYPER COMMITTER", min: 300, next: 600, color: "#EC4899" },
    { level: 5, name: "COMMIT ARCHITECT", min: 600, next: 1000, color: "#F59E0B" },
    { level: 6, name: "OPEN SOURCE LEGEND", min: 1000, next: 2000, color: "#10B981" },
  ];
  let current = tiers[0];
  for (const tier of tiers) {
    if (total >= tier.min) current = tier;
  }
  const span = Math.max(1, current.next - current.min);
  const progress = Math.min(1, Math.max(0.05, (total - current.min) / span));
  return { ...current, progress };
}

function decodeEntities(str = "") {
  return String(str)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: API_HEADERS });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchGraphQLContributions() {
  if (!TOKEN) return null;
  const todayLocal = getLocalTodayDate();
  const fromIso = `${shiftIsoDate(todayLocal, -364)}T00:00:00Z`;
  const toIso = `${todayLocal}T23:59:59Z`;

  const query = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        name
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
          totalCount
          nodes {
            name
            url
            stargazerCount
            pushedAt
            primaryLanguage { name }
            isPrivate
          }
        }
        contributionsCollection(from: $from, to: $to) {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          totalPullRequestReviewContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                weekday
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      ...API_HEADERS,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables: { login: USERNAME, from: fromIso, to: toIso } }),
  });

  if (!res.ok) return null;
  const json = await res.json();
  if (json.errors || !json.data?.user) return null;
  return json.data.user;
}

function parseContributionsHtml(html) {
  // Map tooltip id -> numeric count
  const tooltipCounts = new Map();
  const tipRegex = /<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  let match;
  while ((match = tipRegex.exec(html)) !== null) {
    const forId = match[1];
    const text = match[2].trim();
    const numMatch = text.match(/^(\d+)\s+contribution/i);
    tooltipCounts.set(forId, numMatch ? Number(numMatch[1]) : 0);
  }

  // Parse each contribution day cell
  const days = [];
  const tdRegex = /<td[^>]*>/g;
  while ((match = tdRegex.exec(html)) !== null) {
    const tag = match[0];
    const dateM = tag.match(/data-date="(\d{4}-\d{2}-\d{2})"/);
    if (!dateM) continue;
    const idM = tag.match(/id="([^"]+)"/);
    const levelM = tag.match(/data-level="(\d)"/);
    const date = dateM[1];
    const id = idM ? idM[1] : "";
    const level = levelM ? Number(levelM[1]) : 0;
    const count = tooltipCounts.has(id) ? tooltipCounts.get(id) : level;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    days.push({ date, count, level, weekday });
  }
  return days;
}

async function fetchPublicCalendarFallback() {
  const todayLocal = getLocalTodayDate();
  const localYear = todayLocal.slice(0, 4);
  const headers = {
    "User-Agent": `${USERNAME}-live-contribution-tracker`,
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Cookie: `tz=${encodeURIComponent(process.env.GITHUB_TIMEZONE || "Asia/Kolkata")}`,
  };

  // Fetch both the rolling year calendar and the current local year calendar so
  // post-midnight IST commits (18:30–23:59 UTC) are never truncated by UTC date cutoff
  const [rollingRes, yearRes] = await Promise.all([
    fetch(`https://github.com/users/${USERNAME}/contributions`, { headers }),
    fetch(
      `https://github.com/users/${USERNAME}/contributions?from=${localYear}-01-01&to=${localYear}-12-31`,
      { headers }
    ).catch(() => null),
  ]);

  if (!rollingRes.ok) {
    throw new Error(`Could not fetch public contributions calendar: HTTP ${rollingRes.status}`);
  }

  const rollingDays = parseContributionsHtml(await rollingRes.text());
  const yearDays = yearRes && yearRes.ok ? parseContributionsHtml(await yearRes.text()) : [];

  const minRollingDate =
    rollingDays.length > 0
      ? rollingDays.reduce((min, d) => (d.date < min ? d.date : min), rollingDays[0].date)
      : shiftIsoDate(todayLocal, -364);

  const byDate = new Map();
  for (const d of [...rollingDays, ...yearDays]) {
    if (d.date < minRollingDate || d.date > todayLocal) continue;
    const prev = byDate.get(d.date);
    if (!prev || d.count > prev.count) {
      byDate.set(d.date, d);
    }
  }

  const days = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const totalContributions = days.reduce((sum, d) => sum + d.count, 0);

  return { days, totalContributions };
}

async function fetchPublicReposFallback() {
  // Try authenticated/unauthenticated API first only if we have a token; otherwise go straight to GitHub web HTML (no 60/hr IP rate limit)
  if (TOKEN) {
    try {
      const [userProfile, publicRepoList] = await Promise.all([
        fetchJson(`https://api.github.com/users/${USERNAME}`),
        fetchJson(`https://api.github.com/users/${USERNAME}/repos?per_page=100&sort=pushed`),
      ]);
      const repos = (Array.isArray(publicRepoList) ? publicRepoList : [])
        .filter((r) => !r.fork)
        .map((r) => ({
          name: r.name,
          url: r.html_url,
          stars: r.stargazers_count || 0,
          pushedAt: r.pushed_at,
          isPrivate: false,
        }));
      return {
        publicRepos: userProfile.public_repos || repos.length,
        repos,
        totalStars: repos.reduce((s, r) => s + r.stars, 0),
      };
    } catch {
      // Fall through to HTML scraping
    }
  }

  const res = await fetch(`https://github.com/${USERNAME}?tab=repositories&sort=pushed`, {
    headers: {
      "User-Agent": `${USERNAME}-live-contribution-tracker`,
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
  });
  if (!res.ok) {
    throw new Error(`Could not fetch public repositories: HTTP ${res.status}`);
  }
  const html = await res.text();

  const starMap = new Map();
  const starRegex = new RegExp(
    `href="/${USERNAME}/([^/"]+)/stargazers"[^>]*>[\\s\\S]*?</svg>\\s*([\\d,]+)`,
    "gi"
  );
  let m;
  while ((m = starRegex.exec(html)) !== null) {
    starMap.set(m[1], Number(m[2].replace(/,/g, "")) || 0);
  }

  const seen = new Set();
  const repos = [];
  const repoRegex = /itemprop="name codeRepository"[^>]*>\s*([^\s<]+)/g;
  while ((m = repoRegex.exec(html)) !== null) {
    const name = m[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    repos.push({
      name,
      url: `https://github.com/${USERNAME}/${name}`,
      stars: starMap.get(name) || 0,
      pushedAt: "",
      isPrivate: false,
    });
  }

  const totalStars = repos.reduce((s, r) => s + r.stars, 0);
  return {
    publicRepos: repos.length,
    repos,
    totalStars,
  };
}

async function fetchRepoCommitsAtom(repo) {
  const res = await fetch(`https://github.com/${USERNAME}/${repo.name}/commits.atom`, {
    headers: {
      "User-Agent": `${USERNAME}-live-contribution-tracker`,
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
  });
  if (!res.ok) return [];
  const xml = await res.text();
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const idM = block.match(/Grit::Commit\/([a-f0-9]+)/i);
    const linkM = block.match(/<link[^>]*href="([^"]+)"/);
    const preM = block.match(/&lt;pre[^&]*&gt;([\s\S]*?)&lt;\/pre&gt;/);
    const titleM = block.match(/<title[^>]*>([\s\S]*?)<\/title>/);
    const updatedM = block.match(/<updated>([^<]+)<\/updated>/);
    const authorM = block.match(/<author>[\s\S]*?<name>([^<]+)<\/name>/);

    const shaFull = idM ? idM[1] : "";
    const sha = shaFull.slice(0, 7);
    const rawMsg = preM ? decodeEntities(preM[1]) : decodeEntities(titleM ? titleM[1] : "");
    const msg = rawMsg.split("\n")[0].trim();
    const authorName = authorM ? authorM[1].trim() : "";

    if (
      !sha ||
      msg.includes("[skip ci]") ||
      msg.toLowerCase().includes("auto-update live contribution") ||
      authorName.includes("github-actions")
    ) {
      continue;
    }

    entries.push({
      repo: repo.name,
      repoUrl: repo.url || `https://github.com/${USERNAME}/${repo.name}`,
      sha,
      url: linkM ? linkM[1] : `https://github.com/${USERNAME}/${repo.name}/commit/${shaFull}`,
      message: msg || "Updated repository",
      date: updatedM ? updatedM[1].trim() : "",
    });
    if (entries.length >= 6) break;
  }
  return entries;
}

async function fetchRecentCommits(repos) {
  const activeRepos = repos.filter((r) => !r.isPrivate).slice(0, 8);

  const perRepoCommits = await Promise.all(
    activeRepos.map(async (repo) => {
      if (TOKEN) {
        try {
          const commits = await fetchJson(
            `https://api.github.com/repos/${USERNAME}/${repo.name}/commits?per_page=8`
          );
          if (Array.isArray(commits)) {
            const list = [];
            for (const item of commits) {
              const msg = (item.commit?.message || "").split("\n")[0].trim();
              const authorName = item.commit?.author?.name || "";
              if (
                msg.includes("[skip ci]") ||
                msg.toLowerCase().includes("auto-update live contribution") ||
                authorName.includes("github-actions")
              ) {
                continue;
              }
              list.push({
                repo: repo.name,
                repoUrl: repo.url || repo.html_url || `https://github.com/${USERNAME}/${repo.name}`,
                sha: (item.sha || "").slice(0, 7),
                url: item.html_url || `https://github.com/${USERNAME}/${repo.name}/commit/${item.sha}`,
                message: msg || "Updated repository",
                date: item.commit?.author?.date || item.commit?.committer?.date || "",
              });
            }
            return list;
          }
        } catch {
          // Fall back to rate-limit-free Atom feed below
        }
      }

      try {
        return await fetchRepoCommitsAtom(repo);
      } catch {
        return [];
      }
    })
  );

  const seenShas = new Set();
  const commitResults = [];
  for (const list of perRepoCommits) {
    for (const c of list) {
      if (!c.sha || seenShas.has(c.sha)) continue;
      seenShas.add(c.sha);
      commitResults.push(c);
    }
  }

  commitResults.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Keep up to 3 commits per active repo (max 8 rows) so today's rapid pushes stay visible alongside other repos
  const repoCounts = new Map();
  const curated = [];
  for (const c of commitResults) {
    const count = repoCounts.get(c.repo) || 0;
    if (count < 3) {
      curated.push(c);
      repoCounts.set(c.repo, count + 1);
    }
    if (curated.length >= 8) break;
  }
  return curated;
}

function computeStats(days, totalContributions) {
  const maxDayCount = days.reduce((m, d) => Math.max(m, d.count), 0);
  const normalizedDays = days.map((d) => ({
    ...d,
    level: typeof d.level === "number" ? d.level : levelFromCount(d.count, maxDayCount),
  }));

  const latestDay = normalizedDays[normalizedDays.length - 1] || { date: "", count: 0 };
  const todayCount = latestDay.count;

  const last7 = normalizedDays.slice(-7);
  const prev7 = normalizedDays.slice(-14, -7);
  const last14 = normalizedDays.slice(-14);
  const last30 = normalizedDays.slice(-30);

  const last7Total = last7.reduce((s, d) => s + d.count, 0);
  const prev7Total = prev7.reduce((s, d) => s + d.count, 0);
  const last30Total = last30.reduce((s, d) => s + d.count, 0);
  const activeDays30 = last30.filter((d) => d.count > 0).length;
  const activeDaysYear = normalizedDays.filter((d) => d.count > 0).length;

  let weeklyTrendLabel = "Steady Pace";
  let weeklyTrendColor = "#38BDF8";
  if (prev7Total === 0 && last7Total > 0) {
    weeklyTrendLabel = `+${last7Total} new this week`;
    weeklyTrendColor = "#10B981";
  } else if (prev7Total > 0) {
    const pct = Math.round(((last7Total - prev7Total) / prev7Total) * 100);
    if (pct > 0) {
      weeklyTrendLabel = `▲ +${pct}% vs last week`;
      weeklyTrendColor = "#10B981";
    } else if (pct < 0) {
      weeklyTrendLabel = `▼ ${pct}% vs last week`;
      weeklyTrendColor = "#F59E0B";
    } else {
      weeklyTrendLabel = `● Even with last week`;
      weeklyTrendColor = "#38BDF8";
    }
  }

  // Compute Longest Streak
  let longestStreak = 0;
  let longestStart = "";
  let longestEnd = "";
  let run = 0;
  let runStart = "";
  for (const d of normalizedDays) {
    if (d.count > 0) {
      if (run === 0) runStart = d.date;
      run++;
      if (run >= longestStreak) {
        longestStreak = run;
        longestStart = runStart;
        longestEnd = d.date;
      }
    } else {
      run = 0;
    }
  }

  // Compute Current Streak (allow today = 0 if yesterday had commits)
  let currentStreak = 0;
  let currentStart = "";
  let currentEnd = "";
  let idx = normalizedDays.length - 1;
  if (idx >= 0 && normalizedDays[idx].count === 0) {
    idx--;
  }
  if (idx >= 0 && normalizedDays[idx].count > 0) {
    currentEnd = normalizedDays[idx].date;
    while (idx >= 0 && normalizedDays[idx].count > 0) {
      currentStart = normalizedDays[idx].date;
      currentStreak++;
      idx--;
    }
  }

  // Peak Day
  let peakDay = { date: "", count: 0 };
  for (const d of normalizedDays) {
    if (d.count >= peakDay.count) {
      peakDay = { date: d.date, count: d.count };
    }
  }

  // Weekday distribution
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const d of normalizedDays) {
    weekdayTotals[d.weekday] += d.count;
  }
  const maxWeekdayTotal = Math.max(...weekdayTotals, 1);
  const topWeekdayIdx = weekdayTotals.indexOf(Math.max(...weekdayTotals));

  return {
    days: normalizedDays,
    totalContributions,
    todayCount,
    todayDate: latestDay.date,
    last7Total,
    prev7Total,
    weeklyTrendLabel,
    weeklyTrendColor,
    last30Total,
    dailyAvg30: (last30Total / Math.max(1, last30.length)).toFixed(1),
    activeDays30,
    activeDaysYear,
    currentStreak,
    currentStreakRange: currentStart ? `${formatShortDate(currentStart)} – ${formatShortDate(currentEnd)}` : "Start today",
    longestStreak,
    longestStreakRange: longestStart ? `${formatShortDate(longestStart)} – ${formatShortDate(longestEnd)}` : "—",
    peakDay,
    last14,
    weekdayTotals,
    maxWeekdayTotal,
    topWeekday: WEEKDAYS[topWeekdayIdx],
    rank: getRankTier(totalContributions),
  };
}

function buildLiveTrackerSvg(stats, meta, recentCommits = []) {
  const W = 900;
  const H = 468;
  const syncStamp = formatIST(new Date());
  const goalPct = Math.min(1, stats.todayCount / Math.max(1, DAILY_GOAL));
  const goalBarW = Math.max(8, Math.round(166 * goalPct));
  const xpBarW = Math.max(12, Math.round(196 * stats.rank.progress));

  // Streak ring math (circumference for r=22 is ~138.23)
  const streakCircumference = 2 * Math.PI * 22;
  const streakRatio = Math.min(1, Math.max(0.08, stats.currentStreak / Math.max(30, stats.longestStreak || 30)));
  const streakDashOffset = (streakCircumference * (1 - streakRatio)).toFixed(2);

  // 14-day bar chart (perceptual power curve so peak days don't flatten smaller active days)
  const chartX = 36;
  const chartY = 232;
  const chartW = 532;
  const chartH = 114;
  const max14 = Math.max(...stats.last14.map((d) => d.count), 5);
  const slotW = chartW / Math.max(1, stats.last14.length);
  const barW = Math.floor(slotW * 0.56);

  const barElements = stats.last14
    .map((d, i) => {
      const isToday = i === stats.last14.length - 1;
      const ratio = d.count > 0 ? Math.pow(d.count / max14, 0.68) : 0;
      const h = d.count === 0 ? 4 : Math.max(12, Math.round(ratio * (chartH - 18)));
      const x = Math.round(chartX + i * slotW + (slotW - barW) / 2);
      const y = chartY + chartH - h;
      const fill = d.count === 0 ? "#1E293B" : isToday ? "url(#goalGrad)" : "url(#barGrad)";
      const delay = (i * 0.055).toFixed(2);
      const dayNum = d.date.split("-")[2];
      const countLabel =
        d.count > 0
          ? `<text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" fill="${isToday ? "#10B981" : "#E2E8F0"}" font-size="10" font-weight="${isToday ? "800" : "600"}" opacity="0.95">${d.count}</text>`
          : "";
      const glowAttr = (d.count === max14 || isToday) && d.count > 0 ? ' filter="url(#neonGlow)"' : "";
      const strokeAttr = isToday && d.count > 0 ? ' stroke="#34D399" stroke-width="1"' : "";
      return `
        <g class="bar-group" style="animation-delay:${delay}s">
          <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${fill}"${glowAttr}${strokeAttr} />
          ${countLabel}
          <text x="${x + barW / 2}" y="${chartY + chartH + 16}" text-anchor="middle" fill="${isToday ? "#10B981" : "#64748B"}" font-size="10" font-weight="${isToday ? "700" : "500"}">${dayNum}</text>
        </g>
      `;
    })
    .join("");

  // Weekday horizontal bars
  const todayWeekdayIdx = stats.todayDate ? new Date(`${stats.todayDate}T00:00:00Z`).getUTCDay() : -1;
  const todayWeekdayLabel = WEEKDAYS[todayWeekdayIdx] || "";
  const wdX = 610;
  const wdY = 236;
  const wdMaxW = 196;
  const weekdayElements = WEEKDAYS.map((label, i) => {
    const val = stats.weekdayTotals[i];
    const barLen = val === 0 ? 4 : Math.max(8, Math.round((val / stats.maxWeekdayTotal) * wdMaxW));
    const y = wdY + i * 18;
    const isPeak = label === stats.topWeekday && val > 0;
    const isTodayWd = i === todayWeekdayIdx && !isPeak;
    const fill = isPeak ? "url(#peakGrad)" : isTodayWd ? "url(#goalGrad)" : "url(#wdGrad)";
    const textFill = isPeak ? "#F472B6" : isTodayWd ? "#34D399" : "#94A3B8";
    return `
      <g>
        <text x="${wdX}" y="${y + 10}" fill="${textFill}" font-size="10.5" font-weight="${isPeak || isTodayWd ? "700" : "500"}">${label}</text>
        <rect x="${wdX + 34}" y="${y + 2}" width="${wdMaxW}" height="8" rx="4" fill="#131B2E" />
        <rect x="${wdX + 34}" y="${y + 2}" width="${barLen}" height="8" rx="4" fill="${fill}" />
        <text x="${wdX + 34 + wdMaxW + 8}" y="${y + 10}" fill="#CBD5E1" font-size="10" font-weight="600">${val}</text>
      </g>
    `;
  }).join("");

  const latest = recentCommits[0];
  const latestTag = latest ? classifyCommit(latest.message) : { tag: "LIVE", color: "#10B981" };
  const latestRepo = latest ? truncate(latest.repo, 20) : USERNAME;
  const latestSha = latest?.sha || "main";
  const latestMsg = latest ? truncate(latest.message, 52) : "Tracking real-time commits & pushes";
  const latestTime = latest ? formatCommitTimeIST(latest.date) : syncStamp;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="${W}" y2="${H}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#090D16" />
      <stop offset="50%" stop-color="#111229" />
      <stop offset="100%" stop-color="#1B1030" />
    </linearGradient>
    <linearGradient id="borderGrad" x1="0" y1="0" x2="${W}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#06B6D4" />
      <stop offset="50%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#EC4899" />
    </linearGradient>
    <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="55%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#EC4899" />
    </linearGradient>
    <linearGradient id="wdGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6366F1" />
      <stop offset="100%" stop-color="#38BDF8" />
    </linearGradient>
    <linearGradient id="peakGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#EC4899" />
      <stop offset="100%" stop-color="#FF9B50" />
    </linearGradient>
    <linearGradient id="xpGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#06B6D4" />
      <stop offset="50%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#EC4899" />
    </linearGradient>
    <linearGradient id="goalGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#10B981" />
      <stop offset="100%" stop-color="#38BDF8" />
    </linearGradient>
    <filter id="neonGlow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="3.5" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
    <style>
      text { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Ubuntu, Helvetica, Arial, sans-serif; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
      @keyframes pulseDot {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(1.28); }
      }
      @keyframes riseIn {
        0% { opacity: 0; transform: translateY(10px); }
        100% { opacity: 1; transform: translateY(0); }
      }
      @keyframes shimmer {
        0% { transform: translateX(-220px); }
        100% { transform: translateX(920px); }
      }
      .live-dot {
        transform-box: fill-box;
        transform-origin: center;
        animation: pulseDot 1.8s ease-in-out infinite;
      }
      .bar-group {
        opacity: 0;
        animation: riseIn 0.55s ease-out forwards;
      }
      .scan-line {
        animation: shimmer 4.5s linear infinite;
      }
    </style>
    <clipPath id="cardClip">
      <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="16" />
    </clipPath>
  </defs>

  <!-- Main Card Frame -->
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="16" fill="url(#bgGrad)" stroke="url(#borderGrad)" stroke-width="1.5" />

  <!-- Animated Top Shimmer Bar -->
  <g clip-path="url(#cardClip)">
    <rect class="scan-line" x="0" y="0" width="220" height="3" fill="url(#borderGrad)" opacity="0.95" />
  </g>

  <!-- Header Left: Live Status & Title -->
  <circle cx="34" cy="34" r="5" fill="#10B981" class="live-dot" filter="url(#neonGlow)" />
  <text x="48" y="38" fill="#10B981" font-size="11" font-weight="700" letter-spacing="1.4">LIVE CONTRIBUTION TRACKER</text>
  <text x="24" y="62" fill="#F8FAFC" font-size="20" font-weight="700">${escapeXml(USERNAME)} <tspan fill="#64748B" font-size="12.5" font-weight="500">• Synced ${escapeXml(syncStamp)}</tspan></text>

  <!-- Header Right: Dynamic Developer Tier + Animated XP Bar -->
  <rect x="652" y="20" width="224" height="52" rx="10" fill="#0F172A" stroke="#312E81" stroke-width="1" />
  <text x="666" y="39" fill="${stats.rank.color}" font-size="11" font-weight="700" letter-spacing="1">LVL ${stats.rank.level} • ${escapeXml(stats.rank.name)}</text>
  <text x="862" y="39" text-anchor="end" fill="#94A3B8" font-size="10.5" font-weight="600">${stats.totalContributions}/${stats.rank.next}</text>
  <rect x="666" y="50" width="196" height="8" rx="4" fill="#1E293B" />
  <rect x="666" y="50" width="${xpBarW}" height="8" rx="4" fill="url(#xpGrad)" />

  <!-- KPI Row (4 Glassmorphic Cards) -->
  <!-- KPI 1: Total Contributions -->
  <rect x="24" y="88" width="202" height="104" rx="12" fill="#0D1426" stroke="#1E3A5F" stroke-width="1" />
  <text x="40" y="111" fill="#38BDF8" font-size="10.5" font-weight="700" letter-spacing="1">TOTAL CONTRIBUTIONS</text>
  <text x="40" y="152" fill="#FFFFFF" font-size="34" font-weight="800">${stats.totalContributions}</text>
  <text x="40" y="175" fill="#94A3B8" font-size="11">${meta.publicRepos} Public Repos • ${meta.totalStars} ★ Stars</text>

  <!-- KPI 2: Current Streak + Ring -->
  <rect x="240" y="88" width="202" height="104" rx="12" fill="#0D1426" stroke="#4C1D95" stroke-width="1" />
  <text x="256" y="111" fill="#F472B6" font-size="10.5" font-weight="700" letter-spacing="1">ACTIVE STREAK</text>
  <circle cx="288" cy="146" r="22" stroke="#1E293B" stroke-width="5" fill="none" />
  <circle cx="288" cy="146" r="22" stroke="#EC4899" stroke-width="5" fill="none" stroke-linecap="round"
    stroke-dasharray="${streakCircumference.toFixed(2)}" stroke-dashoffset="${streakDashOffset}"
    transform="rotate(-90 288 146)" filter="url(#neonGlow)" />
  <text x="288" y="152" text-anchor="middle" fill="#38BDF8" font-size="16" font-weight="800">${stats.currentStreak}</text>
  <text x="322" y="142" fill="#F8FAFC" font-size="14" font-weight="700">${stats.currentStreak} Days</text>
  <text x="322" y="160" fill="#A855F7" font-size="11" font-weight="600">Best: ${stats.longestStreak} days</text>
  <text x="322" y="176" fill="#64748B" font-size="10">${escapeXml(stats.currentStreakRange)}</text>

  <!-- KPI 3: 7-Day Momentum -->
  <rect x="456" y="88" width="202" height="104" rx="12" fill="#0D1426" stroke="#312E81" stroke-width="1" />
  <text x="472" y="111" fill="#A855F7" font-size="10.5" font-weight="700" letter-spacing="1">LAST 7 DAYS</text>
  <text x="472" y="150" fill="#FFFFFF" font-size="32" font-weight="800">${stats.last7Total} <tspan fill="#64748B" font-size="12.5" font-weight="500">commits</tspan></text>
  <text x="472" y="174" fill="${stats.weeklyTrendColor}" font-size="11" font-weight="600">${escapeXml(stats.weeklyTrendLabel)}</text>

  <!-- KPI 4: Today's Pushes & Daily Goal -->
  <rect x="672" y="88" width="204" height="104" rx="12" fill="#0D1426" stroke="#065F46" stroke-width="1" />
  <text x="688" y="111" fill="#10B981" font-size="10.5" font-weight="700" letter-spacing="1">TODAY'S PROGRESS</text>
  <text x="688" y="146" fill="#FFFFFF" font-size="30" font-weight="800">${stats.todayCount} <tspan fill="#64748B" font-size="12" font-weight="500">/ ${DAILY_GOAL} goal</tspan></text>
  <rect x="688" y="157" width="166" height="7" rx="3.5" fill="#1E293B" />
  <rect x="688" y="157" width="${goalBarW}" height="7" rx="3.5" fill="url(#goalGrad)" />
  <text x="688" y="180" fill="#94A3B8" font-size="10.5">Peak Day: <tspan fill="#FF9B50" font-weight="700">${stats.peakDay.count}</tspan> (${escapeXml(formatShortDate(stats.peakDay.date))})</text>

  <!-- Bottom Left: 14-Day Commit Pulse Chart -->
  <rect x="24" y="206" width="560" height="178" rx="12" fill="#0B1120" stroke="#1E293B" stroke-width="1" />
  <text x="40" y="226" fill="#38BDF8" font-size="11.5" font-weight="700" letter-spacing="0.8">14-DAY COMMIT PULSE</text>
  <text x="568" y="226" text-anchor="end" fill="#94A3B8" font-size="11">30-Day: <tspan fill="#E2E8F0" font-weight="700">${stats.last30Total}</tspan> • Avg <tspan fill="#38BDF8" font-weight="700">${stats.dailyAvg30}/d</tspan> • <tspan fill="#10B981" font-weight="600">${stats.activeDaysYear}d active</tspan></text>
  <line x1="36" y1="346" x2="570" y2="346" stroke="#1E293B" stroke-width="1" />
  ${barElements}

  <!-- Bottom Right: Weekday Rhythm -->
  <rect x="596" y="206" width="280" height="178" rx="12" fill="#0B1120" stroke="#1E293B" stroke-width="1" />
  <text x="610" y="226" fill="#F472B6" font-size="11.5" font-weight="700" letter-spacing="0.8">WEEKDAY RHYTHM</text>
  <text x="862" y="226" text-anchor="end" fill="#94A3B8" font-size="10.5">Peak: <tspan fill="#FF9B50" font-weight="700">${escapeXml(stats.topWeekday)}</tspan>${todayWeekdayLabel ? ` • Today: <tspan fill="#34D399" font-weight="700">${escapeXml(todayWeekdayLabel)}</tspan>` : ""}</text>
  ${weekdayElements}

  <!-- Live Latest Push Spotlight Bar -->
  <rect x="24" y="398" width="852" height="50" rx="12" fill="#0B1120" stroke="#1E293B" stroke-width="1" />
  <circle cx="44" cy="423" r="4" fill="#10B981" class="live-dot" />
  <text x="56" y="427" fill="#10B981" font-size="10" font-weight="700" letter-spacing="1">LATEST PUSH</text>
  <rect x="138" y="411" width="66" height="22" rx="6" fill="#111C33" stroke="${latestTag.color}" stroke-width="0.9" />
  <text x="171" y="426" text-anchor="middle" fill="${latestTag.color}" font-size="9.5" font-weight="700" letter-spacing="0.6">${escapeXml(latestTag.tag)}</text>
  <text x="216" y="427" fill="#38BDF8" font-size="12" font-weight="700">${escapeXml(latestRepo)}</text>
  <rect x="352" y="411" width="68" height="22" rx="6" fill="#172036" stroke="#334155" stroke-width="1" />
  <text x="386" y="426" text-anchor="middle" fill="#A855F7" class="mono" font-size="11" font-weight="700">${escapeXml(latestSha)}</text>
  <text x="432" y="427" fill="#E2E8F0" font-size="11.5" font-weight="500">${escapeXml(latestMsg)}</text>
  <text x="862" y="427" text-anchor="end" fill="#94A3B8" font-size="10.5" font-weight="600">${escapeXml(latestTime)}</text>
</svg>`;
}

function buildReadmeLiveSection(stats, recentCommits, meta, svgFileName = "live-tracker.svg") {
  const commitRows =
    recentCommits.length > 0
      ? recentCommits
          .map((c) => {
            const cls = classifyCommit(c.message);
            const commitDayLocal = c.date ? getLocalTodayDate(new Date(c.date)) : "";
            const isTodayCommit = commitDayLocal && commitDayLocal === stats.todayDate;
            const timeText = formatCommitTimeIST(c.date);
            const displayTime = isTodayCommit ? `🔥 ${timeText}` : timeText;
            return `| [**${escapeMd(c.repo)}**](${c.repoUrl}) | ${cls.md} | ${escapeMd(truncate(c.message, 56))} | [\`${c.sha}\`](${c.url}) | ${displayTime} |`;
          })
          .join("\n")
      : `| [**${USERNAME}**](https://github.com/${USERNAME}) | 🚀 push | Building new projects & pushing commits | — | Live |`;

  const streakBadge = `https://img.shields.io/badge/LIVE_STREAK-${stats.currentStreak}_DAYS-EC4899?style=for-the-badge&logo=github&logoColor=white`;
  const totalBadge = `https://img.shields.io/badge/TOTAL_CONTRIBUTIONS-${stats.totalContributions}-8B5CF6?style=for-the-badge&logo=git&logoColor=white`;
  const weekBadge = `https://img.shields.io/badge/LAST_7_DAYS-${stats.last7Total}_COMMITS-06B6D4?style=for-the-badge&logo=githubactions&logoColor=white`;
  const todayBadge = `https://img.shields.io/badge/TODAY-${stats.todayCount}_PUSHES-10B981?style=for-the-badge&logo=rocket&logoColor=white`;
  const starsBadge = `https://img.shields.io/badge/STARS_EARNED-${meta.totalStars}-F59E0B?style=for-the-badge&logo=starship&logoColor=white`;

  return `<!-- LIVE-TRACKER:START -->
<p align="center">
  <img src="${totalBadge}" alt="Total Contributions" />
  <img src="${streakBadge}" alt="Live Streak" />
  <img src="${weekBadge}" alt="Last 7 Days Commits" />
  <img src="${todayBadge}" alt="Today Pushes" />
  <img src="${starsBadge}" alt="Stars Earned" />
</p>

<p align="center">
  <img src="./assets/${svgFileName}" width="100%" alt="Live GitHub Contribution Tracker HUD" />
</p>

<h3 align="center">⚡ Live Recent Commits & Pushes</h3>

<div align="center">

| Repository | Type | Latest Commit | SHA | Timestamp (IST) |
| :--- | :---: | :--- | :---: | :---: |
${commitRows}

</div>

<p align="center">
  <sub>🟢 <b>Auto-Synced Live</b> on every push &amp; every 15 minutes via GitHub Actions • Last sync: <b>${formatIST(new Date())}</b></sub>
</p>
<!-- LIVE-TRACKER:END -->`;
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  let days = [];
  let totalContributions = 0;
  let repos = [];
  let publicRepos = 0;
  let totalStars = 0;

  const hasFullPat = Boolean(process.env.GH_PAT);
  const todayLocal = getLocalTodayDate();
  const [gqlUser, publicCal, publicRepoSummary] = await Promise.all([
    fetchGraphQLContributions().catch(() => null),
    fetchPublicCalendarFallback().catch(() => null),
    hasFullPat ? Promise.resolve(null) : fetchPublicReposFallback().catch(() => null),
  ]);

  if (gqlUser) {
    const cal = gqlUser.contributionsCollection.contributionCalendar;
    const gqlDays = cal.weeks
      .flatMap((w) =>
        w.contributionDays.map((d) => ({
          date: d.date,
          count: d.contributionCount,
          weekday: d.weekday,
        }))
      )
      .filter((d) => d.date <= todayLocal);

    // Merge GraphQL calendar with IST-aware public calendar per date so neither
    // private contributions (from GH_PAT) nor post-midnight IST commits are missed
    const mergedByDate = new Map();
    for (const d of gqlDays) {
      mergedByDate.set(d.date, d);
    }
    if (publicCal?.days?.length) {
      for (const d of publicCal.days) {
        if (d.date > todayLocal) continue;
        const prev = mergedByDate.get(d.date);
        if (!prev || d.count > prev.count) {
          mergedByDate.set(d.date, d);
        }
      }
    }
    days = Array.from(mergedByDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    totalContributions = days.reduce((sum, d) => sum + d.count, 0);

    const gqlRepos = gqlUser.repositories.nodes.map((r) => ({
      name: r.name,
      url: r.url,
      stars: r.stargazerCount,
      pushedAt: r.pushedAt,
      isPrivate: r.isPrivate,
    }));

    if (publicRepoSummary?.repos?.length) {
      const merged = new Map();
      for (const r of gqlRepos) merged.set(r.name, r);
      for (const r of publicRepoSummary.repos) {
        if (!merged.has(r.name)) {
          merged.set(r.name, r);
        }
      }
      repos = Array.from(merged.values()).sort((a, b) => {
        const ta = a.pushedAt ? new Date(a.pushedAt).getTime() : 0;
        const tb = b.pushedAt ? new Date(b.pushedAt).getTime() : 0;
        return tb - ta;
      });
      publicRepos = Math.max(
        repos.filter((r) => !r.isPrivate).length,
        publicRepoSummary.publicRepos || 0
      );
      totalStars = Math.max(
        repos.reduce((s, r) => s + (r.stars || 0), 0),
        publicRepoSummary.totalStars || 0
      );
    } else {
      repos = gqlRepos;
      publicRepos = repos.filter((r) => !r.isPrivate).length;
      totalStars = repos.reduce((s, r) => s + (r.stars || 0), 0);
    }
  } else {
    const calendar = publicCal || (await fetchPublicCalendarFallback());
    const repoSummary = publicRepoSummary || (await fetchPublicReposFallback());
    days = calendar.days;
    totalContributions = calendar.totalContributions;
    publicRepos = repoSummary.publicRepos;
    repos = repoSummary.repos;
    totalStars = repoSummary.totalStars;
  }

  const recentCommits = await fetchRecentCommits(repos);
  const stats = computeStats(days, totalContributions);
  const meta = { publicRepos, totalStars };

  const statePath = path.join(ASSETS_DIR, "tracker-state.json");
  const trackerSvgPath = path.join(ASSETS_DIR, "live-tracker.svg");

  const nextState = {
    totalContributions: stats.totalContributions,
    todayCount: stats.todayCount,
    todayDate: stats.todayDate,
    currentStreak: stats.currentStreak,
    longestStreak: stats.longestStreak,
    last7Total: stats.last7Total,
    last30Total: stats.last30Total,
    publicRepos: meta.publicRepos,
    totalStars: meta.totalStars,
    latestCommitSha: recentCommits[0]?.sha || "",
    recentShas: recentCommits.map((c) => c.sha).join(","),
  };

  const revTag = `${stats.totalContributions}-${stats.currentStreak}-${stats.last7Total}-${stats.todayCount}-${recentCommits[0]?.sha || "0"}`.replace(/[^a-zA-Z0-9_-]/g, "");
  const versionedSvgName = `live-tracker-${revTag}.svg`;
  const versionedSvgPath = path.join(ASSETS_DIR, versionedSvgName);

  const forceUpdate = process.env.FORCE_UPDATE === "true";
  const readmePointsToCurrentSvg =
    fs.existsSync(README_PATH) &&
    fs.readFileSync(README_PATH, "utf8").includes(`./assets/${versionedSvgName}`);
  const assetsExist = fs.existsSync(trackerSvgPath) && fs.existsSync(versionedSvgPath) && readmePointsToCurrentSvg;

  if (!forceUpdate && assetsExist && fs.existsSync(statePath)) {
    try {
      const prevState = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (JSON.stringify(prevState) === JSON.stringify(nextState)) {
        console.log("No new GitHub contributions or commits detected — skipping update to keep git history clean.");
        return;
      }
    } catch {
      // Proceed to regenerate if state file is invalid
    }
  }

  // Remove stale versioned SVG files so the repo stays clean while every update gets a fresh uncached URL
  for (const file of fs.readdirSync(ASSETS_DIR)) {
    if (/^live-tracker-.+\.svg$/.test(file) && file !== versionedSvgName) {
      fs.unlinkSync(path.join(ASSETS_DIR, file));
    }
  }

  // Write live animated tracker SVGs & state snapshot
  const svgContent = buildLiveTrackerSvg(stats, meta, recentCommits);
  fs.writeFileSync(trackerSvgPath, svgContent, "utf8");
  fs.writeFileSync(versionedSvgPath, svgContent, "utf8");
  fs.writeFileSync(statePath, JSON.stringify(nextState, null, 2) + "\n", "utf8");

  // Update README between markers if present
  if (fs.existsSync(README_PATH)) {
    let readme = fs.readFileSync(README_PATH, "utf8");
    const markerRegex = /<!-- LIVE-TRACKER:START -->[\s\S]*?<!-- LIVE-TRACKER:END -->/;
    const newSection = buildReadmeLiveSection(stats, recentCommits, meta, versionedSvgName);
    if (markerRegex.test(readme)) {
      readme = readme.replace(markerRegex, newSection);
    }
    if (fs.existsSync(path.join(ASSETS_DIR, "header-banner.svg"))) {
      readme = readme.replace(
        /https:\/\/capsule-render\.vercel\.app\/api\?type=venom[^"]*/,
        "./assets/header-banner.svg"
      );
    }
    readme = readme.replace(
      /(capsule-render\.vercel\.app\/api\?type=waving[^"]*fontAlignY=)68\b/,
      "$176"
    );
    fs.writeFileSync(README_PATH, readme, "utf8");
  }

  console.log(
    `Updated live contribution tracker for ${USERNAME}: ${stats.totalContributions} total, ${stats.currentStreak}d streak, ${stats.last7Total} in 7d, ${stats.todayCount} today, ${recentCommits.length} recent commits.`
  );
}

main().catch((err) => {
  console.error("Failed to update live contribution tracker:", err);
  process.exit(1);
});
