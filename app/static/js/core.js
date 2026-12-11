// Gemensamma byggstenar: DOM, API, datum, färger, ikoner, dialoger.

export const $ = (s, el = document) => el.querySelector(s);

// Vyerna bygger ofta listor med `cond ? el : null`. Inbyggda append/replaceChildren
// skriver då ut texten "null", så vi filtrerar bort tomma värden globalt.
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const name of ["append", "prepend", "replaceChildren"]) {
    const orig = proto[name];
    proto[name] = function (...nodes) { return orig.apply(this, nodes.filter((n) => n != null && n !== false)); };
  }
}
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- DOM ----------

export function h(tag, attrs = {}, ...kids) {
  const el = tag.includes(":") || tag === "svg" || tag === "path"
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  // Klickbara rader (li/tr.link med onclick) blir nåbara och aktiverbara med tangentbordet.
  if ((tag === "li" || tag === "tr") && typeof attrs?.onclick === "function" && el.classList.contains("link")) {
    if (attrs.tabindex == null) el.tabIndex = 0;
    if (attrs.role == null) el.setAttribute("role", "button");
    el.addEventListener("keydown", (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") { if (e.key === " ") e.preventDefault(); el.click(); }
    });
  }
  return el;
}

// ---------- ikoner (egna, 24px stroke) ----------

const ICONS = {
  today: "M3 10h18M8 3v4M16 3v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM12 14h.01",
  schedule: "M4 4h16v16H4zM4 9h16M9 4v16",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4",
  homework: "M4 19.5V5a2 2 0 0 1 2-2h12v15H6a2 2 0 0 0-2 2zm0 0A2 2 0 0 0 6 22h12v-4M9 8h6M9 12h4",
  news: "M4 5h12v14H6a2 2 0 0 1-2-2zM16 9h4v8a2 2 0 0 1-2 2h-2M7 9h6M7 13h6",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  absence: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  tasks: "M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9",
  planning: "M4 6h16M4 12h10M4 18h7",
  assessment: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  documentation: "M8 4h8v3H8zM6 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1M8 12h8M8 16h5",
  meeting: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 8v6M23 11h-6",
  test: "M9 3h6v4H9zM5 5h4M15 5h4v16H5V5M9 13l2 2 4-4",
  contacts: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  terminal: "M4 17l6-6-6-6M12 19h8",
  external: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  left: "M15 18l-6-6 6-6",
  right: "M9 18l6-6-6-6",
  refresh: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
  x: "M18 6L6 18M6 6l12 12",
  check: "M20 6L9 17l-5-5",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6",
  paperclip: "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  plus: "M12 5v14M5 12h14",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  dot: "M12 12h.01",
  menu: "M3 6h18M3 12h18M3 18h18",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  checklist: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  up: "M18 15l-6-6-6 6",
  down: "M6 9l6 6 6-6",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 16v-4M12 8h.01",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z",
};

export function icon(name, size = 18) {
  return h("svg", {
    class: "icon", width: size, height: size, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round",
    "aria-hidden": "true",
  }, h("path", { d: ICONS[name] || ICONS.dot }));
}

// ---------- notiser / dialoger ----------

export function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 3400);
}

export function modal(title, body, actions = []) {
  return new Promise((resolve) => {
    const id = `dlg-${++modal.n}`;
    const dlg = h("dialog", { class: "modal", "aria-labelledby": `${id}-t`, "aria-describedby": typeof body === "string" || body?.localName === "p" ? `${id}-b` : null });
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.append(...[
      h("header", {}, h("h2", { id: `${id}-t` }, title), h("button", { class: "icon-btn", "aria-label": "Stäng", onclick: () => close(null) }, icon("x"))),
      h("div", { class: "modal-body", id: `${id}-b` }, body),
      actions.length ? h("footer", {}, actions.map((a) => h("button", { class: a.primary ? "btn primary" : a.danger ? "btn danger" : "btn", onclick: () => close(a.value) }, a.label))) : null,
    ].filter(Boolean));
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(null); });
    document.body.append(dlg);
    dlg.showModal();
    // Fokus till första fältet, annars rubriken (inte stängknappen).
    const first = dlg.querySelector(".modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea");
    if (first) first.focus();
    else { const t = dlg.querySelector("h2"); t.tabIndex = -1; t.focus(); }
  });
}

modal.n = 0;

export function confirmAction(title, text, okLabel = "Bekräfta", danger = false) {
  return modal(title, h("p", {}, text), [
    { label: "Avbryt", value: false },
    { label: okLabel, value: true, primary: !danger, danger },
  ]);
}

// ---------- API ----------

export class ApiError extends Error {
  constructor(status, body) { super(body?.detail || `HTTP ${status}`); this.status = status; this.body = body; }
}

export const bus = new EventTarget();

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) bus.dispatchEvent(new CustomEvent("session-expired"));
    throw new ApiError(res.status, body);
  }
  return body;
}

// Anrop mot hubben via lokal proxy. Returnerar data; signalerar offline-läge.
export async function hub(path, body = null, { form = false, fresh = false } = {}) {
  const r = await api("/api/hub", { body: { path, body, form, fresh } });
  if (r.offline) bus.dispatchEvent(new CustomEvent("offline", { detail: r.at }));
  else bus.dispatchEvent(new CustomEvent("online"));
  return r.data;
}

export const fileUrl = (p, download = false) => p ? `/api/file?path=${encodeURIComponent(p)}${download ? "&download=1" : ""}` : null;

// ---------- datum ----------

export const DAY = 864e5;
export function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
export function monday(d) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
export function sameDay(a, b) { return a && b && iso(a) === iso(b); }
export function weekNo(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / DAY + 1) / 7);
}
export function parseDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  const ms = /\/Date\((-?\d+)/.exec(String(v));
  const d = ms ? new Date(+ms[1]) : new Date(String(v).length === 10 ? `${v}T00:00:00` : String(v).replace(" ", "T"));
  return isNaN(d) ? null : d;
}
const F = (o) => new Intl.DateTimeFormat("sv-SE", o);
export const fmt = {
  time: F({ hour: "2-digit", minute: "2-digit" }),
  day: F({ weekday: "short", day: "numeric", month: "short" }),
  dayLong: F({ weekday: "long", day: "numeric", month: "long" }),
  date: F({ day: "numeric", month: "short", year: "numeric" }),
  short: F({ day: "numeric", month: "short" }),
  weekday: F({ weekday: "short" }),
};
export function relDay(d) {
  const diff = Math.round((startOfDay(d) - startOfDay(new Date())) / DAY);
  if (diff === 0) return "Idag";
  if (diff === 1) return "Imorgon";
  if (diff === -1) return "Igår";
  return fmt.day.format(d);
}
// Hubben skickar ibland 1970/0001 som "inget datum".
export function validDate(d) { return d instanceof Date && !isNaN(d) && d.getFullYear() >= 2000 ? d : null; }
export function smartDate(d) { return d.getFullYear() === new Date().getFullYear() ? fmt.short.format(d) : fmt.date.format(d); }
export function fmtMin(min) {
  min = Math.round(min);
  const hh = Math.floor(min / 60), mm = min % 60;
  if (!hh) return `${mm} min`;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function ago(d) {
  const s = (Date.now() - d) / 1000;
  if (s < 60) return "nyss";
  if (s < 3600) return `${Math.floor(s / 60)} min sedan`;
  if (s < 86400) return `${Math.floor(s / 3600)} tim sedan`;
  return relDay(d);
}
export const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

// ---------- färger ----------
// Kategorier (ämnen, händelsetyper) får en fast nyans via hash, OKLCH med fast L/C.
// Nyanser nära rött/grönt (statusfärger) och gult (blir oliv) undviks.

// Fasta nyanser per ämne, samma på alla enheter (ingen lokal lagring).
// Kärnämnena som ofta syns samma dag (sv, ma, en, NO, SO) ligger ≥50° isär:
// 55, 125, 178, 282, 352. Idrott (212), moderna språk (320) och bild (85) ligger
// mellan dem, så långt bort som går (≥30°). Övriga får en andra omgång
// (v=1: samma nyans, mörkare stapel och chip). Alternativa ämnen (NO eller
// bi/ke/fy, franska eller spanska) delar gärna nyans eftersom de inte möts.
// 225–265 (accent), rött ≈25, grönt ≈150 och gult 95–110 (blir oliv) hålls fria.
const SUBJECT_SLOTS = [
  [["svenska", "sv", "sve"], 352, 0],
  [["svenska som andraspråk", "sva"], 352, 1],
  [["matematik", "ma", "mat"], 55, 0],
  [["engelska", "en", "eng"], 282, 0],
  [["naturorienterande ämnen", "naturorienterande", "no"], 178, 0],
  [["samhällsorienterande ämnen", "samhällsorienterande", "so"], 125, 0],
  [["biologi", "bi"], 178, 0],
  [["kemi", "ke"], 212, 1],
  [["fysik", "fy"], 178, 1],
  [["geografi", "ge"], 125, 0],
  [["historia", "hi"], 352, 1],
  [["religionskunskap", "religion", "re"], 125, 1],
  [["samhällskunskap", "sh"], 85, 1],
  [["idrott och hälsa", "idrott", "idh"], 212, 0],
  [["moderna språk", "franska", "spanska", "tyska", "m2", "fra", "spa", "tys"], 320, 0],
  [["bild", "bl"], 85, 0],
  [["slöjd", "textilslöjd", "trä- och metallslöjd", "sl"], 320, 1],
  [["musik", "mu"], 282, 1],
  [["hem- och konsumentkunskap", "hemkunskap", "hkk"], 55, 1],
  [["teknik", "tk"], 178, 1],
];
const SUBJECT_MAP = new Map(SUBJECT_SLOTS.flatMap(([names, h, v]) => names.map((n) => [n, { h, v }])));
// Längsta namnen först, så att "svenska som andraspråk" vinner över "svenska".
const SUBJECT_PREFIXES = [...SUBJECT_MAP.keys()].filter((k) => k.length > 3).sort((a, b) => b.length - a.length);
// Reserv för okända ämnen: stabil hash över namnet, samma resultat överallt.
const FALLBACK_SLOTS = [55, 85, 125, 178, 212, 282, 320, 352].flatMap((h) => [{ h, v: 0 }, { h, v: 1 }]);
const NEUTRAL_RE = /^(lunch|rast|mellanmål|frukost|håltimme|mentor|klassråd|elevens val)/i;

export function normSubject(name) {
  return String(name || "")
    .replace(/\(.*?\)/g, "")
    .replace(/,?\s*(åk|år|ak)\s*\d.*$/i, "")
    .replace(/\s+(HT|VT)\d+.*$/i, "")
    .trim();
}

// Samma ämne får samma färg i alla vyer, över tid och på alla enheter:
// först den fasta tabellen (exakt namn, sedan början av namnet), annars hash.
const slotCache = new Map();
function slot(name) {
  const key = normSubject(name).toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  let s = slotCache.get(key);
  if (s) return s;
  s = SUBJECT_MAP.get(key);
  if (!s) {
    const p = SUBJECT_PREFIXES.find((k) => key.startsWith(k));
    if (p) s = SUBJECT_MAP.get(p);
  }
  if (!s) {
    let x = 2166136261;
    for (const ch of key) x = Math.imul(x ^ ch.codePointAt(0), 16777619) >>> 0;
    s = FALLBACK_SLOTS[x % FALLBACK_SLOTS.length];
  }
  slotCache.set(key, s);
  return s;
}

export function hue(name) {
  const s = slot(name);
  return s ? s.h : 250;
}

export const isNeutral = (name) => NEUTRAL_RE.test(normSubject(name));

// CSS-variabler för en ämnesfärg. Lunch, rast m.m. blir neutrala.
export function subjStyle(name) {
  const neutral = "--h:250;--chip-bg-c:0.004;--chip-fg-c:0.01;--bar-c:0.01";
  if (isNeutral(name)) return neutral;
  const s = slot(name);
  if (!s) return neutral;
  return s.v >= 1 ? `--h:${s.h};--bar-l:0.5;--chip-bg-l:var(--chip-bg-l2)` : `--h:${s.h}`;
}

// Chip: bara i läsarens metarad, dialoger och schemats rutnät.
export function subjectChip(name, label) {
  if (!name) return null;
  return h("span", { class: "chip", style: subjStyle(name) }, label || normSubject(name));
}

// 8px ämnesruta, för rader och tabeller.
export const swatch = (name) => h("i", { class: "sq", style: subjStyle(name), "aria-hidden": "true" });

export function subjectLabel(name, label) {
  if (!name) return null;
  return h("span", { class: "subj" }, swatch(name), label || normSubject(name));
}

// Statusfärg finns bara här: alltid ikon plus text.
export function status(kind, txt) {
  const mark = kind === "red" || kind === "amber" ? icon("alert", 14)
    : kind === "green" ? icon("check", 14)
    : h("span", { class: "st-dot", "aria-hidden": "true" });
  return h("span", { class: `status ${kind || "neutral"}` }, mark, txt);
}

export const newMark = (txt = "Nytt") => h("span", { class: "new-mark" }, txt);
export const sr = (txt) => h("span", { class: "sr" }, txt);

// ---------- text ----------

// Allowlist: bara kända, ofarliga taggar och attribut överlever. Okända taggar
// packas upp (texten behålls), farliga tas bort helt med innehåll.
const SAFE_TAGS = new Set(("p br b i strong em u s strike del ins sub sup small mark a ul ol li img " +
  "table thead tbody tfoot tr td th caption colgroup col h1 h2 h3 h4 h5 h6 span div blockquote hr pre code " +
  "font center figure figcaption section article").split(" "));
const DROP_TAGS = "script,style,iframe,frame,frameset,object,embed,link,meta,base,form,input,button,select,textarea," +
  "template,noscript,svg,math,portal,audio,video,source,track,canvas,applet,dialog,title,head";
const SAFE_ATTRS = new Set(["href", "src", "alt", "title", "colspan", "rowspan", "width", "height", "align", "lang", "dir"]);
const SAFE_PROTO = new Set(["http:", "https:", "mailto:", "tel:"]);

// Webbläsare ignorerar kontrolltecken, tab och radbrytningar i URL:er, så rensa
// dem och tolka med URL() innan protokollet kontrolleras.
function safeUrl(val, img = false) {
  const v = String(val || "").replace(/[\u0000-\u0020\u007f]/g, "");
  if (!v) return null;
  if (img && /^data:image\/(png|jpe?g|gif|webp);/i.test(v)) return v;
  try { return SAFE_PROTO.has(new URL(v, location.href).protocol) ? val.trim() : null; } catch { return null; }
}

export function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  doc.body.querySelectorAll(DROP_TAGS).forEach((n) => n.remove());
  for (const n of [...doc.body.querySelectorAll("*")]) {
    const tag = n.localName;
    if (n.namespaceURI !== "http://www.w3.org/1999/xhtml" || !SAFE_TAGS.has(tag)) { n.replaceWith(...n.childNodes); continue; }
    for (const a of [...n.attributes]) {
      // id/name tas bort så att hubbens HTML inte kan skugga appens egna element (#toast m.fl.).
      if (!SAFE_ATTRS.has(a.name)) { n.removeAttribute(a.name); continue; }
      if (a.name === "href" || a.name === "src") {
        const ok = safeUrl(a.value, tag === "img" && a.name === "src");
        if (ok == null) n.removeAttribute(a.name); else n.setAttribute(a.name, ok);
      }
    }
    if (tag === "a") {
      const href = n.getAttribute("href") || "";
      if (href.startsWith("/Resources/")) n.setAttribute("href", fileUrl(href));
      n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer");
    }
    if (tag === "img") {
      const src = n.getAttribute("src") || "";
      if (src.startsWith("/")) n.setAttribute("src", src.toLowerCase().startsWith("/resources/") ? fileUrl(src) : "https://hub.infomentor.se" + src);
      n.setAttribute("loading", "lazy");
      n.setAttribute("referrerpolicy", "no-referrer");
    }
  }
  return doc.body.innerHTML;
}

export function text(html) {
  return new DOMParser().parseFromString(String(html || ""), "text/html").body.textContent.replace(/\s+/g, " ").trim();
}

export function clip(s, n = 140) { s = s || ""; return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; }

export function person(name) {
  // "Efternamn, Förnamn " -> "Förnamn Efternamn"
  const s = String(name || "").replace(/\s+/g, " ").trim();
  const m = /^([^,]+),\s*(.+)$/.exec(s);
  return m ? `${m[2]} ${m[1]}` : s;
}

export function bytes(n) {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} kB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

// ---------- tillstånd i vyer ----------

// loading("list"|"table"|"reader"|"week", n). loading(4) betyder lista med 4 rader.
export function loading(kind = "list", n = 5) {
  if (typeof kind === "number") { n = kind; kind = "list"; }
  const sk = (cls = "") => h("div", { class: `skel ${cls}`.trim() });
  const range = (k, f) => Array.from({ length: k }, f);
  let body;
  if (kind === "table") body = [h("div", { class: "skel-th" }, range(4, () => sk())), range(n, () => h("div", { class: "skel-tr" }, range(4, () => sk())))];
  else if (kind === "reader") body = [sk("skel-title"), range(Math.max(n, 4), () => sk("skel-line"))];
  else if (kind === "week") body = h("div", { class: "skel-week" }, range(5, () => sk()));
  else { kind = "list"; body = range(n, () => h("div", { class: "skel-row" }, sk("skel-bar"), h("div", {}, sk("w60"), sk("w35")))); }
  return h("div", { class: `loading ${kind}`, "aria-busy": "true" }, sr("Laddar …"), body);
}

// empty(titel, tips, {icon, action}). Gamla empty(msg, sub) fungerar likadant.
export function empty(title, hint, opts = {}) {
  const { icon: ic = "inbox", action = null } = opts || {};
  return h("div", { class: "empty" }, icon(ic, 16),
    h("div", {}, h("p", { class: "t" }, title), hint ? h("p", { class: "hint" }, hint) : null,
      action ? h("div", { class: "act" }, action) : null));
}

export function errorBox(e, retry) {
  return h("div", { class: "error", role: "alert" },
    icon("alert"),
    h("div", {}, h("b", {}, "Kunde inte hämta data"), h("p", {}, e?.message || String(e)),
      retry ? h("button", { class: "btn small", onclick: retry }, "Försök igen") : null));
}

// Segmenterad kontroll: knappar med aria-pressed och valfritt antal.
export function seg({ label, items = [], value, onChange } = {}) {
  const el = h("div", { class: "seg", role: "group", "aria-label": label });
  const btns = items.map((it) => h("button", {
    type: "button", "aria-pressed": String(it.value === value), disabled: !!it.disabled,
    onclick: () => {
      for (const b of btns) b.setAttribute("aria-pressed", String(b === btn(it)));
      onChange?.(it.value);
    },
  }, it.label, it.count != null ? h("span", { class: "seg-n" }, it.count) : null));
  const btn = (it) => btns[items.indexOf(it)];
  el.append(...btns);
  return el;
}

export const backLink = (label, href) => h("a", { class: "btn ghost back", href }, icon("left", 16), label);
export const moreLink = (href, label) => h("a", { class: "more", href }, label);

export function kv(rows) {
  return h("dl", { class: "kv" }, (rows || []).filter((r) => r && r[1] != null && r[1] !== false && r[1] !== "")
    .map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
}

export function sortTh(label, { active = false, dir = "asc", onClick, cls } = {}) {
  return h("th", { class: cls, "aria-sort": active ? (dir === "asc" ? "ascending" : "descending") : "none" },
    h("button", { type: "button", class: "th-btn", onclick: onClick }, label, active ? icon(dir === "asc" ? "up" : "down", 12) : null));
}

// Vyer rapporterar ett handlingsbart antal till menyn.
export function setNavCount(id, n, label) {
  bus.dispatchEvent(new CustomEvent("nav-count", { detail: { id, n, label } }));
}

// Liten lokal lagring med try/catch (privat läge m.m.).
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// section("Titel", ...) eller section({ title, meta, more: [href, label], id }, ...)
export function section(title, ...kids) {
  let head = null;
  if (title && typeof title === "object" && !(title instanceof Node) && !Array.isArray(title)) {
    const { title: t, meta, more, id } = title;
    head = h("h2", { class: "section-title", id }, t, meta ? h("span", { class: "muted" }, meta) : null,
      more ? moreLink(more[0], more[1]) : null);
  } else if (title) head = h("h2", { class: "section-title" }, title);
  return h("section", { class: "section" }, head, kids);
}
