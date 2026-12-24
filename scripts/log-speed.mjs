#!/usr/bin/env node
/**
 * Slowest pages and API calls in a server log.
 *
 *   node scripts/log-speed.mjs < server.log
 *
 * Reads the [request] and [speed] lines (docs/agents/request-log.md).
 */
import { pathToFileURL } from "node:url";

/** Ids in an address, so every member's page counts as one page. */
const sameKind = (path) => path.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "[id]");

const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

export function summarize(text) {
  const groups = { request: new Map(), speed: new Map() };
  for (const line of text.split("\n")) {
    const found = line.match(/\[(request|speed)\] (\{.*\})/);
    if (!found) continue;
    let entry;
    try { entry = JSON.parse(found[2]); } catch { continue; }
    const value = found[1] === "request" ? entry.ms : entry.lcp ?? entry.fcp;
    if (typeof value !== "number" || typeof entry.path !== "string") continue;
    const name = found[1] === "request" ? `${entry.method} ${sameKind(entry.path)}` : sameKind(entry.path);
    const group = groups[found[1]];
    group.set(name, [...(group.get(name) ?? []), value]);
  }
  const rows = (group) => [...group].map(([name, values]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return { name, times: sorted.length, usual: at(sorted, 0.5), slow: at(sorted, 0.95) };
  }).sort((a, b) => b.slow - a.slow);
  return { requests: rows(groups.request), pages: rows(groups.speed) };
}

function print(title, rows) {
  console.log(`\n${title}`);
  if (rows.length === 0) return console.log("  nothing in this log");
  console.log("  usual ms  slow ms  times  ");
  for (const r of rows.slice(0, 20)) {
    console.log(`  ${String(r.usual).padStart(8)} ${String(r.slow).padStart(8)} ${String(r.times).padStart(6)}  ${r.name}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  const { requests, pages } = summarize(text);
  print("Pages, until the biggest part shows in the browser", pages);
  print("Requests, on the server", requests);
}
