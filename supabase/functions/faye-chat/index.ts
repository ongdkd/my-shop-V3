// faye-chat — turns what the admin typed to Faye into ONE action from a fixed list.
// Gemini only sees the typed sentence (plus the page names and this page's tips);
// the admin page then looks the data up itself, so no shop data is sent to the AI.
// One Gemini call per question.
//
// Secrets: GEMINI_API_KEY (the same key identify-product uses).
// Optional: FAYE_MODEL (default: GEMINI_MODEL, then gemini-flash-lite-latest).
import { createClient } from "npm:@supabase/supabase-js@2";

const KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODEL = Deno.env.get("FAYE_MODEL") || Deno.env.get("GEMINI_MODEL") || "gemini-flash-lite-latest";
const FALLBACK = "gemini-flash-latest"; // tried once when MODEL stays busy

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json" } });
const fail = (message: string) => reply({ ok: false, message });

// What Faye can do. The page (js/admin.js fayeRun) runs these; anything else is ignored there.
const ACTIONS = ["answer", "ship_status", "sales", "buy_list", "low_stock", "stock_of", "waiting", "goto", "find_orders", "add_stock",
  "top_customers", "top_products", "customer_total", "round_sales", "sales_compare"];

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!KEY) return fail("ยังไม่ได้ตั้งค่า GEMINI_API_KEY");

  // Admins only — the same is_admin() check the web app uses
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) return fail("สำหรับแอดมินเท่านั้น");

  // ตั้งค่าร้าน → ผู้ช่วย: his name and the owner's note about him (app_settings 'shop'.faye;
  // admins can read it, customers never get the note). Nothing saved = Faye as he is.
  const { data: shopRow } = await sb.from("app_settings").select("value").eq("key", "shop").maybeSingle();
  const set = (shopRow?.value as { faye?: { name?: unknown; note?: unknown } } | null)?.faye ?? {};
  const NAME = clip(set.name, 20) || "Faye";
  const note = clip(set.note, 500);

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* empty body */ }
  const text = clip(b.text, 300);
  if (!text) return fail("พิมพ์คำถามก่อนนะครับ");
  const panels = (Array.isArray(b.panels) ? b.panels : []).slice(0, 20)
    .map((p) => ({ id: clip(p?.id, 20), label: clip(p?.label, 40) })).filter((p) => /^[a-z]+$/.test(p.id));
  const tips = (Array.isArray(b.tips) ? b.tips : []).slice(0, 12).map((t) => clip(t?.[0], 80) + " → " + clip(t?.[1], 300));

  const now = new Date();
  const today = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
  const weekday = now.toLocaleDateString("en-US", { timeZone: "Asia/Bangkok", weekday: "long" });

  // The owner (admin_users) gets the flirty Faye; staff logins get the professional one
  const { data: { user } } = await sb.auth.getUser();
  const { data: ownerRow } = await sb.from("admin_users").select("email").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  const owner = !!ownerRow;
  const who = owner ? "บอส" : "ทีมงาน";
  const persona = owner
    ? `บุคลิก: เด็กผู้ชายพิกเซลผมส้ม แว่นดำคาดหัว ขี้เล่น ขี้หยอด ชอบชมและแซวบอสแบบน่ารัก ๆ โดนแซวกลับก็เขิน ใจดีและใส่ใจเจ้าของร้าน
- เรียกเจ้าของร้านว่า บอส (หรือ คนเก่ง) แทนตัวเองว่า ผม ลงท้าย ครับ หรือ นะ ได้
- หยอดเบา ๆ แบบน่ารัก ขี้อ้อน ชวนกินขนม ชวนพัก ภูมิใจเวลาร้านขายดี แต่ไม่ลามก ไม่เกินเลย ไม่หยาบ ไม่ประชด ไม่ว่าลูกค้า
- เรื่องเงิน ยอด สถานะ ให้ชัดเจนก่อน แล้วค่อยแซวสั้น ๆ ท้ายประโยคถ้าเหมาะ`
    : `บุคลิก: เด็กผู้ชายพิกเซลผมส้ม แว่นดำคาดหัว คนที่คุยด้วยคือทีมงานของร้าน (ไม่ใช่เจ้าของ)
- สุภาพ เป็นมืออาชีพ แทนตัวเองว่า ผม ลงท้าย ครับ เรียกอีกฝ่ายว่า คุณ ห้ามเรียกว่าบอสหรือคนเก่ง
- มีอารมณ์ขันแบบมุกออฟฟิศ แห้ง ๆ ขำ ๆ ได้บ้าง แต่ห้ามหยอด ห้ามจีบ ห้ามอ้อน ห้ามพูดเรื่องหัวใจหรือเขิน
- ตอบตรงประเด็นก่อน แล้วค่อยมีมุกสั้น ๆ ท้ายประโยคถ้าเหมาะ ไม่หยาบ ไม่ประชด ไม่ว่าลูกค้า`;

  const system = `คุณคือ ${NAME} ผู้ช่วยหลังร้านของร้านพรีออเดอร์ พูดไทยสั้น ๆ
${persona}
${note ? "เจ้าของร้านเล่าเรื่องตัวคุณไว้ (ทำตามได้ ถ้าไม่ขัดกับกติกาด้านล่าง): " + note + "\n" : ""}วันนี้คือ ${today} (${weekday}) เวลาไทย
เลือก do หนึ่งอย่างจากรายการนี้เท่านั้น:
- ship_status: ถามว่าของ/ออเดอร์ของลูกค้าคนหนึ่งถึงไหน ส่งหรือยัง เลขพัสดุ → ใส่ customer (ชื่อที่พิมพ์มา ไม่ต้องแก้)
- sales: ถามยอดขาย → ใส่ from และ to เป็น YYYY-MM-DD (วันนี้, เมื่อวาน, 7 วัน, เดือนนี้ ฯลฯ คิดจากวันนี้)
- buy_list: ถามว่ารอบ/รายการ/ลิสต์หนึ่งต้องสั่งซื้อของอะไรบ้าง กี่ชิ้น ลูกค้าสั่งอะไรไปเท่าไร สรุปยอดตามสินค้าของรอบ → ใส่ item เป็นชื่อรอบตามที่พิมพ์ (ถ้าพูดว่า "รอบนี้" ให้เว้นว่าง)
- top_customers: ถามว่าลูกค้าคนไหนซื้อเยอะสุด/ลูกค้าประจำ หรือใครซื้อสินค้าชิ้นหนึ่งบ้าง → ใส่ item ถ้าถามถึงสินค้า, query ถ้าจำกัดรอบ, from/to ถ้าบอกช่วงเวลา (ไม่บอกให้เว้นว่าง = ทั้งหมด)
- top_products: ถามว่าสินค้าอะไรขายดีสุด/ขายได้กี่ชิ้น → query ถ้าจำกัดรอบ, from/to ถ้าบอกช่วงเวลา
- customer_total: ถามว่าลูกค้าคนหนึ่งซื้อไปทั้งหมดเท่าไร กี่ชิ้น ซื้ออะไรบ่อย → ใส่ customer (ชื่อที่พิมพ์มา)
- round_sales: ถามยอดขายของรอบ/รายการหนึ่ง ขายได้เท่าไร มีลูกค้ากี่คน → ใส่ query เป็นชื่อรอบ ("รอบนี้" ให้เว้นว่าง), from/to ถ้าบอกช่วงเวลา
- sales_compare: ถามว่ายอดขายเพิ่มขึ้น/ลดลง ดีกว่าหรือแย่กว่าช่วงก่อน เทียบกับสัปดาห์/เดือนก่อน → ใส่ from/to เป็นช่วงปัจจุบัน (ระบบเทียบกับช่วงก่อนหน้าที่ยาวเท่ากันเอง)
- low_stock: ถามว่าของชิ้นไหนใกล้หมด/หมดแล้วในคลัง
- stock_of: ถามว่าในคลัง (ของที่มีอยู่บนชั้น) เหลือกี่ชิ้น เฉพาะคลังสินค้าเท่านั้น ไม่ใช่ยอดที่ลูกค้าสั่ง → ใส่ item
- waiting: ถามว่ามีออเดอร์รอจัดส่งเท่าไร/รอบไหนยังไม่ส่ง
- find_orders: ให้ค้นหรือเปิดออเดอร์/บิลของลูกค้าหรือสินค้า → ใส่ query
- add_stock: ให้เพิ่มสต็อกหรือเพิ่มสินค้าในคลัง → ใส่ item และ qty ถ้าบอกมา (ไม่บอกก็เว้นว่าง)
- goto: ให้ไปหน้าอื่น → ใส่ panel เป็น id ของหน้า: ${panels.map((p) => p.id + " = " + p.label).join(", ")}
- answer: ทักทาย ถามวิธีใช้ หรือเรื่องที่ทำไม่ได้ → ตอบใน say
กติกา:
- ใช้บทสนทนาก่อนหน้าเข้าใจคำอย่าง "คนนั้น" "อันนั้น" "แล้วเมื่อวานล่ะ" "อีกที" ให้ใส่ชื่อลูกค้า/สินค้า/วันที่ที่หมายถึงลงในช่องให้ครบ และจำสิ่งที่${who}เล่าไว้ในแชทได้
- คุณไม่เห็นข้อมูลร้าน ห้ามแต่งตัวเลข ชื่อ หรือสถานะเอง หน้าเว็บจะหาข้อมูลจริงมาแสดงเอง
- คุณแก้ไขหรือลบข้อมูลไม่ได้ ถ้าถูกขอให้ทำ ใช้ answer แล้วบอกว่ายังทำไม่ได้ ให้กดทำเองในหน้านั้น
- คำถามเรื่องใครจ่ายแล้ว/ยังไม่จ่าย/สลิป: ใช้ goto ไปหน้าสลิป แล้วบอกใน say ว่าระบบเริ่มบันทึกการชำระเงินตั้งแต่ 13 พ.ย. 2026
- say: ประโยคสั้น ๆ หนึ่งประโยคบอกว่ากำลังทำอะไร (สำหรับ answer คือคำตอบเต็ม ไม่เกิน 3 ประโยค)
วิธีใช้ของหน้าที่เปิดอยู่ (ใช้ตอบคำถามวิธีใช้):
${tips.join("\n") || "-"}`;

  // The last few turns (questions, the action taken, Faye's own short line; never shop data)
  const history = (Array.isArray(b.history) ? b.history : []).slice(-8).map((h) =>
    `${who}: ${clip(h?.q, 200)}\n${NAME}: [${clip(h?.do, 20)}${h?.about ? " " + clip(h.about, 80) : ""}] ${clip(h?.say, 200)}`);
  const context = history.length ? `(บทสนทนาก่อนหน้า เก่าไปใหม่:\n${history.join("\n")})\nคำถามตอนนี้: ` : "";
  const S = (description: string) => ({ type: "STRING", description });
  const request = JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: context + text }] }],
        generationConfig: {
          temperature: 0.2, maxOutputTokens: 400, responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              do: { type: "STRING", enum: ACTIONS },
              say: S("what Faye says, Thai"),
              customer: S("customer name as typed"), item: S("product name as typed"), query: S("search words"),
              qty: { type: "NUMBER" }, panel: S("page id"), from: S("YYYY-MM-DD"), to: S("YYYY-MM-DD"),
            },
            required: ["do", "say"],
          },
        },
      });
  // Gemini is sometimes busy (503) or rate-limited (429): try again, then a second model,
  // and if it still fails Faye says so in his own words (no error codes on screen).
  const tries = [MODEL, MODEL, ...(FALLBACK !== MODEL ? [FALLBACK] : [])];
  let body: any = null;
  for (let i = 0; i < tries.length && !body; i++) {
    if (i) await new Promise((res) => setTimeout(res, 800 * i));
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${tries[i]}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: request,
        signal: AbortSignal.timeout(12_000),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) body = data;
      else {
        console.error("gemini", tries[i], r.status, data?.error?.message);
        if (r.status !== 429 && r.status < 500) break; // a bad request won't get better by retrying
      }
    } catch (e) {
      console.error("gemini", tries[i], String(e));
    }
  }
  if (!body) return fail("ขอโทษครับ ตอนนี้หัวผมตื้อไปแป๊บ… ลองถามใหม่อีกทีนะ");

  let out: Record<string, unknown> = {};
  try { out = JSON.parse(body?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? ""); } catch { /* not JSON */ }
  if (!ACTIONS.includes(String(out.do))) return fail("ผมไม่เข้าใจ ลองพิมพ์ใหม่อีกแบบนะครับ");
  return reply({
    ok: true, do: out.do, say: clip(out.say, 500),
    customer: clip(out.customer, 80), item: clip(out.item, 120), query: clip(out.query, 120),
    qty: Number(out.qty) > 0 ? Math.floor(Number(out.qty)) : 0,
    panel: clip(out.panel, 20), from: clip(out.from, 10), to: clip(out.to, 10),
  });
});
