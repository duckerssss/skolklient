// Nyheter, Dokument, Länkar och Notiser.

import {
  h, icon, fmt, cap, clip, text, sanitize, person, bytes, fileUrl, loading, empty, errorBox, toast, store,
  smartDate, sr, backLink, sortTh, startOfDay, addDays, iso, weekNo, DAY,
} from "../core.js";
import { getNews, getDocuments, getLinks, getNotifications, markNotifications, invalidate } from "../data.js";

// Översätt hubbens notis-länk till klientens vy.
export function notifRoute(n) {
  const u = String(n.url || "").replace(/^\/?#\//, "");
  const [app, a, b, c] = u.split(/[/?]/);
  switch ((app || "").toLowerCase()) {
    case "communication":
      if (a === "news") return b ? `#/nyheter/${b}` : "#/nyheter";
      return "#/dokument";
    case "calendarv2": {
      const m = /selectedYear=(\d+)&selectedWeek=(\d+)/.exec(n.url || "");
      const ev = /eventId=(\d+)/.exec(n.url || "");
      if (!m) return "#/kalender";
      return `#/kalender/${isoWeekMonday(+m[1], +m[2])}${ev ? `/${ev[1]}` : ""}`;
    }
    case "attendance": return "#/franvaro";
    case "uolv2": return b && a === "show" ? `#/planeringar/${b}` : "#/planeringar";
    case "message": return "#/meddelanden";
    case "task": return "#/uppgifter";
    case "assessmentv2": return "#/bedomningar";
    case "documentation": return "#/dokumentation";
    case "meeting": return "#/motesbokning";
    case "onlinetest": return "#/etest";
    default: return "#/notiser";
  }
}

// ---------- nyheter ----------

// Lästa nyheter sparas bara lokalt. Första gången räknas allt äldre än 14 dagar som läst,
// så att listan inte börjar med en hel termin olästa.
const SEEN_KEY = "newsSeenIds";
export function newsSeen(news) {
  let ids = store.get(SEEN_KEY, null);
  if (!Array.isArray(ids)) {
    const cutoff = Date.now() - 14 * DAY;
    ids = [...new Set([...store.get("readNews", []), ...news.filter((n) => !n.date || n.date < cutoff).map((n) => n.id)])];
    store.set(SEEN_KEY, ids);
  }
  return new Set(ids);
}
function markSeen(seen, id) {
  if (seen.has(id)) return;
  seen.add(id);
  store.set(SEEN_KEY, [...seen].slice(-1000));
}

const fmtMonth = new Intl.DateTimeFormat("sv-SE", { month: "long" });
const narrow = () => matchMedia("(max-width: 900px)").matches;

export async function renderNyheter(ctx) {
  ctx.root.append(loading(6));
  const news = await getNews();
  if (!ctx.alive()) return;
  if (!news.length) {
    ctx.sub("Inga nyheter");
    ctx.root.replaceChildren(empty("Inga nyheter", "Nyheter från skolan hamnar här.", { icon: "news" }));
    return;
  }
  const seen = newsSeen(news);
  const excerpt = new Map(news.map((n) => [n.id, clip(text(n.html), 90)]));
  const now = new Date();
  const q = h("input", { type: "search", placeholder: "Sök i nyheter", "aria-label": "Sök i nyheter", class: "nyh-search" });
  const list = h("ul", { class: "list has-unread nyh-list" });
  const reader = h("article", { class: "reader" });
  const split = h("div", { class: "split" }, h("div", { class: "pane-list" }, q, list), reader);
  let selected = ctx.params[0] ? Number(ctx.params[0]) : null;

  const drawList = () => {
    const term = q.value.trim().toLowerCase();
    const shown = news.filter((n) => !term || n.title.toLowerCase().includes(term) || text(n.html).toLowerCase().includes(term));
    const rows = [];
    let lastMonth = null;
    for (const n of shown) {
      const mk = n.date ? `${n.date.getFullYear()}-${n.date.getMonth()}` : "";
      if (mk !== lastMonth) {
        lastMonth = mk;
        rows.push(h("li", { class: "group-head" }, n.date
          ? `${cap(fmtMonth.format(n.date))}${n.date.getFullYear() !== now.getFullYear() ? ` ${n.date.getFullYear()}` : ""}` : "Utan datum"));
      }
      const unread = !seen.has(n.id);
      rows.push(h("li", {
        class: `link${n.id === selected ? " active" : ""}${unread ? " unread" : ""}`,
        "aria-current": n.id === selected ? "true" : null,
        onclick: () => choose(n.id),
      },
        h("div", { class: "main" },
          h("div", { class: "title" }, unread ? sr("Oläst: ") : null, n.title),
          n.author || excerpt.get(n.id) ? h("div", { class: "meta one" },
            n.author ? h("span", { class: "nyh-author" }, person(n.author)) : null,
            n.author && excerpt.get(n.id) ? " · " : null, excerpt.get(n.id) || null) : null),
        h("div", { class: "aside" }, n.date ? smartDate(n.date) : "")));
    }
    list.replaceChildren(...rows);
    if (!shown.length) list.replaceChildren(h("li", {}, h("span", { class: "muted" }, `Inga träffar för "${q.value.trim()}".`)));
  };
  const placeholder = () => {
    const unread = news.filter((n) => !seen.has(n.id)).length;
    split.classList.remove("has-detail");
    reader.replaceChildren(h("div", { class: "reader-empty" }, `Välj en nyhet i listan. ${unread ? `${unread} ${unread === 1 ? "oläst" : "olästa"}.` : "Alla är lästa."}`));
  };
  const select = (id, focus = true) => {
    const n = news.find((x) => x.id === id);
    if (!n) { selected = null; placeholder(); drawList(); return; }
    selected = id;
    markSeen(seen, n.id);
    const title = h("h2", { tabindex: "-1" }, n.title);
    reader.replaceChildren(
      backLink("Alla nyheter", "#/nyheter"),
      title,
      h("div", { class: "meta" }, [n.date && fmt.date.format(n.date), n.author && person(n.author)].filter(Boolean).join(" · ")),
      n.image ? h("img", { class: "hero-img nyh-hero", src: fileUrl(n.image), alt: "", loading: "lazy" }) : null,
      h("div", { class: "prose", html: sanitize(n.html) }),
      n.attachments?.length ? h("div", { class: "files" }, n.attachments.map((a) => h("a", { href: fileUrl(a.url || a.fileUrl), target: "_blank", rel: "noopener" }, icon("paperclip", 15), a.title || a.name || "Bilaga"))) : null);
    split.classList.add("has-detail");
    drawList();
    if (focus) {
      if (narrow()) window.scrollTo(0, 0);
      title.focus({ preventScroll: true });
    }
  };
  // Smal skärm: ny historikpost, så att webbläsarens bakåtknapp går tillbaka till listan.
  const choose = (id) => {
    const url = `#/nyheter/${id}`;
    if (narrow()) history.pushState(null, "", url); else history.replaceState(null, "", url);
    select(id);
  };
  q.addEventListener("input", drawList);
  const month = news.filter((n) => n.date && n.date.getMonth() === now.getMonth() && n.date.getFullYear() === now.getFullYear()).length;
  ctx.sub(`${month} nya denna månad · ${news.length} totalt`);
  ctx.root.replaceChildren(split);
  // Bred skärm: läsrutan visar senaste nyheten direkt (bara lokal läst-status, inget skrivanrop).
  // Smal skärm: listan först, läsaren när en nyhet väljs.
  if (selected != null) select(selected);
  else if (!narrow()) select(news[0].id, false);
  else { placeholder(); drawList(); }
}

// ---------- dokument ----------

export async function renderDokument(ctx) {
  ctx.root.append(loading("table", 6));
  const [docs, links] = await Promise.all([getDocuments(), getLinks().catch(() => [])]);
  if (!ctx.alive()) return;
  const types = [...new Set(docs.map((d) => d.type).filter(Boolean))].sort();
  let type = "";
  let sort = { key: "date", desc: true };
  const q = h("input", { type: "search", placeholder: "Sök dokument", "aria-label": "Sök dokument" });
  const sel = h("select", { "aria-label": "Typ" }, h("option", { value: "" }, "Alla typer"), types.map((t) => h("option", { value: t }, t)));
  const tbody = h("tbody");
  const th = (label, key, cls = "") => sortTh(label, {
    active: sort.key === key, dir: sort.desc ? "desc" : "asc", cls,
    onClick: () => { sort = { key, desc: sort.key === key ? !sort.desc : key === "date" }; draw(); },
  });
  const table = h("table", { class: "table dok-table" });
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const rows = docs.filter((d) => (!type || d.type === type) && (!term || `${d.title} ${d.description || ""}`.toLowerCase().includes(term)))
      .sort((a, b) => {
        const v = sort.key === "date" ? (a.date || 0) - (b.date || 0) : sort.key === "size" ? a.fileSize - b.fileSize : String(a[sort.key] || "").localeCompare(String(b[sort.key] || ""), "sv");
        return sort.desc ? -v : v;
      });
    table.replaceChildren(
      h("thead", {}, h("tr", {}, th("Titel", "title"), th("Typ", "type", "hide-sm"), th("Storlek", "size", "num hide-sm"), th("Publicerad", "date", "r"), h("th", {}, sr("Ladda ner")))),
      tbody);
    tbody.replaceChildren(...rows.map((d) => h("tr", d.fileUrl ? { class: "link", onclick: () => window.open(fileUrl(d.fileUrl), "_blank", "noopener"), "aria-label": `Öppna ${d.title}` } : {},
      h("td", {}, h("div", { class: "dok-title" }, icon("file", 16), h("span", {}, cap(d.title))), d.description ? h("div", { class: "muted small dok-desc" }, d.description) : null),
      h("td", { class: "dok-type hide-sm" }, d.type || ""),
      h("td", { class: "num nowrap hide-sm" }, bytes(d.fileSize)),
      h("td", { class: "r nowrap" }, d.date ? smartDate(d.date) : ""),
      h("td", { class: "r" }, d.fileUrl ? h("a", { class: "icon-btn", href: fileUrl(d.fileUrl, true), title: "Ladda ner", "aria-label": `Ladda ner ${d.title}`, onclick: (e) => e.stopPropagation() }, icon("download", 16)) : null))));
    if (!rows.length) tbody.replaceChildren(h("tr", {}, h("td", { colspan: 5, class: "muted" }, "Inga dokument matchar.")));
  };
  q.addEventListener("input", draw);
  sel.addEventListener("change", () => { type = sel.value; draw(); });
  const latest = docs.reduce((m, d) => (d.date && (!m || d.date > m) ? d.date : m), null);
  ctx.sub(docs.length ? `${docs.length} dokument${latest ? ` · senast tillagt ${smartDate(latest)}` : ""}` : "Inga dokument");
  draw();
  ctx.root.replaceChildren(...[
    docs.length ? h("div", { class: "dok-filter" }, q, types.length > 1 ? sel : null) : null,
    docs.length ? h("div", { class: "table-wrap" }, table) : empty("Inga dokument", "Dokument som skolan publicerar hamnar här.", { icon: "file" }),
    links.length ? h("section", { class: "section", style: "margin-top:32px" }, h("h2", { class: "section-title" }, "Länkar"),
      h("ul", { class: "list" }, links.map((l) => h("li", {}, h("div", { class: "main" },
        h("a", { href: safeHref(l.url || l.linkUrl), target: "_blank", rel: "noopener noreferrer", class: "title" }, l.title || l.url), l.description ? h("div", { class: "meta" }, l.description) : null))))) : null,
  ].filter(Boolean));
}

// Länkar från hubben: bara http(s)/mailto eller relativa. Kontrolltecken och blanksteg
// tas bort före schemakontrollen (webbläsaren ignorerar dem, t.ex. "java\tscript:").
function safeHref(u) {
  const s = String(u || "").replace(/[\u0000-\u0020\u007f-\u009f]/g, "");
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  return !m || /^(https?|mailto)$/i.test(m[1]) ? String(u || "").trim() : "#";
}

// ---------- notiser ----------

const NOTIF_ICON = { calendarv2: "calendar", calendar: "calendar", news: "news", attendance: "absence", assessmentv2: "assessment", uol: "planning", uolv2: "planning", message: "mail", task: "tasks", documentation: "documentation", meeting: "meeting", onlinetest: "test" };
const notifIcon = (n) => (/document/i.test(n.entityTypeString || "") ? "file" : NOTIF_ICON[String(n.appType || "").toLowerCase()] || "bell");
// "Fil publicerad", "Nyhet" m.fl. säger inget mer än rubriken.
const GENERIC_SUB = /^(nyhet|fil|planering|händelse|kalenderhändelse|dokument)( publicerad)?$|publicerad$/i;

function notifText(n) {
  const sub = String(n.subTitle || "").trim();
  const subj = String(n.subjectsCourses || "").trim();
  const useSub = sub && sub !== n.title && sub !== subj && !GENERIC_SUB.test(sub);
  return { title: useSub ? sub : n.title, meta: [useSub ? n.title : null, subj].filter(Boolean).join(" · ") };
}

export async function renderNotiser(ctx) {
  ctx.root.append(loading(6));
  let seq = 0;
  const load = async (fresh = false) => {
    const my = ++seq;
    let list;
    try { list = await getNotifications({ fresh }); }
    catch (e) { if (ctx.alive() && my === seq) ctx.root.replaceChildren(errorBox(e, () => load(true))); return; }
    if (!ctx.alive() || my !== seq) return;
    list = [...list].sort((a, b) => (b.date || 0) - (a.date || 0));
    const unread = list.filter((n) => n.unread);
    const today = startOfDay(new Date());
    const sinceYesterday = list.filter((n) => n.date && n.date >= addDays(today, -1)).length;
    ctx.sub(sinceYesterday ? `${sinceYesterday} ${sinceYesterday === 1 ? "ny" : "nya"} sedan i går` : unread.length ? `${unread.length} olästa` : "Inga nya notiser");
    ctx.toolbar(
      unread.length ? h("button", { class: "btn small", onclick: async () => {
        try { await markNotifications(unread.map((n) => n.id)); } catch (e) { toast(e.message, "err"); return; }
        invalidate(); toast("Markerade som lästa"); load(true);
      } }, icon("check", 15), "Markera alla som lästa") : null,
      h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => load(true) }, icon("refresh")));
    if (!list.length) {
      ctx.root.replaceChildren(empty("Inga notiser", "Notiser om nya händelser, planeringar och frånvaro hamnar här.", { icon: "bell" }));
      return;
    }
    // Grupper: Idag, Igår, veckodag senaste veckan, äldre per vecka.
    // Samma rubrik och typ samma dag slås ihop till en rad med antal.
    const groupOf = (d) => {
      if (!d) return { key: "x", label: "Utan datum", old: true };
      const diff = Math.round((today - startOfDay(d)) / DAY);
      if (diff <= 0) return { key: "d0", label: "Idag" };
      if (diff === 1) return { key: "d1", label: "Igår" };
      if (diff < 7) return { key: iso(d), label: fmt.day.format(d) };
      return { key: `w${d.getFullYear()}-${weekNo(d)}`, label: `Vecka ${weekNo(d)}`, old: true };
    };
    const groups = new Map();
    for (const n of list) {
      const g = groupOf(n.date);
      if (!groups.has(g.key)) groups.set(g.key, { ...g, rows: new Map() });
      const t = notifText(n);
      const rk = `${n.date ? iso(n.date) : ""}|${n.appType}|${t.title}|${t.meta}`;
      const rows = groups.get(g.key).rows;
      if (!rows.has(rk)) rows.set(rk, { ...t, items: [] });
      rows.get(rk).items.push(n);
    }
    const out = [];
    for (const g of groups.values()) {
      out.push(h("li", { class: "group-head" }, g.label));
      for (const r of g.rows.values()) {
        const n = r.items[0];
        const isNew = r.items.some((x) => x.unread);
        out.push(h("li", {
          class: `link ntf-row${isNew ? " unread" : ""}`,
          onclick: () => {
            const ids = r.items.filter((x) => x.unread).map((x) => x.id);
            if (ids.length) { markNotifications(ids).catch(() => {}); }
            location.hash = notifRoute(n);
          },
        },
          h("span", { class: "ntf-icon", title: appLabel(n.appType) }, icon(notifIcon(n), 16), sr(`${appLabel(n.appType)}: `)),
          h("div", { class: "main" },
            h("div", { class: "title" }, isNew ? sr("Oläst: ") : null, r.title, r.items.length > 1 ? h("span", { class: "ntf-n" }, ` (${r.items.length})`) : null),
            r.meta ? h("div", { class: "meta" }, r.meta) : null),
          h("div", { class: "aside" }, n.date ? (g.old ? `${fmt.day.format(n.date)} ${fmt.time.format(n.date)}` : fmt.time.format(n.date)) : "")));
      }
    }
    ctx.root.replaceChildren(h("ul", { class: "list has-unread ntf-list" }, out));
  };
  await load();
}

const APP_LABELS = { CalendarV2: "Kalender", News: "Information", Attendance: "Frånvaro", Uol: "Planering", UolV2: "Planering", Message: "Meddelande", Task: "Uppgift", AssessmentV2: "Bedömning", Documentation: "Dokumentation", Meeting: "Möte" };
const APP_LABELS_LC = Object.fromEntries(Object.entries(APP_LABELS).map(([k, v]) => [k.toLowerCase(), v]));
const appLabel = (t) => APP_LABELS[t] || APP_LABELS_LC[String(t || "").toLowerCase()] || t || "Övrigt";

// Måndag i ISO-vecka, som ÅÅÅÅ-MM-DD.
function isoWeekMonday(year, week) {
  const jan4 = new Date(year, 0, 4);
  const mon = new Date(jan4);
  mon.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (week - 1) * 7);
  return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
}
