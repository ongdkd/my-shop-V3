// shop-status — for ตั้งค่าร้าน → ระบบอัตโนมัติ: which automations have the secrets they need.
// Answers yes / no per secret, never a value or a part of one. Admins only (is_admin(), the
// same check the web app uses). Secrets are shared by every function in the project, so this
// sees the same ones verify-slip, sheets-sync, iship and faye-chat use.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json" } });
const has = (name: string) => (Deno.env.get(name) ?? "").trim().length > 0;
function serviceAccount() { // sheets-sync needs both fields of the JSON key
  try {
    const sa = JSON.parse(Deno.env.get("GOOGLE_SERVICE_ACCOUNT") || "{}");
    return !!(sa && sa.client_email && sa.private_key);
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) return reply({ ok: false, message: "สำหรับแอดมินเท่านั้น" });
  return reply({
    ok: true,
    slip: has("SLIPOK_API_KEY") && has("SLIPOK_BRANCH_ID"),             // verify-slip
    sheets: serviceAccount() && has("SHEETS_SYNC_KEY"),                 // sheets-sync (and its timer)
    iship: has("ISHIP_TOKEN"),                                          // iship
    ishipHook: has("ISHIP_WEBHOOK_KEY"),                                // iShip's parcel updates
    gemini: has("GEMINI_API_KEY"),                                      // faye-chat
  });
});
