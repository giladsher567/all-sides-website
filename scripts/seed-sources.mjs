// טעינת המקורות מ-lib/sources.json ל-Supabase — מצטבר (upsert לפי שם):
// מעדכן מקורות קיימים, מוסיף חדשים, בלי למחוק (שומר על FK של כתבות).
// הרצה: node scripts/seed-sources.mjs   (או npm run seed)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) process.env[m[1]] = m[2].trim();
}

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "sources.json"), "utf8"));
const row = (s) => ({
  name: s.name,
  url: s.url,
  rss_url: Array.isArray(s.rss_url) ? JSON.stringify(s.rss_url) : s.rss_url,
  bias_security: s.bias_security,
  sector: s.sector,
  ownership: s.ownership || "",
  confidence: s.confidence,
  // פידי Google News הם RSS; התנהגות ניקוי-סיומת נגזרת מה-URL (news.google.com)
  access: s.access === "gnews" ? "rss" : s.access,
  active: s.active !== false,
});

const { data: existing, error: exErr } = await db.from("sources").select("id, name");
if (exErr) { console.error("✗ גישה לטבלת sources נכשלה:", exErr.message); process.exit(1); }
const idByName = new Map((existing || []).map((s) => [s.name, s.id]));

let updated = 0, inserted = 0;
const toInsert = [];
for (const s of sources) {
  const id = idByName.get(s.name);
  if (id) {
    const { error } = await db.from("sources").update(row(s)).eq("id", id);
    if (error) { console.error(`✗ עדכון ${s.name}:`, error.message); process.exit(1); }
    updated++;
  } else {
    toInsert.push(row(s));
  }
}
if (toInsert.length) {
  const { error } = await db.from("sources").insert(toInsert);
  if (error) { console.error("✗ הכנסה:", error.message); process.exit(1); }
  inserted = toInsert.length;
}

console.log(`✓ עודכנו ${updated}, נוספו ${inserted}. סה"כ ${sources.length} מקורות ב-json.`);
if (inserted) console.log("  חדשים:", toInsert.map((r) => r.name).join(", "));
