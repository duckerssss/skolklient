// Schema (tidsrutnät), Kalender (agenda) och Läxor & prov.

import {
  h, icon, monday, addDays, iso, sameDay, weekNo, fmt, relDay, cap, startOfDay,
  sanitize, text, clip, subjectChip, subjStyle, normSubject, isNeutral, swatch, subjectLabel,
  loading, empty, errorBox, store, modal, fileUrl, DAY, kv, seg, section, plural, setNavCount,
} from "../core.js";
import { getTimetable, getCalendar, getAttachments, isTodo, getTasks } from "../data.js";

// ---------- gemensamt ----------

export function weekNav(ctx, getWeek, setWeek, onChange, unit = 7) {
  const label = h("span", { class: "label" });
  const upd = () => {
    const w = getWeek();
    label.textContent = unit === 7 ? `Vecka ${weekNo(w)}` : `${fmt.short.format(w)} – ${fmt.short.format(addDays(w, unit - 1))}`;
  };
  const go = (n) => { setWeek(n === 0 ? monday(new Date()) : addDays(getWeek(), unit * n)); upd(); onChange(); };
  upd();
  const nav = h("div", { class: "week-nav" },
    h("button", { class: "icon-btn", title: "Föregående", "aria-label": "Föregående", onclick: () => go(-1) }, icon("left")),
    label,
    h("button", { class: "icon-btn", title: "Nästa", "aria-label": "Nästa", onclick: () => go(1) }, icon("right")),
    h("button", { class: "btn small", style: "margin-left:4px", onclick: () => go(0) }, "Idag"));
  nav.go = go;
  return nav;
}

export function timeRange(a, b) { return b ? `${fmt.time.format(a)}–${fmt.time.format(b)}` : fmt.time.format(a); }

const teachers = (t) => String(t || "").split(/\s{2,}|;\s*/).map((x) => x.trim()).filter(Boolean).join(", ");
// Prov, test, förhör, diagnos: får en konturetikett i stället för grå text.
export const isTest = (e) => /prov|test|förhör|diagnos/i.test(e.type || "") || (!e.type && /prov|test|förhör|diagnos/i.test(e.title || ""));
const LUNCH_RE = /^(lunch|rast|mellanmål|frukost)/i;
const isLunch = (l) => LUNCH_RE.test(normSubject(l.title));

export function lessonModal(l) {
  return modal(normSubject(l.title) || l.title, h("div", {},
    kv([
      ["Tid", `${cap(fmt.dayLong.format(l.start))} · ${timeRange(l.start, l.end)}`],
      ["Sal", l.room],
      ["Lärare", teachers(l.teacher)],
      ["Ämne", isNeutral(l.title) ? null : subjectChip(l.title, l.title)],
    ]),
    l.note ? h("p", { class: "muted", style: "margin-top:12px" }, l.note) : null));
}

export async function eventModal(e) {
  const body = h("div", {},
    kv([
      ["Tid", `${cap(fmt.dayLong.format(e.start))} · ${e.allDay ? "hela dagen" : timeRange(e.start, e.end)}`],
      ["Typ", e.type ? cap(e.type) : null],
      ["Ämne", e.subjects.length ? h("span", { style: "display:inline-flex;gap:6px;flex-wrap:wrap" }, e.subjects.map((s) => subjectChip(s))) : null],
    ]),
    e.html ? h("div", { class: "prose", style: "margin-top:16px", html: sanitize(e.html) }) : null);
  if (e.hasAttachments) {
    const files = h("div", { class: "files" }, h("span", { class: "muted small" }, "Hämtar bilagor…"));
    body.append(files);
    getAttachments(e.id).then((list) => files.replaceChildren(...(list || []).map((f) =>
      h("a", { href: fileUrl(f.url), target: "_blank", rel: "noopener" }, icon("paperclip", 15), f.title)))).catch(() => files.replaceChildren("Kunde inte hämta bilagor."));
  }
  return modal(e.title, body);
}

// ---------- schema ----------

let ttWeek = monday(new Date());

// Samma ämne, samma tid (t.ex. halvklass i två salar) blir ett block med salarna ihopslagna.
function mergeLessons(lessons) {
  const out = [], byKey = new Map();
  for (const l of lessons) {
    const key = `${normSubject(l.title).toLowerCase()}|${+l.start}|${+l.end}|${l.allDay}`;
    const hit = byKey.get(key);
    if (hit) {
      if (l.room && !hit.rooms.includes(l.room)) hit.rooms.push(l.room);
      if (l.teacher && !hit.teacher.includes(l.teacher)) hit.teacher = [hit.teacher, l.teacher].filter(Boolean).join("; ");
      hit.room = hit.rooms.join(" / ");
      continue;
    }
    const m = { ...l, rooms: l.room ? [l.room] : [] };
    byKey.set(key, m); out.push(m);
  }
  return out;
}

export async function renderSchema(ctx) {
  const box = h("div");
  ctx.root.append(box);
  let seq = 0;
  let nav;
  const load = async (fresh = false) => {
    const my = ++seq, week = ttWeek; // ett snabbare svar för en äldre vecka får inte skriva över
    box.replaceChildren(loading("week"));
    let lessons, events;
    try {
      [lessons, events] = await Promise.all([
        getTimetable(week, { fresh }),
        getCalendar(week, addDays(week, 6), { fresh }).catch(() => []),
      ]);
    } catch (e) {
      if (ctx.alive() && my === seq) box.replaceChildren(errorBox(e, () => load(true)));
      return;
    }
    if (!ctx.alive() || my !== seq) return;
    lessons = mergeLessons(lessons);
    const real = lessons.filter((l) => !l.allDay && !isLunch(l));
    ctx.sub(`Vecka ${weekNo(week)} · ${plural(real.length, "lektion", "lektioner")}`);
    if (!lessons.length) {
      box.replaceChildren(empty(`Inga lektioner vecka ${weekNo(week)}`, "Lov, eller så är schemat inte publicerat än.",
        { icon: "schedule", action: h("button", { class: "btn small", onclick: () => nav.go(1) }, "Nästa vecka", icon("right", 15)) }));
      return;
    }
    if (matchMedia("(max-width: 900px)").matches) {
      // Smal skärm: en dag i taget.
      const todayIdx = (new Date().getDay() + 6) % 7;
      let idx = sameDay(monday(new Date()), week) && todayIdx < 5 ? todayIdx : 0;
      const gridBox = h("div");
      const draw = () => gridBox.replaceChildren(timetableGrid(week, lessons, events, [idx]));
      const daySeg = seg({
        label: "Dag", value: idx,
        items: Array.from({ length: 5 }, (_, i) => ({ value: i, label: cap(fmt.weekday.format(addDays(week, i))) })),
        onChange: (v) => { idx = v; draw(); },
      });
      daySeg.classList.add("tt-dayseg");
      draw();
      box.replaceChildren(daySeg, gridBox, subjectSummary(real));
    } else {
      box.replaceChildren(timetableGrid(week, lessons, events), subjectSummary(real));
    }
  };
  nav = weekNav(ctx, () => ttWeek, (w) => { ttWeek = w; }, () => load());
  ctx.toolbar(nav,
    h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => load(true) }, icon("refresh")));
  await load();
}

function subjectSummary(lessons) {
  const mins = new Map();
  for (const l of lessons) {
    const s = normSubject(l.title);
    mins.set(s, (mins.get(s) || 0) + (l.end - l.start) / 60000);
  }
  const rows = [...mins].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "sv"));
  if (!rows.length) return null;
  return h("details", { class: "tt-sum" },
    h("summary", {}, `Tid per ämne · ${plural(lessons.length, "lektion", "lektioner")}`),
    h("div", { class: "tt-sum-grid" }, rows.map(([s, m]) => h("div", { class: "tt-sum-row", title: `${Math.round(m)} minuter` },
      swatch(s), h("span", { class: "tt-sum-name" }, s), h("span", { class: "num" }, fmtHours(m))))));
}
const fmtHours = (m) => (m >= 60 ? `${(m / 60).toFixed(m % 60 ? 1 : 0).replace(".", ",")} h` : `${Math.round(m)} min`);

function timetableGrid(week, lessons, events, only = null) {
  const days = (only || [0, 1, 2, 3, 4]).map((i) => addDays(week, i));
  const timed = lessons.filter((l) => !l.allDay);
  const minH = timed.length ? Math.min(...timed.map((l) => l.start.getHours())) : 8;
  const maxH = Math.max(minH + 1, ...timed.map((l) => l.end.getHours() + (l.end.getMinutes() ? 1 : 0)));
  const hourPx = 64;
  const px = (d) => ((d.getHours() + d.getMinutes() / 60) - minH) * hourPx;
  const height = (maxH - minH) * hourPx;
  const today = new Date();

  const grid = h("div", { class: "tt", style: `--hour-px:${hourPx}px;--days:${days.length}` });
  grid.append(h("div", { class: "tt-head" }, h("div"),
    days.map((d) => h("div", { class: sameDay(d, today) ? "today" : "" }, `${cap(fmt.weekday.format(d))} ${d.getDate()}/${d.getMonth() + 1}`))));

  // heldagshändelser från kalendern
  const allDay = days.map((d) => events.filter((e) => e.allDay && startOfDay(e.start) <= d && d <= (e.end || e.start)));
  if (allDay.some((x) => x.length)) {
    grid.append(h("div", { class: "tt-allday" }), ...allDay.map((list) => h("div", { class: "tt-allday" },
      list.map((e) => h("button", { class: "tag", style: "border:0;cursor:pointer;text-align:left", title: e.title, onclick: () => eventModal(e) }, clip(e.title, 26))))));
  }

  const hours = h("div", { class: "tt-hours", style: `height:${height}px` });
  for (let x = minH; x < maxH; x++) hours.append(h("span", { class: x === minH ? "first" : null, style: `top:${(x - minH) * hourPx}px` }, `${String(x).padStart(2, "0")}`));
  grid.append(hours);

  for (const d of days) {
    const past = d < startOfDay(today);
    const col = h("div", { class: `tt-col${past ? " tt-past" : ""}`, style: `height:${height}px` });
    const list = timed.filter((l) => sameDay(l.start, d));
    // Överlappande lektioner läggs sida vid sida, bara inom sin egen krockgrupp.
    const clusters = [];
    for (const l of list) {
      const c = clusters.at(-1);
      if (c && l.start < c.end) { c.items.push(l); if (l.end > c.end) c.end = l.end; }
      else clusters.push({ end: l.end, items: [l] });
    }
    for (const c of clusters) {
      const lanes = [];
      for (const l of c.items) {
        let lane = lanes.findIndex((end) => end <= l.start);
        if (lane < 0) { lane = lanes.length; lanes.push(l.end); } else lanes[lane] = l.end;
        l._lane = lane;
      }
      for (const l of c.items) l._n = lanes.length;
    }
    for (const l of list) {
      const top = px(l.start), hgt = Math.max(22, px(l.end) - px(l.start) - 2);
      const w = 100 / l._n;
      col.append(h("div", {
        class: `tt-ev${isNeutral(l.title) ? " tt-neutral" : ""}`, role: "button", tabindex: "0",
        style: `${subjStyle(l.title)};top:${top}px;height:${hgt}px;left:calc(${w * l._lane}% + 3px);right:auto;width:calc(${w}% - 6px)`,
        title: `${l.title} ${timeRange(l.start, l.end)} ${l.room}`,
        onclick: () => lessonModal(l),
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); lessonModal(l); } },
      }, h("b", {}, normSubject(l.title)), h("span", {}, [timeRange(l.start, l.end), l.room].filter(Boolean).join(" · "))));
    }
    if (sameDay(d, today) && today.getHours() >= minH && today.getHours() < maxH) col.append(h("div", { class: "tt-now", style: `top:${px(today)}px`, "aria-hidden": "true" }));
    grid.append(col);
  }
  return grid;
}

// ---------- kalender ----------

let calStart = monday(new Date());
const CAL_DAYS = 28;

export async function renderKalender(ctx) {
  // #/kalender/ÅÅÅÅ-MM-DD[/händelse-id] hoppar till veckan och öppnar händelsen.
  const jump = ctx.params[0] && /^\d{4}-\d{2}-\d{2}$/.test(ctx.params[0]) ? new Date(`${ctx.params[0]}T00:00:00`) : null;
  const openId = ctx.params[1] ? Number(ctx.params[1]) : null;
  if (jump) calStart = monday(jump);
  let opened = false;
  const box = h("div");
  let filter = store.get("calFilter", "");
  ctx.root.append(box);
  let seq = 0;
  const load = async (fresh = false) => {
    const my = ++seq;
    box.replaceChildren(loading(6));
    let events;
    try { events = await getCalendar(calStart, addDays(calStart, CAL_DAYS - 1), { fresh }); }
    catch (e) { if (ctx.alive() && my === seq) box.replaceChildren(errorBox(e, () => load(true))); return; }
    if (!ctx.alive() || my !== seq) return;
    const types = [...new Set(events.map((e) => e.type).filter(Boolean))].sort();
    // Sparat filter som inte finns i perioden visas ändå, så att listan inte ser ofiltrerad ut.
    if (filter && !types.includes(filter)) types.push(filter);
    const sel = h("select", { "aria-label": "Filtrera typ", onchange: () => { filter = sel.value; store.set("calFilter", filter); draw(); } },
      h("option", { value: "" }, "Alla typer"), types.map((t) => h("option", { value: t, selected: t === filter }, events.some((e) => e.type === t) ? t : `${t} (0)`)));
    const list = h("div");
    const draw = () => {
      const shown = events.filter((e) => !filter || e.type === filter);
      ctx.sub(calSummary(shown));
      list.replaceChildren(agenda(shown, calStart, CAL_DAYS));
    };
    box.replaceChildren(h("div", { class: "kal-filter" }, sel), list);
    draw();
    if (openId && !opened) {
      opened = true;
      const ev = events.find((e) => e.id === openId);
      if (ev) eventModal(ev);
    }
  };
  ctx.toolbar(
    weekNav(ctx, () => calStart, (w) => { calStart = w; }, () => load(), CAL_DAYS),
    h("a", { class: "btn small", href: "/api/export.ics?weeks=8", download: "skola.ics", title: "Exportera schema och kalender till din kalenderapp" }, icon("download", 15), "Exportera .ics"),
    h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => load(true) }, icon("refresh")));
  await load();
}

// "16 händelser · 7 prov · 2 läxor": antal per typ, största först, utan nollor.
function calSummary(events) {
  const byType = new Map();
  for (const e of events) if (e.type) byType.set(e.type, (byType.get(e.type) || 0) + 1);
  const parts = [...byType].sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([t, n]) => `${n} ${typePlural(t, n)}`);
  return [plural(events.length, "händelse", "händelser"), ...parts].join(" · ");
}
const TYPE_PL = { "läxa": "läxor", "uppgift": "uppgifter", "veckobrev": "veckobrev", "utflykter/studiebesök": "utflykter/studiebesök", "enkäter": "enkäter" };
function typePlural(t, n) {
  const lc = t.toLowerCase();
  return n === 1 ? lc : TYPE_PL[lc] || lc;
}

function agenda(events, from, days) {
  const rows = [];
  let lastWeek = null;
  const today = new Date();
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const list = events.filter((e) => startOfDay(e.start) <= d && d <= startOfDay(e.end || e.start));
    if (!list.length) continue;
    const wk = weekNo(d);
    if (wk !== lastWeek) {
      lastWeek = wk;
      const mon = monday(d);
      rows.push(h("li", { class: "group-head" }, `Vecka ${wk} · ${fmt.short.format(mon)}–${fmt.short.format(addDays(mon, 6))}`));
    }
    const isToday = sameDay(d, today);
    list.forEach((e, j) => {
      const lead = j === 0
        ? h("span", { class: `lead kal-date${isToday ? " today" : ""}` },
            h("b", {}, d.getDate()), h("span", {}, isToday ? "Idag" : fmt.weekday.format(d)))
        : h("span", { class: "lead kal-date" });
      const li = eventRow(e, lead);
      if (j === 0) li.classList.add("kal-first");
      rows.push(li);
    });
  }
  return rows.length ? h("ul", { class: "list dense kal-list" }, rows)
    : empty("Inga händelser i perioden", "Byt period med pilarna, eller välj Alla typer.", { icon: "calendar" });
}

// Den gemensamma kompakta raden för Läxor, Kalender och Idag.
// lead: en nod med klassen "lead" (datum, tid eller avbockning).
export function eventRow(e, lead = null) {
  const subj = e.subjects[0];
  const desc = e.html ? clip(text(e.html), 120) : "";
  const time = e.allDay ? "" : timeRange(e.start, e.end);
  const phone = [subj && normSubject(subj), e.type && cap(e.type), time].filter(Boolean).join(" · ");
  return h("li", { class: "link kal-row", onclick: () => eventModal(e) },
    lead || h("span", { class: "lead" }),
    h("span", { class: "subj-col" }, subj ? subjectLabel(subj) : null),
    h("div", { class: "main" },
      h("div", { class: "title" }, e.title),
      desc || phone ? h("div", { class: "meta" }, phone ? h("span", { class: "only-sm" }, desc ? `${phone} · ` : phone) : null, desc) : null),
    h("div", { class: "aside" },
      time ? h("span", { class: "num" }, time) : null,
      e.type ? (isTest(e) ? h("span", { class: "tag outline" }, cap(e.type)) : h("span", { class: "muted" }, cap(e.type))) : null));
}

// ---------- läxor & prov ----------

export async function renderLaxor(ctx) {
  const done = new Set(store.get("doneTodos", []));
  const showDone = { v: store.get("showDoneTodos", false) };
  const box = h("div");
  ctx.root.append(box);

  let seq = 0;
  const load = async (fresh = false) => {
    const my = ++seq;
    box.replaceChildren(loading(5));
    const from = addDays(startOfDay(new Date()), -7);
    const to = addDays(from, 42);
    let events, tasks;
    try {
      [events, tasks] = await Promise.all([
        getCalendar(from, to, { fresh }),
        getTasks({}).catch(() => null),
      ]);
    } catch (e) {
      if (ctx.alive() && my === seq) box.replaceChildren(errorBox(e, () => load(true)));
      return;
    }
    if (!ctx.alive() || my !== seq) return;
    const todos = events.filter(isTodo);
    const toggle = (id, on) => { on ? done.add(id) : done.delete(id); store.set("doneTodos", [...done]); draw(); };
    const draw = () => {
      const today = startOfDay(new Date());
      const visible = todos.filter((e) => showDone.v || !done.has(e.id));
      const overdue = visible.filter((e) => e.start < today && !done.has(e.id));
      const upcoming = visible.filter((e) => e.start >= today);
      const doneOld = visible.filter((e) => e.start < today && done.has(e.id));

      // Rubrikrad: samma antal och definition som menyns märke (ej avbockade läxor och prov
      // med startdatum idag till och med idag + 7 dagar), och nästa prov.
      const in7 = todos.filter((e) => e.start >= today && e.start < addDays(today, 8) && !done.has(e.id));
      const week = in7.length;
      const tests7 = in7.filter(isTest).length;
      const nextTest = todos.find((e) => e.start >= today && isTest(e) && !done.has(e.id));
      let sub = week ? `${week} att göra de närmaste 7 dagarna${tests7 === week ? ", alla prov" : tests7 ? `, varav ${plural(tests7, "prov", "prov")}` : ""}`
        : "Inget att göra de närmaste 7 dagarna";
      if (nextTest) {
        const subj = nextTest.subjects[0] ? ` (${normSubject(nextTest.subjects[0])})` : "";
        sub += ` · nästa prov ${dayWord(nextTest.start, today).toLowerCase()}${subj}`;
      }
      ctx.sub(sub);
      setNavCount("laxor", week, `${week} inom en vecka`);

      const row = (e, withDate = false) => {
        const cb = h("input", { type: "checkbox", class: "check", checked: done.has(e.id), onclick: (ev) => { ev.stopPropagation(); toggle(e.id, cb.checked); } });
        const hit = h("label", { class: "check-hit", "aria-label": `Klar: ${e.title}`, onclick: (ev) => ev.stopPropagation() }, cb);
        // Samma kolumnbredd i alla sektioner (tom datumcell i veckogrupperna) så att ämne och titel linjerar.
        const lead = h("span", { class: `lead lax-lead wide${withDate ? "" : " nodate"}` }, hit,
          h("span", { class: "lax-date" }, withDate ? fmt.day.format(e.start) : ""));
        const li = eventRow(e, lead);
        if (done.has(e.id)) li.classList.add("done");
        return li;
      };
      const groups = [];
      if (overdue.length) {
        groups.push(section({ title: `Ej avbockat (${overdue.length})`, meta: "datum har passerat" },
          h("ul", { class: "list dense" }, overdue.map((e) => row(e, true)))));
      }
      // Vecka först, sedan dag.
      const thisMon = monday(today);
      const byWeek = new Map();
      for (const e of upcoming) {
        const k = iso(monday(e.start));
        if (!byWeek.has(k)) byWeek.set(k, []);
        byWeek.get(k).push(e);
      }
      for (const [k, list] of byWeek) {
        const mon = new Date(`${k}T00:00:00`);
        const diffW = Math.round((mon - thisMon) / (7 * DAY));
        const title = diffW === 0 ? "Den här veckan" : diffW === 1 ? `Nästa vecka · v. ${weekNo(mon)}` : `v. ${weekNo(mon)}`;
        const items = [];
        let lastDay = null;
        for (const e of list) {
          const dk = iso(e.start);
          if (dk !== lastDay) {
            lastDay = dk;
            const d = startOfDay(e.start);
            const days = Math.round((d - today) / DAY);
            items.push(h("li", { class: "group-head lax-gh" },
              h("span", {}, dayWord(d, today)),
              h("span", { class: "lax-gh-r" }, days > 1 ? `om ${days} dagar` : fmt.day.format(d))));
          }
          items.push(row(e));
        }
        const tN = list.filter(isTest).length;
        groups.push(section({ title, meta: [tN && plural(tN, "prov", "prov"), list.length - tN && plural(list.length - tN, "läxa", "läxor")].filter(Boolean).join(", ") },
          h("ul", { class: "list dense" }, items)));
      }
      if (doneOld.length) groups.push(section({ title: "Avklarat", meta: `${doneOld.length} avbockade` }, h("ul", { class: "list dense" }, doneOld.map((e) => row(e, true)))));
      const t = tasks?.items || [];
      if (t.length) groups.push(section({ title: "Uppgifter", more: ["#/uppgifter", `Visa alla ${t.length}`] },
        h("ul", { class: "list" }, t.slice(0, 8).map((x) => h("li", { class: "link", onclick: () => { location.hash = `#/uppgifter/${x.id}`; } }, h("div", { class: "main" }, h("div", { class: "title" }, x.title || "Uppgift")))))));
      box.replaceChildren(...(groups.length ? groups : [empty(`Inget inlagt till och med ${fmt.short.format(to)}`, "Läxor och prov som lärarna lägger in i kalendern hamnar här.", { icon: "checklist" })]));
    };
    draw();
  };
  const sd = h("label", { class: "small lax-showdone" },
    h("input", { type: "checkbox", class: "check", checked: showDone.v, onchange: (e) => { showDone.v = e.target.checked; store.set("showDoneTodos", showDone.v); load(); } }), "Visa avbockade");
  ctx.toolbar(sd, h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => load(true) }, icon("refresh")));
  await load();
}

// Idag/Imorgon, annars "ons 2 dec.".
function dayWord(d, today = startOfDay(new Date())) {
  const diff = Math.round((startOfDay(d) - today) / DAY);
  return diff === 0 || diff === 1 ? relDay(d) : fmt.day.format(d);
}
