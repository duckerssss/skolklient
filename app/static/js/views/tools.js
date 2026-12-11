// Kontaktlista, Sök, Inställningar, Utforskare.

import {
  h, icon, iso, api, hub, fmt, relDay, text, clip, person, loading, empty, toast, modal, confirmAction, store, section,
  addDays, startOfDay, fileUrl, ApiError, seg, subjectLabel, normSubject, isNeutral, monday, plural,
} from "../core.js";
import { getClassApp, getStaff, getPupil, getNews, getDocuments, getCalendar, getMessages, getUolApp, invalidate, getCalendarApp, getTimetable } from "../data.js";

// ---------- kontakter ----------

// "Efternamn, Förnamn , Efternamn2, Förnamn2" -> ["Förnamn Efternamn", ...]
function tutors(s) {
  const t = String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < t.length; i += 2) out.push(t[i + 1] ? `${t[i + 1]} ${t[i]}` : t[i]);
  return out;
}
const cleanName = (n) => String(n || "").replace(/\s+/g, " ").trim();

export async function renderKontakter(ctx) {
  ctx.root.append(loading(5));
  const app = await getClassApp();
  if (!ctx.alive()) return;
  const groups = app.groupConfig || [];
  const isStaffG = (g) => g.id === -1 || g.isStaffGroup;
  const label = (g) => isStaffG(g) ? "Personal" : /^\d/.test(g.title || "") ? `Klass ${g.title}` : g.title;
  // Klassen först, personalen sist.
  const ordered = [...groups].sort((a, b) => isStaffG(a) - isStaffG(b));
  let gid = groups.find((g) => g.id !== -1)?.id ?? groups[0]?.id;
  const q = h("input", { type: "search", placeholder: "Filtrera på namn", "aria-label": "Filtrera på namn" });
  const switcher = seg({ label: "Lista", value: gid, items: ordered.map((g) => ({ value: g.id, label: label(g), count: g.items.length })), onChange: (v) => { gid = v; draw(); } });
  const listBox = h("div");
  const teachersBox = h("div");
  const staff = groups.find(isStaffG);
  const classG = groups.find((g) => !isStaffG(g));
  let nTeachers = 0;
  const setSub = () => ctx.sub([nTeachers && plural(nTeachers, "lärare", "lärare"), classG && `${classG.items.length} i klassen`, staff && `${staff.items.length} personal`].filter(Boolean).join(" · "));

  const draw = () => {
    const g = groups.find((x) => x.id === gid);
    const term = q.value.trim().toLowerCase();
    const items = (g?.items || []).filter((p) => !term || p.name.toLowerCase().includes(term) || person(p.name).toLowerCase().includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    if (!items.length) { listBox.replaceChildren(term ? empty(`Ingen matchar "${q.value.trim()}"`, "Sök på för- eller efternamn.", { icon: "search" }) : empty("Listan är tom")); return; }
    const kids = [];
    let letter = null;
    const letters = items.length > 40;
    for (const p of items) {
      const L = cleanName(p.name).charAt(0).toLocaleUpperCase("sv");
      if (letters && L !== letter) { letter = L; kids.push(h("li", { class: "group-head kon-letter", "aria-hidden": "true" }, L)); }
      kids.push(h("li", { class: "link kon-item", onclick: () => details(p, g) }, h("span", { class: "kon-name" }, cleanName(p.name)),
        p.email ? h("span", { class: "kon-mail" }, p.email) : null));
    }
    listBox.replaceChildren(h("ul", { class: "grid-list kon-grid", "aria-label": label(g) }, kids));
  };
  const details = async (p, g) => {
    const isStaff = g.id === -1 || g.isStaffGroup || !!p.establishmentId;
    let r;
    try { r = await (isStaff ? getStaff(p.id, p.establishmentId) : getPupil(p.id, p.establishmentId)); } catch (e) { toast(e.message, "err"); return; }
    const d = r?.details || {};
    const field = (label, v) => v ? [h("dt", { class: "muted small" }, label), h("dd", { style: "margin:0" }, v)] : [];
    modal(person(d.name || p.name), h("div", {},
      h("dl", { style: "display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0" },
        field("Titel", d.title), field("E-post", d.email ? h("a", { href: `mailto:${d.email}` }, d.email) : null),
        field("Telefon", d.phone || d.telMobile), field("Adress", d.address), field("Grupper", (d.groups || []).map((x) => x.title || x).join(", "))),
      (r?.parents || []).length ? section("Vårdnadshavare", h("ul", { class: "list" }, r.parents.map((pa) => h("li", {}, h("div", { class: "main" },
        h("div", { class: "title" }, person(pa.name)), h("div", { class: "meta" }, [pa.email, pa.phone || pa.telMobile].filter(Boolean).join(" · "))))))) : null));
  };
  q.addEventListener("input", draw);
  draw();
  setSub();
  ctx.root.replaceChildren(teachersBox, h("div", { class: "kon-bar" }, switcher, q), listBox);

  // Elevens lärare ur veckans schema (nästa vecka om den här är tom, t.ex. lov).
  try {
    let tt = await getTimetable(monday(new Date()));
    if (!tt.length) tt = await getTimetable(addDays(monday(new Date()), 7));
    if (!ctx.alive()) return;
    const bySubj = new Map();
    for (const l of tt) {
      if (isNeutral(l.title) || !l.teacher) continue;
      const k = normSubject(l.title);
      if (!k) continue;
      const o = bySubj.get(k) || { name: l.title, who: new Set() };
      for (const t of tutors(l.teacher)) o.who.add(t);
      bySubj.set(k, o);
    }
    const rows = [...bySubj.values()].sort((a, b) => normSubject(a.name).localeCompare(normSubject(b.name), "sv")).slice(0, 12);
    if (!rows.length) return;
    nTeachers = new Set(rows.flatMap((r) => [...r.who])).size;
    setSub();
    const findStaff = (name) => staff?.items.find((p) => person(p.name) === name);
    teachersBox.replaceChildren(section({ title: "Elevens lärare", meta: "enligt schemat" }, h("div", { class: "table-wrap" }, h("table", { class: "table kon-teachers" },
      h("thead", {}, h("tr", {}, h("th", {}, "Ämne"), h("th", {}, "Lärare"))),
      h("tbody", {}, rows.map((r) => h("tr", {},
        h("td", {}, subjectLabel(r.name)),
        h("td", {}, [...r.who].map((n, i) => {
          const p = findStaff(n);
          return [i ? ", " : null, p ? h("a", { href: "#", class: "kon-link", onclick: (e) => { e.preventDefault(); details(p, staff); } }, n) : n];
        })))))))));
  } catch { /* schemat är valfritt här */ }
}

// ---------- sök ----------

export async function renderSok(ctx) {
  const q = h("input", { type: "search", placeholder: "Ord, ämne eller namn", "aria-label": "Sök", autofocus: true, autocomplete: "off" });
  const out = h("div", { class: "sok-out" });
  ctx.root.append(h("div", { class: "search-field sok-field" }, icon("search"), q), out);
  out.append(h("p", { class: "muted small" }, "Hämtar sökbar data…"));
  q.focus();
  const now = new Date();
  const [news, docs, cal, msgs, uol] = await Promise.allSettled([
    getNews(), getDocuments(), getCalendar(addDays(now, -120), addDays(now, 120)), getMessages(), getUolApp(),
  ]);
  if (!ctx.alive()) return;
  const index = [];
  for (const n of news.value || []) index.push({ kind: "Nyhet", ic: "news", title: n.title, body: text(n.html), date: n.date, href: `#/nyheter/${n.id}` });
  for (const d of docs.value || []) index.push({ kind: "Dokument", ic: "file", title: d.title, body: d.description || "", date: d.date, href: fileUrl(d.fileUrl), ext: true });
  for (const e of cal.value || []) index.push({ kind: e.type || "Kalender", ic: "calendar", title: e.title, body: text(e.html), date: e.start, href: `#/kalender/${iso(e.start)}/${e.id}` });
  for (const m of msgs.value?.items || []) index.push({ kind: "Meddelande", ic: "mail", title: m.messageSubject || "", body: m.sentUser?.displayName || "", href: `#/meddelanden/${m.id}` });
  for (const u of uol.value?.uols || []) index.push({ kind: "Planering", ic: "planning", title: u.title, body: "", href: `#/planeringar/${u.id}` });
  ctx.sub(`${index.length} sökbara objekt`);

  const nMsg = (msgs.value?.items || []).length;
  const scope = [
    [(news.value || []).length, "nyhet", "nyheter"], [(cal.value || []).length, "kalenderhändelse", "kalenderhändelser"],
    [(docs.value || []).length, "dokument", "dokument"], [nMsg, "meddelande", "meddelanden"], [(uol.value?.uols || []).length, "planering", "planeringar"],
  ].filter(([n]) => n).map(([n, a, b]) => plural(n, a, b));
  const scopeText = scope.length ? `Sök bland ${scope.length > 1 ? `${scope.slice(0, -1).join(", ")} och ${scope.at(-1)}` : scope[0]}.` : "Ingen sökbar data hämtades.";

  // Senaste sökningar: sparas vid Enter eller efter en stunds paus.
  const recent = () => store.get("recentSearches", []);
  const remember = () => {
    const v = q.value.trim();
    if (v.length < 2) return;
    store.set("recentSearches", [v, ...recent().filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 5));
  };
  let idle = null;

  const draw = () => {
    const terms = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      const r = recent();
      out.replaceChildren(h("p", { class: "sok-scope" }, scopeText),
        r.length ? section({ title: "Senaste sökningar" }, h("ul", { class: "list sok-recent" }, r.map((s) => h("li", { class: "link", onclick: () => { q.value = s; draw(); q.focus(); } },
          icon("search", 14), h("div", { class: "main" }, s))))) : null);
      return;
    }
    const hits = index.map((x) => {
      const t = x.title.toLowerCase(), b = x.body.toLowerCase();
      if (!terms.every((w) => t.includes(w) || b.includes(w))) return null;
      return { ...x, score: terms.reduce((s, w) => s + (t.includes(w) ? 3 : 1), 0) + (x.date ? -Math.abs(now - x.date) / 864e5 / 365 : 0) };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 60);
    out.replaceChildren(hits.length ? section({ title: plural(hits.length, "träff", "träffar") + (hits.length === 60 ? " (de 60 bästa)" : "") }, h("ul", { class: "list dense sok-hits" }, hits.map((x) => {
      const i = x.body.toLowerCase().indexOf(terms[0]);
      const snip = i >= 0 ? clip(x.body.slice(Math.max(0, i - 40)), 140) : clip(x.body, 120);
      return h("li", { class: "link", onclick: () => { remember(); if (x.ext) window.open(x.href, "_blank", "noopener"); else location.hash = x.href; } },
        h("span", { class: "sok-ic" }, icon(x.ic, 16)),
        h("div", { class: "main" }, h("div", { class: "title" }, x.title),
          h("div", { class: "meta" }, [x.kind, snip].filter(Boolean).join(" · "))),
        x.date ? h("div", { class: "aside" }, relDay(x.date)) : null);
    }))) : empty(`Inget matchar "${q.value.trim()}"`, "Prova ett kortare ord eller en annan stavning.", { icon: "search" }));
  };
  q.addEventListener("input", () => { clearTimeout(idle); idle = setTimeout(remember, 800); draw(); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(idle); remember(); } });
  draw();
}

// ---------- inställningar ----------

// Mitten avkortas: början och slutet av en lång URL är det som känns igen.
const midTrunc = (s, head = 28, tail = 16) => s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s;

export async function renderInstallningar(ctx) {
  ctx.sub("Konto, utseende och kalenderprenumeration");
  const theme = store.get("theme", "");
  const themeSeg = seg({ label: "Tema", value: theme, items: [["", "System"], ["light", "Ljust"], ["dark", "Mörkt"]].map(([k, l]) => ({ value: k, label: l })), onChange: (k) => {
    store.set("theme", k);
    if (k) document.documentElement.dataset.theme = k; else delete document.documentElement.dataset.theme;
    ctx.rerender();
  } });

  const notifOn = store.get("desktopNotifs", false);
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  const notifBtn = h("button", { class: notifOn ? "btn" : "btn primary", onclick: async () => {
    if (notifOn) { store.set("desktopNotifs", false); ctx.rerender(); return; }
    if (perm === "unsupported") return toast("Webbläsaren stöder inte notiser.", "err");
    const p = await Notification.requestPermission();
    if (p !== "granted") return toast("Notiser nekades i webbläsaren.", "err");
    store.set("desktopNotifs", true);
    new Notification("Skolklient", { body: "Notiser är på. Nya händelser i InfoMentor visas här." });
    ctx.rerender();
  } }, notifOn ? "Stäng av" : "Slå på");

  const weeks = h("select", { "aria-label": "Antal veckor" }, [4, 8, 12, 20].map((w) => h("option", { value: w, selected: w === 8 }, `${w} veckor`)));
  const icsLink = h("a", { class: "btn", href: "/api/export.ics?weeks=8", download: "skola.ics" }, icon("download", 15), "Ladda ner .ics");
  weeks.addEventListener("change", () => { icsLink.href = `/api/export.ics?weeks=${weeks.value}`; });

  const subBox = h("div", { class: "small muted" }, "Hämtar…");
  hub("/calendarv2/calendarv2/geticalsubscriptionuri").then((r) => {
    const url = typeof r === "string" ? r : r?.uri || r?.url || r?.subscriptionUri;
    if (!url) { subBox.textContent = "Skolan erbjuder ingen prenumerationslänk."; return; }
    subBox.className = "inst-urlrow";
    subBox.replaceChildren(h("code", { class: "inst-url", title: url }, midTrunc(url)),
      h("button", { class: "btn small", onclick: async () => {
        try { await navigator.clipboard.writeText(url); toast("Länken är kopierad"); } catch { toast("Kunde inte kopiera. Markera länken och kopiera själv.", "err"); }
      } }, "Kopiera"));
  }).catch(() => { subBox.textContent = "Kunde inte hämta prenumerationslänk."; });

  const status = await api("/api/status").catch(() => ({}));
  if (!ctx.alive()) return;
  const row = (title, desc, control) => h("div", { class: "inst-row" },
    h("div", { class: "inst-txt" }, h("b", {}, title), desc ? h("p", { class: "muted small" }, desc) : null), control);
  const panel = (...rows) => h("div", { class: "panel inst-panel" }, rows);

  ctx.root.append(h("div", { class: "inst-wrap" },
    section("Utseende", panel(row("Tema", "Följer systemet som standard.", themeSeg))),
    section("Notiser", panel(
      row("Skrivbordsnotiser", notifOn ? "På. Klienten kollar efter nya händelser varannan minut medan fliken är öppen." : "Få en notis när något nytt händer i InfoMentor (fliken måste vara öppen).", notifBtn))),
    section("Kalender", panel(
      row("Exportera schema och kalender", "En .ics-fil som går att importera i Google Kalender, Outlook eller Apple Kalender.", h("div", { class: "inst-ctl" }, weeks, icsLink)),
      row("Prenumerera (från skolan)", "Officiell iCal-länk från InfoMentor som uppdateras automatiskt.", subBox))),
    section("Konto", panel(
      row("Session", status.loggedIn ? `Ansluten${status.lastOk ? `, senaste svar ${fmt.time.format(new Date(status.lastOk * 1000))}` : ""}. Hålls vid liv automatiskt.` : "Inte ansluten.",
        h("button", { class: "btn", onclick: async () => { await api("/api/window/hub", { method: "POST" }); toast("Öppnar InfoMentor i eget fönster"); } }, icon("external", 15), "Öppna InfoMentor")),
      row("Sparad data", "Senaste svaren sparas lokalt så att klienten fungerar när sessionen gått ut.",
        h("button", { class: "btn", onclick: async () => { await api("/api/cache/clear", { method: "POST" }); invalidate(); toast("Rensat"); } }, "Rensa")),
      row("Lokal data i webbläsaren", "Avbockade läxor, lästa nyheter och senaste sökningar.",
        h("button", { class: "btn", onclick: () => { ["doneTodos", "readNews", "recentSearches"].forEach((k) => store.set(k, [])); toast("Rensat"); } }, "Rensa")),
      row("Logga ut", "Tar bort sparade inloggningscookies från den här datorn.",
        h("button", { class: "btn ghost danger-ghost", onclick: async () => {
          if (!(await confirmAction("Logga ut?", "Sparade inloggningscookies tas bort. Du behöver logga in med BankID igen.", "Logga ut", true))) return;
          try { await api("/api/logout", { method: "POST" }); } catch (e) { toast(e.message, "err"); return; }
          invalidate(); location.hash = "#/idag"; location.reload();
        } }, icon("logout", 15), "Logga ut")))),
    section("Avancerat", panel(
      row("API-utforskare", "För felsökning: visar hubbens råa JSON-anrop.", h("a", { class: "btn", href: "#/utforskare" }, icon("terminal", 15), "Öppna utforskaren")))),
    h("p", { class: "muted small" }, "All data stannar på den här datorn. Servern lyssnar bara på 127.0.0.1.")));
}

// ---------- utforskare ----------

// Kopia av serverns WRITE_ALLOW (app/server.py): dessa anrop ändrar något i InfoMentor.
const WRITE_PATHS = new Set([
  "/NotificationApp/NotificationApp/UpdateNotificationState", "/NotificationApp/NotificationApp/UpdateAssessmentNotificationState",
  "/Message/message/SendMessage", "/Message/message/ViewedMessage", "/Message/message/DeleteMessage",
  "/attendance/attendance/registerAttendance", "/attendance/attendance/registerSessionAttendance", "/attendance/attendance/SaveAbsenceComment",
  "/attendance/attendance/CreateLeaveRequest", "/attendance/attendance/DeleteLeaveRequest", "/attendance/attendance/SetSecondaryStatus",
  "/Home/meeting/BookMeeting", "/Home/meeting/CancelMeeting",
  "/Task/Action/SetStatus", "/Task/Action/SetNote", "/Task/Action/AddComment", "/Task/Action/CompleteMilestone",
].map((p) => p.toLowerCase()));
const isWrite = (p) => WRITE_PATHS.has(p.split("?", 1)[0].toLowerCase().replace(/\/+$/, ""));

export async function renderUtforskare(ctx) {
  const path = h("input", { type: "text", placeholder: "/Communication/News/GetNewsList", style: "flex:1;min-width:220px" });
  const form = h("label", { class: "small", style: "display:flex;gap:6px;align-items:center" }, h("input", { type: "checkbox" }), "form-data");
  const body = h("textarea", { rows: 3, placeholder: '{"key": "value"}', style: "font-family:var(--mono);font-size:13px" });
  const out = h("pre", { class: "json", hidden: true });
  const send = async () => {
    const p = path.value.trim();
    let b;
    try { b = body.value.trim() ? JSON.parse(body.value) : null; } catch (e) { out.hidden = false; out.textContent = e.message; return; }
    if (isWrite(p) && !(await confirmAction("Skicka skrivanrop?", `${p} ändrar data i InfoMentor. Body: ${JSON.stringify(b)}`, "Skicka ändå", true))) return;
    out.hidden = false; out.textContent = "…";
    try {
      const r = await hub(p, b, { form: form.querySelector("input").checked, fresh: true });
      out.textContent = typeof r === "string" ? r.slice(0, 30000) : JSON.stringify(r, null, 2).slice(0, 60000);
    } catch (e) { out.textContent = e instanceof ApiError ? `${e.status}: ${e.message}` : e.message; }
  };
  ctx.toolbar(
    h("button", { class: "btn small", onclick: async () => { await api("/api/window/hub", { method: "POST" }); toast("Klicka runt i fönstret, anropen dyker upp här"); } }, icon("external", 15), "Öppna hubben och spela in"),
    h("button", { class: "btn small ghost", onclick: async () => { await api("/api/captures", { method: "DELETE" }); ctx.rerender(); } }, "Rensa"),
    h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => ctx.rerender() }, icon("refresh")));

  const caps = await api("/api/captures").catch(() => []);
  if (!ctx.alive()) return;
  const fill = (c) => {
    const u = new URL(c.url); path.value = u.pathname + u.search;
    let req = c.request || "", isForm = false;
    // Formulärkodade anrop (t.ex. gettimetablelist) görs om till JSON-objekt + form-data.
    if (req) { try { JSON.parse(req); } catch { req = JSON.stringify(Object.fromEntries(new URLSearchParams(req))); isForm = true; } }
    body.value = req; form.querySelector("input").checked = isForm;
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  ctx.root.append(
    section("Testa anrop", h("div", { class: "panel panel-pad" },
      h("p", { class: "muted small", style: "margin-bottom:10px" }, "Skickas med din session till hub.infomentor.se. Bara läsande anrop och några kända skrivanrop tillåts."),
      h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px" }, path, form, h("button", { class: "btn primary", onclick: send }, "Skicka")),
      body, out)),
    section(`Inspelade anrop (${caps.length})`, caps.length ? h("ul", { class: "list" }, caps.map((c) => h("li", { style: "display:block" },
      h("details", {},
        h("summary", { style: "cursor:pointer;display:flex;gap:10px;font-family:var(--mono);font-size:12.5px" },
          h("b", {}, c.method), h("span", { style: "flex:1;overflow-wrap:anywhere" }, new URL(c.url).pathname), h("span", { class: "muted" }, c.status), h("span", { class: "muted" }, c.t.slice(11))),
        c.request ? h("pre", { class: "json" }, "→ " + c.request) : null,
        h("pre", { class: "json" }, c.response + (c.truncated ? "\n… (avkortad)" : "")),
        h("button", { class: "btn small", style: "margin-top:8px", onclick: () => fill(c) }, "Använd i testaren")))))
      : empty("Inga inspelade anrop.", "Öppna hubben och klicka runt. Hubbens JSON-anrop sparas här.")));
}
