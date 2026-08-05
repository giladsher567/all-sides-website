import { createClient } from "@supabase/supabase-js";

// לקוח צד-שרת עם service role (גישה מלאה). לשימוש רק ב-API routes / job,
// לעולם לא נחשף ללקוח. המפתחות מגיעים מ-env vars בלבד.
export function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Missing Supabase env vars (URL / SERVICE_ROLE_KEY)");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}
