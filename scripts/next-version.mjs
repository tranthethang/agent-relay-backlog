#!/usr/bin/env node
// Next X.M.Z version from git tags and the month in Asia/Ho_Chi_Minh.
// Same rule as agent-relay scripts/maint/next-version.ts.
// Usage: node scripts/next-version.mjs [--major] [--now <ISO date>]
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const TAG = /^v(0|[1-9]\d*)\.([1-9]|1[0-2])\.(\d|[1-9]\d)$/;

function parseTag(tag) {
  const match = TAG.exec(tag);
  if (!match) throw new Error(`tag ${tag} does not match vX.M.Z`);
  return match.slice(1).map(Number);
}

const compare = (left, right) => left[0] - right[0] || left[1] - right[1] || left[2] - right[2];

function monthInHoChiMinh(now) {
  if (Number.isNaN(now.getTime())) throw new Error("--now is not a date");
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Ho_Chi_Minh", month: "numeric" });
  return Number(format.format(now));
}

function nextVersion(tags, now, major) {
  const month = monthInHoChiMinh(now);
  const highest = tags.map(parseTag).sort(compare).at(-1);
  if (!highest) return `0.${month}.0`;
  const [x, m, z] = highest;
  const next = major ? [x + 1, month, 0] : [x, month, m === month ? z + 1 : 0];
  if (next[2] > 99) throw new Error("Z would pass 99");
  if (compare(next, highest) <= 0) {
    throw new Error("version is not higher than the highest tag; set major");
  }
  return next.join(".");
}

try {
  const { values } = parseArgs({
    options: { major: { type: "boolean" }, now: { type: "string" } },
  });
  const tags = execFileSync("git", ["tag", "-l", "v*"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  const now = values.now === undefined ? new Date() : new Date(values.now);
  console.log(nextVersion(tags, now, values.major === true));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
