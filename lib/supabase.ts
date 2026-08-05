import { createClient } from "@supabase/supabase-js";

// לקוח קריאה-בלבד — זה מה שהאתר משתמש בו.
// מפתח anon כפוף ל-RLS: יש לו SELECT על טבלאות התוכן ותו לא (ראה supabase/schema.sql).
// גם אם הוא ידלוף, אי אפשר לכתוב או למחוק איתו.
export function supabaseAnon() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Missing Supabase env vars (URL / ANON_KEY)");
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false },
  });
}

// לקוח עם service role — עוקף RLS לגמרי, גישה מלאה לכתיבה ומחיקה.
// רק ל-ingestion (GitHub Actions) ול-endpoint הידני. לעולם לא נחשף ללקוח,
// ואין צורך להגדיר את המפתח הזה באירוח האתר.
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
