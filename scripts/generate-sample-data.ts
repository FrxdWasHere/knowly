/**
 * Build-time script: generates sample profile JSON for the dev hatch.
 * Run via `npm run generate:sample-data` or as part of the build.
 * Output: public/sample-profile.json, public/sample-social.json, public/sample-notebooks.json
 */
import { buildSampleProfile } from "@/lib/sample-profile";
import { buildSampleSocial } from "@/lib/sample-social";
import { buildSampleNotebooks } from "@/lib/sample-notebooks";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PROJECT_ROOT = resolve(__dirname, "..");
const PUBLIC_DIR = resolve(PROJECT_ROOT, "public");

function ensureDir(dir: string) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function main() {
  const now = Date.now();
  console.log("[generate-sample-data] Building sample profile...");

  const profile = buildSampleProfile(now);
  console.log(
    `[generate-sample-data] Profile: ${profile.decks.length} decks, ${profile.courses.length} courses, ${profile.modules.length} modules`,
  );

  ensureDir(PUBLIC_DIR);
  writeFileSync(resolve(PUBLIC_DIR, "sample-profile.json"), JSON.stringify(profile));
  console.log(`[generate-sample-data] Wrote public/sample-profile.json`);
  if (process.argv.includes("--profile-only")) return;

  console.log("[generate-sample-data] Building sample social...");
  const social = buildSampleSocial(now);
  console.log(
    `[generate-sample-data] Social: ${social.profiles.length} profiles, ${social.friendships.length} friendships, ${social.threads.length} threads, ${social.messages.length} messages`,
  );

  writeFileSync(resolve(PUBLIC_DIR, "sample-social.json"), JSON.stringify(social));
  console.log(`[generate-sample-data] Wrote public/sample-social.json`);

  console.log("[generate-sample-data] Building sample notebooks...");
  const notebooks = buildSampleNotebooks(now);
  console.log(`[generate-sample-data] Notebooks: ${notebooks.length} bundles`);

  writeFileSync(resolve(PUBLIC_DIR, "sample-notebooks.json"), JSON.stringify(notebooks));
  console.log(`[generate-sample-data] Wrote public/sample-notebooks.json`);

  console.log("[generate-sample-data] Done.");
}

main();
