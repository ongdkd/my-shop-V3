// sheets-sync — writes the website's orders into the status Google Sheet:
// one row per item, in the tab of the quarter it was ordered in
// ("เดือนตุลาคม-ธันวาคม 2026"; a new quarter gets a new tab), with its current
// status and tracking number. Rows are found again by the order id in the
// "รหัสเว็บ" column, so later runs update them. A row typed by hand for the same
// customer + product is claimed instead of adding a second one (see plan.ts).
// Edits made in the sheet to rows this function added are overwritten — except
// shipping: a row marked จัดส่งแล้ว / given a parcel number in the sheet marks the
// website's order shipped (any open order, also ones older than the "from" date).
//
// Called by admin (📤 in ประวัติจากชีต) or every 15 minutes by pg_cron with the
// x-sync-key header (SHEETS_SYNC_KEY). Google access is a service account
// (GOOGLE_SERVICE_ACCOUNT = its JSON key) that the sheet is shared with as editor.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { planSheet, quarterIndex, quarterKey, quote, tabKey, type Want } from "./plan.ts";
import { unzipSync } from "npm:fflate@0.8.2";
import { colLetter, isPoTab, parsePoTab, PO_ORDER_SHOT_HEAD, poCells, poColumns, poEditCells, poMergeParcel, poNextRow, poShotPlace, poStatusText, poTabTitle, xlsxPictures, type PoField, type PoInput, type PoParcel } from "./po.ts";

// The shop's sheet is app_settings 'sheets'.url (set by 📥 นำเข้าจากชีต); this is only the fallback
const DEFAULT_SHEET_ID = Deno.env.get("STATUS_SHEET_ID") || "1tXcsJ-qNRGLXsPCSu4srsmuibxhYZZTRrALn5BVeIx8";
const sheetIdOf = (url: unknown) => (String(url ?? "").match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/) ?? [])[1] ?? "";
const SYNC_KEY = Deno.env.get("SHEETS_SYNC_KEY") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-key",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// ── Google auth: service-account JWT → access token ──
function b64url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach((b) => s += String.fromCharCode(b));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function googleToken() {
  let sa: { client_email?: string; private_key?: string } = {};
  try { sa = JSON.parse(Deno.env.get("GOOGLE_SERVICE_ACCOUNT") || "{}"); } catch { /* checked below */ }
  if (!sa.client_email || !sa.private_key) throw new Error("ยังไม่ได้ตั้งค่า GOOGLE_SERVICE_ACCOUNT ใน Supabase secrets");
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = enc({ alg: "RS256", typ: "JWT" }) + "." + enc({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  });
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(sig) }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Google ไม่ให้สิทธิ์: " + (j.error_description || j.error || r.status));
  return { token: j.access_token as string, email: sa.client_email };
}

// email: the service account, named in the error when the sheet isn't shared with it
async function sheets(sheetId: string, token: string, email: string, path: string, init: RequestInit = {}) {
  const r = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + sheetId + path, {
    ...init, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.error?.message ?? String(r.status);
    throw new Error(r.status === 403 || r.status === 404 ? `เปิดชีตไม่ได้ — แชร์ชีตให้ ${email} เป็นผู้แก้ไข (${msg})` : "Google Sheets: " + msg);
  }
  return j;
}

async function allRows(db: SupabaseClient, table: string, cols: string, filter?: (q: any) => any) {
  let out: Record<string, any>[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(cols).order("created_at", { ascending: true }).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`อ่าน ${table} ไม่สำเร็จ: ${error.message}`);
    out = out.concat(data ?? []);
    if (!data || data.length < 1000) return out;
  }
}
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/^@+/, "");
const num = (v: unknown) => Number(v) || 0;

// The row the sheet shows for one order item
function rowFor(o: Record<string, any>, listPaid: boolean, bill: Record<string, any> | undefined, billPaid: boolean, ro: boolean): Want {
  let status: string;
  if (o.status === "ยกเลิก") status = "ยกเลิก";
  else if (o.shipped_at) status = "จัดส่งแล้ว";
  else if (bill?.sent_at) status = billPaid ? "ชำระบิลแล้ว · รอจัดส่ง" : "ส่งบิลแล้ว · รอโอน";
  else if (o.status) status = o.status; // ถึงไทยแล้ว, ชำระแล้ว or a label set in admin
  else status = listPaid ? "สั่งซื้อแล้ว" : "รอชำระเงิน";
  const pay = o.pay_type === "Gift" ? "ของแถม"
    : o.pay_type === "Deposit" ? `มัดจำ ${num(o.total)} / เต็ม ${num(o.total_full)}` : String(num(o.total));
  return {
    name: String(o.customer ?? "").replace(/\s*\n\s*/g, " "), channel: "เว็บไซต์", product: String(o.product ?? ""),
    qty: String(num(o.qty)), pay, status, tracking: String(o.tracking ?? ""), web: String(o.id),
    // An order on a delivery bill is shipped through its bill, not from the sheet
    open: !o.shipped_at && o.status !== "ยกเลิก" && !o.delivery_id, ro,
  };
}

// dry: work out every change but write nothing (no new tabs either) — the
// result lists the rows to add and the cells to change, for the admin to check
async function sync(db: SupabaseClient, dry = false) {
  const { data: setting } = await db.from("app_settings").select("value").eq("key", "sheets").maybeSingle();
  const conf = (setting?.value ?? {}) as { from?: string; url?: string };
  const since = String(conf.from ?? "");
  const sheetId = sheetIdOf(conf.url) || DEFAULT_SHEET_ID;

  const orders = await allRows(db, "orders",
    "id,customer,product,qty,pay_type,total,total_full,status,shipped_at,tracking,delivery_id,list_id,created_at",
    (q) => q.neq("remark", "POS"));
  // Orders older than "from" are paired with their rows too, but only to read shipping
  const sinceAt = since ? new Date(since + "T00:00:00+07:00").getTime() : 0;
  const isOld = (o: Record<string, any>) => new Date(o.created_at).getTime() < sinceAt;
  const payments = await allRows(db, "payments", "list_id,customer,delivery_id,created_at");
  const bills = await allRows(db, "deliveries", "id,sent_at,created_at");
  const listPaid = new Set<string>(), billPaid = new Set<string>();
  payments.forEach((p) => p.delivery_id ? billPaid.add(p.delivery_id) : listPaid.add(p.list_id + "|" + norm(p.customer)));
  const billById = new Map(bills.map((b) => [b.id, b]));

  // Orders by quarter
  const byQuarter = new Map<string, Want[]>();
  for (const o of orders) {
    const k = quarterKey(o.created_at);
    if (!byQuarter.has(k)) byQuarter.set(k, []);
    byQuarter.get(k)!.push(rowFor(o, listPaid.has(o.list_id + "|" + norm(o.customer)), billById.get(o.delivery_id), billPaid.has(o.delivery_id), isOld(o)));
  }
  if (!byQuarter.size) return { added: 0, updated: 0, matched: 0, created: [] as string[], preview: { rows: [], cells: [], matched: [], headers: [] } };

  const { token, email } = await googleToken();
  const api = (path: string, init?: RequestInit) => sheets(sheetId, token, email, path, init);

  // Existing tabs; a new quarter gets its own tab
  const meta = await api("?fields=sheets.properties.title");
  const titles: string[] = (meta.sheets ?? []).map((s: any) => s.properties.title);
  const titleOf = new Map(titles.map((t) => [tabKey(t), t]));
  const created: string[] = [];
  // A quarter with only old orders and no tab has nothing to read
  for (const [k, list] of byQuarter) if (!titleOf.has(k) && list.every((w) => w.ro)) byQuarter.delete(k);
  const missing = [...byQuarter.keys()].filter((k) => !titleOf.has(k));
  if (missing.length && !dry) {
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({
      requests: missing.map((k) => ({ addSheet: { properties: { title: "เดือน" + k, gridProperties: { frozenRowCount: 1 } } } })),
    }) });
  }
  // A preview treats a missing tab as a new, empty one
  missing.forEach((k) => { titleOf.set(k, "เดือน" + k); created.push("เดือน" + k); });

  // Every quarter tab is read: a typed row can sit in the tab next to its order's
  const reading = titles.filter((t) => quarterIndex(tabKey(t)) >= 0);
  const got = reading.length
    ? await api("/values:batchGet?" + reading.map((t) => "ranges=" + encodeURIComponent(quote(t))).join("&"))
    : {};
  const tabs = reading.map((t, i) => ({ title: t, values: (got.valueRanges?.[i]?.values ?? []) as string[][], isNew: false }));
  missing.forEach((k) => tabs.push({ title: titleOf.get(k)!, values: [], isNew: true }));

  // Newest quarter first, so a long preview starts with the current orders
  const wants = new Map([...byQuarter.entries()].reverse());
  const { data, added, updated, matched, ships, preview } = planSheet(tabs, wants);
  const synced = orders.filter((o) => !isOld(o)).length;

  if (dry) return { added, updated, matched, shipped: ships.length, created, orders: synced, sheetId, preview: { ...preview, ships } };
  // Sheet → website: mark those orders shipped, one update per parcel. The sheet
  // has no shipping date, so it is the moment the website learns of it.
  const byParcel = new Map<string, string[]>();
  for (const s of ships) byParcel.set(s.tracking, [...(byParcel.get(s.tracking) ?? []), s.id]);
  for (const [tracking, ids] of byParcel) {
    const { error } = await db.from("orders").update({ shipped_at: new Date().toISOString(), tracking, status: "" })
      .in("id", ids).is("shipped_at", null);
    if (error) throw new Error("ทำเครื่องหมายจัดส่งจากชีตไม่สำเร็จ: " + error.message);
  }
  for (let i = 0; i < data.length; i += 2000) {
    await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: data.slice(i, i + 2000) }) });
  }
  return { added, updated, matched, shipped: ships.length, created, orders: synced, at: new Date().toISOString() };
}

// ── Purchase Orders LOG (admin only): this sheet is the record, nothing is kept in the database ──
const PO_SHEET_ID = Deno.env.get("PO_SHEET_ID") || "1-kYU7kYBfW0ht22AFwYhUOInsUdaFDasO4zhkgSj9uY";
async function poApi() {
  const { token, email } = await googleToken();
  return (path: string, init?: RequestInit) => sheets(PO_SHEET_ID, token, email, path, init);
}
const poMeta = async (api: Awaited<ReturnType<typeof poApi>>) =>
  ((await api("?fields=sheets.properties(title,sheetId,gridProperties(rowCount,columnCount))")).sheets ?? []).map((s: any) => s.properties) as
    { title: string; sheetId: number; gridProperties: { rowCount: number; columnCount: number } }[];

type PoApi = Awaited<ReturnType<typeof poApi>>;
// The Order Screenshot column doesn't exist until the first one is saved; goes after the last column
async function poEnsureOrderShot(api: PoApi, tab: { title: string; sheetId: number; gridProperties: { columnCount: number } }, header: unknown[], col: Record<PoField, number>) {
  if (col.orderShot >= 0) return;
  const at = header.length;
  if (at >= tab.gridProperties.columnCount) {
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({
      requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: "COLUMNS", length: 1 } }],
    }) });
  }
  await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW",
    data: [{ range: `${quote(tab.title)}!${colLetter(at)}1`, values: [[PO_ORDER_SHOT_HEAD]] }] }) });
  col.orderShot = at;
}

// Small records kept beside the sheet: iCargo status per tracking number, uploaded pictures
async function poSetting<T>(db: SupabaseClient, key: string, fallback: T): Promise<T> {
  const { data } = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
  return (data?.value ?? fallback) as T;
}
const poSave = (db: SupabaseClient, key: string, value: unknown) =>
  db.from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() });

async function poList(db: SupabaseClient) {
  const api = await poApi();
  const tabs = (await poMeta(api)).filter((t) => isPoTab(t.title));
  const ranges = tabs.map((t) => "ranges=" + encodeURIComponent(quote(t.title))).join("&");
  const [shown, formulas] = tabs.length
    ? await Promise.all([api("/values:batchGet?" + ranges), api("/values:batchGet?valueRenderOption=FORMULA&" + ranges)])
    : [{}, {}];
  // Newest year's tab first, newest row first
  const rows = tabs.flatMap((t, i) => parsePoTab(t.title, shown.valueRanges?.[i]?.values ?? [], formulas.valueRanges?.[i]?.values ?? [])
    .map((r) => ({ ...r, sheetId: t.sheetId })));
  return { rows: rows.reverse(), tabs: tabs.map((t) => t.title), sheetId: PO_SHEET_ID,
    tracking: await poSetting<Record<string, PoParcel>>(db, "po_tracking", {}) };
}

// A picture the site uploaded for the sheet: the Cloudinary cleanup keeps what's listed here
async function poRememberPicture(db: SupabaseClient, url: string) {
  const known = await poSetting<Record<string, string>>(db, "po_pictures", {});
  await poSave(db, "po_pictures", { ...known, ["url:" + url]: url });
}

// Same Cloudinary accounts as the site's other photos: the CLOUDINARY_ACCOUNTS
// secret ({"<cloud>":{"key":"…","secret":"…"}}, tried in order), signed uploads
async function poUpload(bytes: Uint8Array, name: string) {
  let accounts: Record<string, { key: string; secret: string }> = {};
  try { accounts = JSON.parse(Deno.env.get("CLOUDINARY_ACCOUNTS") || "{}"); } catch { /* checked below */ }
  if (!Object.keys(accounts).length) throw new Error("ยังไม่ได้ตั้งค่า CLOUDINARY_ACCOUNTS ใน Supabase secrets");
  for (const [cloud, a] of Object.entries(accounts)) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`timestamp=${timestamp}${a.secret}`));
    const form = new FormData();
    form.append("file", new Blob([bytes]), name);
    form.append("api_key", a.key);
    form.append("timestamp", timestamp);
    form.append("signature", [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""));
    const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body: form });
    const j = await r.json().catch(() => ({}));
    if (j.secure_url) return j.secure_url as string;
  }
  throw new Error("อัปโหลดรูปจากชีตไม่สำเร็จ");
}

// Pictures pasted into cells: taken from the sheet's Excel export. Each is uploaded once
// (remembered by its content) so the site can show it. Returns "tab|row" → address.
async function poPictures(db: SupabaseClient) {
  const { token } = await googleToken();
  const r = await fetch(`https://docs.google.com/spreadsheets/d/${PO_SHEET_ID}/export?format=xlsx`, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("ดาวน์โหลดรูปจากชีตไม่ได้ (" + r.status + ")");
  const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
  const known = await poSetting<Record<string, string>>(db, "po_pictures", {});
  const pictures: Record<string, string> = {};
  let added = false;
  const api = await poApi();
  const tabs = (await poMeta(api)).filter((t) => isPoTab(t.title));
  const heads = tabs.length ? await api("/values:batchGet?" + tabs.map((t) => "ranges=" + encodeURIComponent(quote(t.title) + "!1:1")).join("&")) : {};
  const colsOf = new Map(tabs.map((t, i) => [t.title, poColumns(heads.valueRanges?.[i]?.values?.[0] ?? [])]));
  for (const p of xlsxPictures(files)) {
    const bytes = files[p.media], col = colsOf.get(p.tab);
    if (!col || !bytes || p.col !== col.picture) continue;
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!known[hash]) { known[hash] = await poUpload(bytes, p.media.split("/").pop()!); added = true; }
    pictures[p.tab + "|" + p.row] = known[hash];
  }
  if (added) await poSave(db, "po_pictures", known);
  return { pictures };
}

// An order screenshot goes to the shop's Drive folder through its Apps Script
// (scripts/po-drive-upload.gs): the service account can't own files in a personal Drive
async function poSaveShot(input: { image?: string; orderDate?: string; product?: string }) {
  const url = Deno.env.get("PO_DRIVE_URL"), key = Deno.env.get("PO_DRIVE_KEY");
  if (!url || !key) throw new Error("ยังไม่ได้ตั้งค่าการอัปโหลดไป Google Drive (PO_DRIVE_URL, PO_DRIVE_KEY)");
  const m = String(input.image ?? "").match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m) throw new Error("ไฟล์นี้ไม่ใช่รูปภาพ");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.orderDate)) ? String(input.orderDate) : new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ key, mime: m[1], base64: m[2], ...poShotPlace(date, input.product, m[1]) }) });
  const j = await r.json().catch(() => ({}));
  if (!j.url) throw new Error("อัปโหลดไป Google Drive ไม่สำเร็จ" + (j.error ? ": " + j.error : ""));
  return { url: j.url as string };
}

// One edit: the row must still hold the product the admin opened, in case rows moved in the sheet
async function poUpdate(db: SupabaseClient, input: { tab?: string; row?: number; product?: string; changes?: PoInput }) {
  const row = Number(input.row);
  if (!input.tab || !isPoTab(input.tab) || !Number.isInteger(row) || row < 2) throw new Error("ไม่พบแถวนี้");
  const cells = poEditCells(input.changes ?? {});
  const api = await poApi();
  const got = await api("/values/" + encodeURIComponent(quote(input.tab)));
  const values = (got.values ?? []) as unknown[][];
  const col = poColumns(values[0] ?? []);
  const now = String(values[row - 1]?.[col.product] ?? "").trim().replace(/\s+/g, " ");
  if (col.product < 0 || now !== String(input.product ?? "").trim().replace(/\s+/g, " ")) {
    throw new Error("แถวนี้ในชีตเปลี่ยนไปแล้ว — กดรีเฟรชแล้วลองใหม่");
  }
  if (cells.orderShot) {
    const tab = (await poMeta(api)).find((t) => t.title === input.tab);
    if (tab) await poEnsureOrderShot(api, tab, (values[0] ?? []) as unknown[], col);
  }
  const data = (Object.keys(cells) as PoField[]).filter((f) => col[f] >= 0 && cells[f] !== undefined)
    .map((f) => ({ range: `${quote(input.tab!)}!${colLetter(col[f])}${row}`, values: [[cells[f]]] }));
  if (data.length) await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }) });
  if (input.changes?.picture) await poRememberPicture(db, input.changes.picture);
  return poList(db);
}

// ── iCargo: where each parcel is. No public API: this signs in as the shop, the same
// way portal.icargothai.com does (secrets ICARGO_USERNAME, ICARGO_PASSWORD).
const ICARGO = "https://api.icargothai.com";
const ICARGO_QUERY = `query ($search: String) { trackings(first: 5, offset: 0, type: "-2", search: $search) {
  trackings { tracking_number status status_txt trace { warehouse outchina thai payment export } } } }`;
async function icargoToken() {
  const username = Deno.env.get("ICARGO_USERNAME"), password = Deno.env.get("ICARGO_PASSWORD");
  if (!username || !password) throw new Error("ยังไม่ได้ตั้งค่า ICARGO_USERNAME / ICARGO_PASSWORD ใน Supabase secrets");
  const r = await fetch(ICARGO + "/api/v1/auth/local", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
  const j = await r.json().catch(() => ({}));
  // The portal keeps both from j.user and sends both with every request
  const token = j.user?.token as string | undefined;
  if (!j.success) throw new Error("เข้าสู่ระบบ iCargo ไม่สำเร็จ" + (j.message ? ": " + j.message : ""));
  if (!token) throw new Error("iCargo เปลี่ยนรูปแบบการเข้าสู่ระบบ (ไม่พบ token)");
  return { "x-access-token": token, "x-refresh-token": String(j.user?.refreshToken ?? "") };
}

// Checks every parcel not yet in Thailand; a first arrival is stamped once, which is
// what the admin's notifications read. Numbers iCargo doesn't know yet are skipped.
async function poTrack(db: SupabaseClient) {
  const { rows } = await poList(db);
  const parcels = await poSetting<Record<string, PoParcel>>(db, "po_tracking", {});
  const todo = new Map<string, string>();
  for (const r of rows) {
    const no = String(r.tracking ?? "");
    if (no && !parcels[no]?.arrivedAt) todo.set(no, String(r.product ?? ""));
  }
  const arrived: string[] = [];
  let checked = 0, statusWrites = 0;
  if (todo.size) {
    const auth = await icargoToken();
    const now = new Date().toISOString();
    for (const [no, product] of todo) {
      const r = await fetch(ICARGO + "/graphql", { method: "POST",
        headers: { "Content-Type": "application/json", ...auth },
        body: JSON.stringify({ query: ICARGO_QUERY, variables: { search: no } }) });
      const j = await r.json().catch(() => ({}));
      if (j.errors?.length) throw new Error("iCargo: " + (j.errors[0].message ?? r.status));
      const list = (j.data?.trackings?.trackings ?? []) as { tracking_number?: string }[];
      const found = list.find((t) => String(t.tracking_number ?? "").trim() === no);
      checked++;
      if (!found) continue;
      const { parcel, isNew } = poMergeParcel(parcels[no], found, product, now);
      parcels[no] = parcel;
      if (isNew) arrived.push(no);
    }
    // Each step reached is written to Status once: anything the shop types afterwards stays
    const data: { range: string; values: string[][] }[] = [];
    const api = await poApi();
    const heads = new Map<string, Record<PoField, number>>();
    for (const r of rows) {
      const no = String(r.tracking ?? ""), p = parcels[no], text = poStatusText(p?.trace);
      if (!no || !text || p.sheetStatus === text) continue;
      const tab = String(r.tab);
      if (!heads.has(tab)) heads.set(tab, poColumns((await api("/values/" + encodeURIComponent(quote(tab) + "!1:1"))).values?.[0] ?? []));
      const c = heads.get(tab)!.status;
      if (c >= 0) data.push({ range: `${quote(tab)}!${colLetter(c)}${r.row}`, values: [["'" + text]] });
    }
    if (data.length) await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }) });
    for (const no of todo.keys()) { const t = poStatusText(parcels[no]?.trace); if (t) parcels[no].sheetStatus = t; }
    await poSave(db, "po_tracking", parcels);
    statusWrites = data.length;
  }
  return { tracking: parcels, checked, arrived, statusWrites, ...(statusWrites ? await poList(db) : {}) };
}

// Goes in the tab of the order date's year; a new year's tab is a copy of Template
async function poAdd(db: SupabaseClient, input: PoInput) {
  const cells = poCells(input);
  const year = Number(String(input.orderDate ?? "").slice(0, 4)) || new Date(Date.now() + 7 * 3600 * 1000).getUTCFullYear();
  const api = await poApi();
  const all = await poMeta(api);
  const wanted = tabKey(poTabTitle(year));
  let tab = all.find((t) => isPoTab(t.title) && tabKey(t.title) === wanted);
  if (!tab) {
    const template = all.find((t) => /^template$/i.test(t.title.trim()));
    if (!template) throw new Error(`ไม่พบแท็บ "${wanted}" และแท็บ Template ในชีต`);
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({
      requests: [{ duplicateSheet: { sourceSheetId: template.sheetId, newSheetName: wanted } }],
    }) });
    tab = (await poMeta(api)).find((t) => t.title === wanted)!;
  }
  const got = await api("/values/" + encodeURIComponent(quote(tab.title)));
  const values = (got.values ?? []) as unknown[][];
  const col = poColumns(values[0] ?? []);
  if (col.product < 0) throw new Error(`แท็บ "${tab.title}" ไม่มีคอลัมน์ Product Name ในแถวแรก`);
  if (cells.orderShot) await poEnsureOrderShot(api, tab, (values[0] ?? []) as unknown[], col);
  const row = poNextRow(values, col, cells);
  if (row >= tab.gridProperties.rowCount) {
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({
      requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: "ROWS", length: 50 } }],
    }) });
  }
  const data = (Object.keys(cells) as PoField[]).filter((f) => col[f] >= 0)
    .map((f) => ({ range: `${quote(tab!.title)}!${colLetter(col[f])}${row + 1}`, values: [[cells[f]]] }));
  await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }) });
  if (input.picture) await poRememberPicture(db, input.picture);
  return { ...(await poList(db)), added: { tab: tab.title, row: row + 1 } };
}

// Read-only Google Sheets requests for the admin page's importers, so no
// Google key sits in the browser. Uses the GOOGLE_SHEETS_API_KEY secret
// (sheets shared "anyone with the link"), else the service account.
const READ_PATH = /^spreadsheets\/[A-Za-z0-9_-]+(\/values:batchGet)?$/;
const READ_PARAMS = new Set(["fields", "ranges", "majorDimension", "valueRenderOption"]);
async function readSheet(path: string, params: unknown) {
  if (!READ_PATH.test(path)) throw new Error("คำขอชีตไม่ถูกต้อง");
  const q = new URLSearchParams();
  for (const pair of Array.isArray(params) ? params : []) {
    if (Array.isArray(pair) && READ_PARAMS.has(String(pair[0]))) q.append(String(pair[0]), String(pair[1] ?? ""));
  }
  const headers: Record<string, string> = {};
  const key = Deno.env.get("GOOGLE_SHEETS_API_KEY") ?? "";
  if (key) q.append("key", key);
  else headers.Authorization = "Bearer " + (await googleToken()).token;
  const r = await fetch(`https://sheets.googleapis.com/v4/${path}?${q}`, { headers });
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  let message = j?.error?.message || "";
  if (r.status === 403) message = "Google Sheets ปฏิเสธคำขอ — แชร์ชีตเป็น “ทุกคนที่มีลิงก์ดูได้” และตรวจว่าเปิด Google Sheets API แล้ว" + (message ? ` (${message})` : "");
  else if (r.status === 404) message = "ไม่พบ Spreadsheet หรือบัญชีนี้ไม่มีสิทธิ์ดู";
  throw new Error(message || `Google Sheets API error ${r.status}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // The schedule sends the sync key; admins send their login
  const byCron = !!SYNC_KEY && req.headers.get("x-sync-key") === SYNC_KEY;
  if (!byCron) {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: isAdmin } = await sb.rpc("is_admin");
    if (isAdmin !== true) return reply({ error: "Forbidden — ต้องเข้าสู่ระบบแอดมิน" }, 403);
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let input: { action?: string; po?: any; path?: string; params?: unknown } = {};
  try { input = await req.json(); } catch { /* sync */ }
  if (!byCron && input.action === "read-sheet") {
    try { return reply(await readSheet(String(input.path ?? ""), input.params)); } catch (e) { return reply({ error: (e as Error).message }); }
  }
  // The schedule may only run the iCargo check; the rest needs an admin login
  if (input.action === "po-track") {
    try { return reply(await poTrack(db)); } catch (e) { return reply({ error: (e as Error).message }); }
  }
  if (!byCron && String(input.action ?? "").startsWith("po-")) {
    try {
      if (input.action === "po-list") return reply(await poList(db));
      if (input.action === "po-add") return reply(await poAdd(db, input.po ?? {}));
      if (input.action === "po-update") return reply(await poUpdate(db, input.po ?? {}));
      if (input.action === "po-pictures") return reply(await poPictures(db));
      if (input.action === "po-shot") return reply(await poSaveShot(input.po ?? {}));
      return reply({ error: "ไม่รู้จักคำสั่งนี้" });
    } catch (e) { return reply({ error: (e as Error).message }); }
  }
  // A request this version doesn't know must never turn into a sheet update
  if (input.action && input.action !== "sync" && input.action !== "preview") return reply({ error: "ไม่รู้จักคำสั่งนี้" });
  // A preview changes nothing, not even the "last run" record
  if (input.action === "preview" && !byCron) {
    try { return reply(await sync(db, true)); } catch (e) { return reply({ error: (e as Error).message }); }
  }
  try {
    const res = await sync(db);
    // Remembered for the admin page ("last synced …")
    await db.from("app_settings").upsert({ key: "sheets_last", value: { ...res, by: byCron ? "auto" : "admin" }, updated_at: new Date().toISOString() });
    return reply(res);
  } catch (e) {
    const error = (e as Error).message;
    await db.from("app_settings").upsert({ key: "sheets_last", value: { error, at: new Date().toISOString(), by: byCron ? "auto" : "admin" }, updated_at: new Date().toISOString() });
    return reply({ error });
  }
});
