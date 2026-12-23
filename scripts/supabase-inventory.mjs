#!/usr/bin/env node
/**
 * Supabase baseline prep: inventory what this repo references, without any
 * database access. Scans client code (.from/.rpc/realtime table:), the
 * hand-maintained generated types, and supabase/migrations DDL, then prints
 * the gap: objects the client uses that no repo migration creates.
 *
 * Usage: node scripts/supabase-inventory.mjs [--json]
 * Read-only. Never reads env files, keys, or a dump.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.includes(".test.")) out.push(path);
  }
  return out;
}

const tables = new Map();
const rpcs = new Map();
const realtime = new Set();
const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

for (const file of walk(join(root, "src"))) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/\.from\(["']([a-z_]+)["']\)/g)) bump(tables, m[1]);
  for (const m of text.matchAll(/\.rpc\(["']([a-z_]+)["']/g)) bump(rpcs, m[1]);
  for (const m of text.matchAll(/table:\s*["']([a-z_]+)["']/g)) realtime.add(m[1]);
  // Chunk table is reached through a typed helper, not a literal .from().
  if (text.includes('"user_app_state_chunks"')) bump(tables, "user_app_state_chunks");
}

const typesText = readFileSync(join(root, "src/integrations/supabase/types.ts"), "utf8");
const typedTables = [...typesText.matchAll(/^ {6}([a-z_]+): \{\n {8}Row:/gm)].map((m) => m[1]);
const typedFuncs = [...typesText.matchAll(/^ {6}([a-z_]+): \{\n {8}Args:/gm)].map((m) => m[1]);

const migrationDir = join(root, "supabase/migrations");
const migrations = readdirSync(migrationDir)
  .filter((n) => n.endsWith(".sql"))
  .sort();
const ddl = migrations.map((n) => readFileSync(join(migrationDir, n), "utf8")).join("\n");
const createdTables = [
  ...new Set(
    [...ddl.matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  ),
].sort();
const createdFuncs = [
  ...new Set(
    [...ddl.matchAll(/create (?:or replace )?function (?:public\.)?([a-z_]+)/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  ),
].sort();

const inventory = {
  clientTables: [...tables.keys()].sort(),
  clientRpcs: [...rpcs.keys()].sort(),
  realtimeTables: [...realtime].sort(),
  typedTables: typedTables.sort(),
  typedFuncs: typedFuncs.sort(),
  migrations,
  createdTables,
  createdFuncs,
  gapTables: [...tables.keys()].filter((t) => !createdTables.includes(t)).sort(),
  gapRpcs: [...rpcs.keys()].filter((f) => !createdFuncs.includes(f)).sort(),
  typedButUnusedTables: typedTables.filter((t) => !tables.has(t)).sort(),
  usedButUntypedTables: [...tables.keys()].filter((t) => !typedTables.includes(t)).sort(),
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(inventory, null, 2));
} else {
  for (const [key, value] of Object.entries(inventory)) {
    console.log(`${key} (${value.length}): ${value.join(", ")}`);
  }
}
