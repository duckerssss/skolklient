// Frånvaro, Uppgifter, Planeringar, Bedömningar, Dokumentation, eTest, Mötesbokning.

import {
  h, icon, fmt, relDay, parseDate, sanitize, text, clip, person, loading, empty, toast, modal, hub,
  confirmAction, subjectChip, subjStyle, normSubject, fileUrl, section, startOfDay, iso, errorBox,
  subjectLabel, status, newMark, seg, backLink, validDate, smartDate, fmtMin, plural, monday, weekNo, addDays, DAY, sr,
} from "../core.js";
import {
  getAttendanceApp, getAttendanceList, getLeaveRequests, getUolApp, getUol, getAssessmentApp, getGrid,
  getUolAssessment, getSummaryLgr22, getTaskApp, getTasks, getTask, getMeetings, getConference,
  getConferenceHistory, getExtraAdaptations, getOnlineTests, invalidate,
} from "../data.js";

// Länkar från hubben: bara http(s) och mailto, annars ingen href (skyddar mot javascript:).
const safeUrl = (u) => { try { return ["http:", "https:", "mailto:"].includes(new URL(u, location.href).protocol) ? u : null; } catch { return null; } };

const refreshBtn = (fn) => h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: fn }, icon("refresh"));

// Svenska datumtexter från hubben ("den 18 februari 2025", "Tisdag 18 feb 2025"). Ogiltiga/1970 blir null.
const SV_MON = { jan: 0, feb: 1, mar: 2, apr: 3, maj: 4, jun: 5, jul: 6, aug: 7, sep: 8, okt: 9, nov: 10, dec: 11 };
function parseSv(v) {
  const m = /(\d{1,2})\s+([a-zåäö]{3,})\.?\s+(\d{4})/i.exec(String(v || ""));
  if (m) {
    const mo = SV_MON[m[2].slice(0, 3).toLowerCase()];
    if (mo != null) return validDate(new Date(+m[3], mo, +m[1]));
  }
  return validDate(parseDate(v));
}
const dayDate = (d) => `${fmt.weekday.format(d)} ${smartDate(d)}`;
// Läsåret börjar 1 augusti.
const schoolYearStart = (now = new Date()) => new Date(now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1, 7, 1);

// Mobil: tillbaka-länk som stänger detaljvyn i en master/detail-split.
function closeDetail(split, label, href, after) {
  const a = backLink(label, href);
  a.addEventListener("click", (e) => {
    e.preventDefault();
    history.replaceState(null, "", href);
    split.classList.remove("has-detail");
    after?.();
  });
  return a;
}

// Markera vald rad utan att bygga om listan (fokus och scroll ligger kvar).
function markActive(list, id) {
  for (const li of list.children) {
    const on = li.dataset.id === String(id);
    li.classList.toggle("active", on);
    if (on) li.setAttribute("aria-current", "true"); else li.removeAttribute("aria-current");
  }
}
// Bygg om en lista men behåll fokus på samma rad.
function keepFocus(list, fn) {
  const id = list.contains(document.activeElement) ? document.activeElement.dataset?.id : null;
  fn();
  if (id) list.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true });
}

// ---------- frånvaro ----------

export async function renderFranvaro(ctx) {
  ctx.root.append(loading("table", 6));
  const [app, list, leave] = await Promise.all([getAttendanceApp(true), getAttendanceList(), getLeaveRequests().catch(() => [])]);
  if (!ctx.alive()) return;
  ctx.toolbar(
    app.canRequestLeave ? h("button", { class: "btn small", onclick: () => leaveDialog(ctx) }, icon("plus", 15), "Ansök om ledighet") : null,
    refreshBtn(() => ctx.rerender()));

  // statistik
  const today = startOfDay(new Date());
  const yearStart = schoolYearStart();
  const mins = (x) => Number(x.minutes) || 0;
  const future = list.filter((x) => x.date && x.date >= today).sort((a, b) => a.date - b.date);
  const pastAll = list.filter((x) => !(x.date && x.date >= today)).sort((a, b) => (b.date || 0) - (a.date || 0));
  const year = pastAll.filter((x) => !x.date || x.date >= yearStart);
  const minutes = year.reduce((s, x) => s + mins(x), 0);
  const fullDays = year.filter((x) => !mins(x)).length;
  const isInvalid = (x) => /ogiltig/i.test(x.reason || "");

  // Underrubriken säger något annat än sammanfattningen nedanför: läsår + senaste tillfället.
  const ys = yearStart.getFullYear();
  const lastPast = year.find((x) => x.date);
  ctx.sub([`Läsåret ${ys}/${String(ys + 1).slice(2)}`,
    !year.length ? "ingen frånvaro hittills" : lastPast ? `senast frånvarande ${dayDate(lastPast.date)}` : null].filter(Boolean).join(" · "));

  const parts = [];
  // Panelen skickar RegType "day" (hela dagen); lektionsfrånvaro kräver eget gränssnitt.
  if (app.canRegisterDayAbsence) parts.push(reportPanel(ctx, app));

  // sammanfattning i två rader
  const upcomingBy = {};
  for (const x of future) { const r = (x.reason || "frånvaro").toLowerCase(); upcomingBy[r] = (upcomingBy[r] || 0) + 1; }
  parts.push(h("div", { class: "frv-summary" },
    h("p", { class: "facts frv-facts" },
      h("span", { class: "frv-lbl" }, "Hittills i år"),
      h("span", {}, h("b", {}, year.length), ` ${year.length === 1 ? "tillfälle" : "tillfällen"}`),
      minutes ? h("span", {}, h("b", {}, fmtMin(minutes)), " lektionstid") : null,
      fullDays ? h("span", {}, h("b", {}, fullDays), ` ${fullDays === 1 ? "heldag" : "heldagar"}`) : null),
    future.length ? h("p", { class: "facts frv-facts" },
      h("span", { class: "frv-lbl" }, "Kommande"),
      Object.entries(upcomingBy).map(([r, n]) => h("span", {}, `${n} ${r}`))) : null));

  // att åtgärda
  const invalid = year.filter(isInvalid);
  parts.push(section({ title: "Att åtgärda", meta: invalid.length ? plural(invalid.length, "ogiltig frånvaro", "ogiltiga frånvaron") : null },
    invalid.length ? h("ul", { class: "list" }, invalid.map((x) => h("li", {},
      h("span", { class: "frv-st" }, status("red", "Ogiltig")),
      h("div", { class: "main" },
        h("div", { class: "title" }, x.date ? dayDate(x.date) : x.shortDate, x.time ? h("span", { class: "muted" }, ` · ${x.time}`) : null),
        h("div", { class: "meta" }, [x.reason, x.subject && normSubject(x.subject), mins(x) ? `${mins(x)} min` : null].filter(Boolean).join(" · "))))))
      : h("p", { class: "muted small" }, "Ingen ogiltig frånvaro")));

  // per ämne och per anledning
  const bySubj = new Map();
  for (const x of year) {
    if (!x.subject) continue;
    const k = normSubject(x.subject);
    const o = bySubj.get(k) || { name: x.subject, n: 0, min: 0 };
    o.n++; o.min += mins(x); bySubj.set(k, o);
  }
  const subjRows = [...bySubj.values()].sort((a, b) => (b.min - a.min) || (b.n - a.n));
  const anyMin = subjRows.some((o) => o.min);
  const maxV = Math.max(1, ...subjRows.map((o) => anyMin ? o.min : o.n));
  const byReason = {};
  for (const x of year) byReason[x.reason || "Okänd"] = (byReason[x.reason || "Okänd"] || 0) + 1;
  const reasonRows = Object.entries(byReason).sort((a, b) => b[1] - a[1]);
  // per månad, från läsårets start till nu: kompakt tabell under "Per anledning".
  const months = [];
  for (let d = new Date(yearStart); d <= today && months.length < 11; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const inM = year.filter((x) => x.date && x.date.getFullYear() === d.getFullYear() && x.date.getMonth() === d.getMonth());
    months.push({ d, n: inM.length, min: inM.reduce((s, x) => s + mins(x), 0) });
  }
  const monthAnyMin = months.some((m) => m.min);
  const maxM = Math.max(1, ...months.map((m) => monthAnyMin ? m.min : m.n));
  const monFmt = new Intl.DateTimeFormat("sv-SE", { month: "long" });
  const monthSec = year.length && months.length ? section({ title: "Per månad", meta: monthAnyMin ? "missad lektionstid" : "tillfällen" },
    h("table", { class: "table frv-month-t" },
      h("thead", {}, h("tr", {}, h("th", {}, "Månad"), h("th", { class: "frv-meter-col" }, h("span", { class: "sr" }, "Andel")), h("th", { class: "num" }, "Antal"), monthAnyMin ? h("th", { class: "num" }, "Tid") : null)),
      h("tbody", {}, months.map((m) => {
        const v = monthAnyMin ? m.min : m.n;
        const name = monFmt.format(m.d);
        return h("tr", { class: m.n ? "" : "frv-zero" },
          h("td", {}, name[0].toUpperCase() + name.slice(1)),
          h("td", { class: "frv-meter-col" }, h("span", { class: "meter", "aria-hidden": "true" }, h("i", { style: `width:${Math.round((v / maxM) * 100)}%` }))),
          h("td", { class: "num" }, m.n || "–"),
          monthAnyMin ? h("td", { class: "num nowrap" }, m.min ? fmtMin(m.min) : "–") : null);
      })))) : null;

  if (subjRows.length || reasonRows.length || monthSec) {
    parts.push(h("div", { class: "cols frv-cols" },
      subjRows.length ? section({ title: "Per ämne", meta: anyMin ? "missad lektionstid" : "tillfällen" },
        h("table", { class: "table frv-subj" },
          h("thead", {}, h("tr", {}, h("th", {}, "Ämne"), h("th", { class: "frv-meter-col hide-sm" }, h("span", { class: "sr" }, "Andel")), h("th", { class: "num" }, anyMin ? "Tid" : "Antal"))),
          h("tbody", {}, subjRows.map((o) => {
            const v = anyMin ? o.min : o.n;
            return h("tr", {},
              h("td", {}, subjectLabel(o.name)),
              h("td", { class: "frv-meter-col hide-sm" }, h("span", { class: "meter hue", style: subjStyle(o.name), "aria-hidden": "true" }, h("i", { style: `width:${Math.round((v / maxV) * 100)}%` }))),
              h("td", { class: "num nowrap", title: plural(o.n, "tillfälle", "tillfällen") }, anyMin ? (o.min ? fmtMin(o.min) : "–") : plural(o.n, "tillfälle", "tillfällen")));
          })))) : null,
      h("div", { class: "frv-side" },
        reasonRows.length ? section({ title: "Per anledning" },
          h("table", { class: "table" },
            h("thead", {}, h("tr", {}, h("th", {}, "Anledning"), h("th", { class: "num" }, "Tillfällen"))),
            h("tbody", {}, reasonRows.map(([r, n]) => h("tr", {}, h("td", {}, isInvalid({ reason: r }) ? status("red", r) : r), h("td", { class: "num" }, n)))))) : null,
        monthSec)));
  }

  const reasonCell = (x) => h("td", {}, isInvalid(x) ? status("red", x.reason) : (x.reason || "–"), x.comment ? h("div", { class: "muted small" }, x.comment) : null);
  const byCell = (x) => h("td", { class: "small hide-sm" }, /^system$/i.test((x.registeredByName || "").trim()) ? "" : person(x.registeredByName));
  const timeCell = (x) => h("td", { class: "nowrap" }, [x.time, mins(x) ? `${mins(x)} min` : null].filter(Boolean).join(" · ") || "Heldag");
  const dateCell = (x) => h("td", { class: "nowrap" }, x.date ? dayDate(x.date) : x.shortDate);

  if (future.length) {
    parts.push(section({ title: "Planerad ledighet", meta: plural(future.length, "dag", "dagar") }, h("div", { class: "table-wrap" }, h("table", { class: "table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Datum"), h("th", {}, "Tid"), h("th", {}, "Anledning"), h("th", { class: "hide-sm" }, "Registrerad av"))),
      h("tbody", {}, future.map((x) => h("tr", {}, dateCell(x), timeCell(x), reasonCell(x), byCell(x))))))));
  }
  parts.push(section({ title: "Registrerad frånvaro", meta: pastAll.length ? plural(pastAll.length, "tillfälle", "tillfällen") : null },
    pastAll.length ? h("div", { class: "table-wrap" }, h("table", { class: "table frv-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Datum"), h("th", {}, "Tid"), h("th", {}, "Lektion"), h("th", {}, "Anledning"), h("th", { class: "hide-sm" }, "Registrerad av"))),
      h("tbody", {}, pastAll.map((x) => h("tr", {}, dateCell(x), timeCell(x),
        h("td", {}, x.subject ? subjectLabel(x.subject) : ""), reasonCell(x), byCell(x))))))
      : empty("Ingen frånvaro registrerad", "Frånvaro som skolan registrerar visas här.", { icon: "absence" })));

  if (leave.length) {
    parts.push(section({ title: "Ledighetsansökningar", meta: String(leave.length) }, h("ul", { class: "list" }, leave.map((l) => h("li", {},
      h("div", { class: "main" },
        h("div", { class: "title" }, l.dateRangeTitle || `${l.fromDate} – ${l.toDate}`),
        h("div", { class: "meta" }, [l.requesterComment, l.createdByTitle && `Ansökt av ${l.createdByTitle}`].filter(Boolean).join(" · ")),
        l.approverComment ? h("div", { class: "meta" }, `Skolan: ${l.approverComment}`) : null),
      h("div", { class: "aside" }, status(leaveColor(l.status), leaveLabel(l.status)),
        l.showDeleteButton ? h("button", { class: "btn small danger", onclick: async () => {
          if (!(await confirmAction("Ta bort ansökan?", "Ledighetsansökan tas bort i InfoMentor.", "Ta bort", true))) return;
          try { await hub("/attendance/attendance/DeleteLeaveRequest", { id: l.id }); } catch (e) { toast(e.message, "err"); return; }
          invalidate(); toast("Borttagen"); ctx.rerender();
        } }, "Ta bort") : null))))));
  }
  ctx.root.replaceChildren(...parts);
}

function reportPanel(ctx, app) {
  const row = (day, label, date, absent, locked, comment) => h("div", { class: "frv-report-row" },
    h("div", { style: "min-width:160px" }, h("b", {}, label), h("div", { class: "muted small" }, fmt.dayLong.format(parseDate(date)))),
    absent ? status("amber", locked ? "Frånvaro registrerad" : "Frånvaro rapporterad") : status("green", "Närvarande"),
    comment ? h("span", { class: "muted small" }, comment) : null,
    h("span", { style: "margin-left:auto" }),
    locked ? h("span", { class: "muted small" }, "Kontakta skolan för ändring") :
      h("button", { class: absent ? "btn small" : "btn small primary", onclick: async () => {
        const ok = await confirmAction(absent ? "Ta bort frånvaroanmälan?" : `Anmäl frånvaro ${label.toLowerCase()}?`,
          absent ? "Frånvaroanmälan tas bort." : `Hela dagen (${fmt.dayLong.format(parseDate(date))}) anmäls som frånvaro till skolan.`, absent ? "Ta bort anmälan" : "Anmäl frånvaro");
        if (!ok) return;
        try {
          await hub("/attendance/attendance/registerAttendance", { day, present: absent, canAddSicknessToTimeRegistration: day === "today" ? app.canAddSicknessToday : app.canAddSicknessTomorrow, RegType: "day" });
          invalidate(); toast(absent ? "Anmälan borttagen" : "Frånvaro anmäld"); ctx.rerender();
        } catch (e) { toast(e.message, "err"); }
      } }, absent ? "Ångra" : "Anmäl frånvaro"));
  return section("Frånvaroanmälan", h("div", { class: "panel frv-report" },
    row("today", "Idag", app.absenceTodayDate, app.absentToday, app.absenceTodayLocked, app.absenceTodayComment),
    row("tomorrow", "Imorgon", app.absenceTomorrowDate, app.absentTomorrow, app.absenceTomorrowLocked, app.absenceTomorrowComment)));
}

async function leaveDialog(ctx) {
  const t = new Date(); t.setDate(t.getDate() + 2);
  const d = iso; // lokalt datum, inte UTC
  const fd = h("input", { type: "date", value: d(t) }), ft = h("input", { type: "time", value: "08:00" });
  const td = h("input", { type: "date", value: d(t) }), tt = h("input", { type: "time", value: "16:00" });
  const c = h("textarea", { rows: 3, placeholder: "Anledning" });
  const ok = await modal("Ansök om ledighet", h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:10px" },
    h("label", { class: "field" }, "Från datum", fd), h("label", { class: "field" }, "Från klockan", ft),
    h("label", { class: "field" }, "Till datum", td), h("label", { class: "field" }, "Till klockan", tt),
    h("label", { class: "field", style: "grid-column:1/-1" }, "Kommentar", c)),
  [{ label: "Avbryt", value: false }, { label: "Skicka ansökan", value: true, primary: true }]);
  if (!ok) return;
  if (!fd.value || !td.value || `${fd.value}T${ft.value || "00:00"}` > `${td.value}T${tt.value || "23:59"}`) { toast("Slutet måste ligga efter starten.", "err"); return; }
  try {
    const r = await hub("/attendance/attendance/CreateLeaveRequest", { id: null, fromDate: fd.value, fromTime: ft.value, toDate: td.value, toTime: tt.value, comment: c.value });
    if (r && r.success === false) throw new Error("Ansökan nekades.");
    invalidate(); toast("Ansökan skickad"); ctx.rerender();
  } catch (e) { toast(e.message, "err"); }
}

const leaveColor = (s) => ({ Approved: "green", Rejected: "red", Denied: "red" }[s] || "amber");
const leaveLabel = (s) => ({ Approved: "Godkänd", Rejected: "Avslagen", Denied: "Avslagen", Pending: "Väntar" }[s] || s);

// ---------- uppgifter ----------

export async function renderUppgifter(ctx) {
  ctx.root.append(loading(5));
  const app = await getTaskApp();
  if (!ctx.alive()) return;
  const years = app.filterOption?.academicYears?.options || [];
  const defYear = years.find((y) => y.selected)?.key || "";
  let year = defYear;
  const ysel = h("select", { "aria-label": "Läsår", onchange: () => { year = ysel.value; load(); } }, years.map((y) => h("option", { value: y.key, selected: y.key === year }, y.value)));
  const box = h("div");
  ctx.toolbar(years.length > 1 ? ysel : null, refreshBtn(() => load()));
  ctx.root.replaceChildren(box);

  let seq = 0;
  const load = async () => {
    const my = ++seq;
    box.replaceChildren(loading(4));
    let r;
    try { r = await getTasks({ academicYearId: year, subjects: "", teachers: "", courses: "" }); }
    catch (e) { if (ctx.alive() && my === seq) box.replaceChildren(errorBox(e, () => load())); return; }
    if (!ctx.alive() || my !== seq) return;
    const items = r?.items || [];
    const groups = { overdue: [], due: [], done: [] };
    for (const t of items) {
      const s = String(t.status || "").toLowerCase();
      const due = parseDate(t.dueDate);
      if (s === "done") groups.done.push(t);
      else if (due && due < startOfDay(new Date())) groups.overdue.push(t);
      else groups.due.push(t);
    }
    const nDue = r?.totalDue ?? groups.due.length, nOver = r?.totalOverdue ?? groups.overdue.length, nDone = r?.totalDone ?? groups.done.length;
    const none = year === defYear ? "Inga uppgifter i år" : "Inga uppgifter det läsåret";
    ctx.sub(!items.length ? none : [nDue && `${nDue} att göra`, nOver && `${nOver} ${nOver === 1 ? "försenad" : "försenade"}`, nDone && `${nDone} klara`].filter(Boolean).join(" · ") || plural(items.length, "uppgift", "uppgifter"));
    if (!items.length) {
      box.replaceChildren(empty(none, "Läxor och prov från kalendern finns under Läxor och prov.",
        { icon: "tasks", action: h("a", { class: "btn small", href: "#/laxor" }, "Visa läxor och prov") }));
      return;
    }
    const row = (t, late) => h("li", { class: `link ${t.read === false ? "unread" : ""} ${groups.done.includes(t) ? "done" : ""}`, onclick: () => taskDialog(t.id, () => load()) },
      h("div", { class: "main" }, h("div", { class: "title" }, t.title),
        h("div", { class: "meta upp-meta" }, t.subject ? subjectLabel(t.subject) : null, t.milestoneCount ? h("span", {}, `${t.milestonesComplete}/${t.milestoneCount} delmål`) : null)),
      h("div", { class: "aside" }, late ? status("amber", "Försenad") : null, t.dueDate ? h("span", {}, relDay(parseDate(t.dueDate))) : ""));
    const ul = (arr, late) => h("ul", { class: `list ${arr.some((t) => t.read === false) ? "has-unread" : ""}` }, arr.map((t) => row(t, late)));
    box.replaceChildren(...[
      groups.overdue.length ? section({ title: "Försenade", meta: String(groups.overdue.length) }, ul(groups.overdue, true)) : null,
      section({ title: "Att göra", meta: groups.due.length ? String(groups.due.length) : null }, groups.due.length ? ul(groups.due) : h("p", { class: "muted small" }, "Inget kvar att göra.")),
      groups.done.length ? section({ title: "Klara", meta: String(groups.done.length) }, ul(groups.done)) : null,
    ].filter(Boolean));
  };
  await load();
  if (ctx.params[0]) taskDialog(ctx.params[0], () => load());
}

async function taskDialog(id, onChange) {
  let t;
  try { t = await getTask(id); } catch (e) { toast(e.message, "err"); return; }
  const done = String(t.status || "").toLowerCase() === "done" || t.isDone;
  const body = h("div", {},
    h("p", { class: "muted" }, [t.subject, t.dueDate && `Senast ${fmt.date.format(parseDate(t.dueDate))}`, t.setBy && `Av ${person(t.setBy)}`].filter(Boolean).join(" · ")),
    t.description ? h("div", { class: "prose", style: "margin-top:10px", html: sanitize(t.description) }) : null,
    (t.files || []).length ? h("div", { class: "files" }, t.files.map((f) => h("a", { href: fileUrl(f.url), target: "_blank", rel: "noopener" }, icon("paperclip", 15), f.name || f.title))) : null,
    (t.links || []).length ? h("div", { class: "files" }, t.links.map((l) => h("a", { href: safeUrl(l.url), target: "_blank", rel: "noopener noreferrer" }, icon("external", 15), l.title || l.url))) : null);
  const action = await modal(t.title || "Uppgift", body, [
    { label: "Stäng", value: null },
    { label: done ? "Markera som ej klar" : "Markera som klar", value: done ? "due" : "done", primary: !done },
  ]);
  if (!action) return;
  try { await hub("/Task/Action/SetStatus", { id: t.id || Number(id), status: action }); } catch (e) { toast(e.message, "err"); return; }
  invalidate(); toast(action === "done" ? "Markerad som klar" : "Markerad som ej klar"); onChange();
}

// ---------- planeringar ----------

// Period ur planeringens översikt (Startdatum/Slutdatum), annars ur titeln ("v43-v49").
function uolPeriod(u, detail) {
  const ov = (detail?.sections || []).flatMap((s) => s.overview || []);
  const find = (re) => validDate(parseDate(String(ov.find((o) => re.test(o.label || ""))?.value || "").trim()));
  const start = find(/^start/i), end = find(/^slut/i);
  if (start || end) return { start, end, label: start && end ? `v. ${weekNo(start)}–${weekNo(end)}` : `v. ${weekNo(start || end)}` };
  const m = /\bv\.?\s?(\d{1,2})\s*[-–]\s*v?\.?\s?(\d{1,2})\b/i.exec(u.title || "");
  return m ? { start: null, end: null, label: `v. ${+m[1]}–${+m[2]}` } : { start: null, end: null, label: "" };
}

function weeksLeft(end) {
  if (!end) return null;
  const now = new Date();
  if (end < startOfDay(now)) return h("span", { class: "muted" }, "Avslutad");
  const w = Math.round((monday(end) - monday(now)) / (7 * DAY));
  if (w <= 0) return h("span", { class: "pl-soon" }, "slutar denna vecka");
  return plural(w, "vecka", "veckor");
}

export async function renderPlaneringar(ctx) {
  ctx.root.append(loading(6));
  const app = await getUolApp();
  if (!ctx.alive()) return;
  const subjects = Object.fromEntries((app.subjects || []).map((s) => [s.id, s.name]));
  const uols = app.uols || [];
  // Detaljer behövs för perioden; hämtas en gång och återanvänds när en planering öppnas.
  const details = new Map();
  const detail = (id) => { if (!details.has(id)) details.set(id, getUol(id).catch((e) => { details.delete(id); throw e; })); return details.get(id); };
  // Perioden ur titeln direkt; datumen fylls i när detaljerna kommit.
  const period = new Map(uols.map((u) => [u.id, uolPeriod(u, null)]));
  const count = (k) => k === "all" ? uols.length : uols.filter((u) => u.state === k).length;

  let state = "active";
  let selected = ctx.params[0] ? Number(ctx.params[0]) : null;
  const split = h("div", { class: `split ${selected ? "has-detail" : ""}` });
  const reader = h("article", { class: "reader", "aria-live": "polite" });
  const list = h("ul", { class: "list pl-list" });
  const subjOf = (u) => subjects[u.subjects?.[0]];
  const back = () => closeDetail(split, "Alla planeringar", "#/planeringar", () => {
    const id = selected; selected = null; drawList(); overview();
    list.querySelector(`[data-id="${id}"]`)?.focus();
  });

  const filter = seg({
    label: "Visa", value: state,
    items: [["active", "Pågående"], ["notstarted", "Kommande"], ["finished", "Avslutade"], ["all", "Alla"]].map(([k, l]) => ({ value: k, label: l, count: count(k), disabled: k === "notstarted" && !count(k) })),
    onChange: (v) => { state = v; drawList(); },
  });

  const drawList = () => {
    const shown = uols.filter((u) => state === "all" || u.state === state)
      .sort((a, b) => (subjOf(a) || "").localeCompare(subjOf(b) || "", "sv") || a.title.localeCompare(b.title, "sv"));
    list.replaceChildren(...(shown.length ? shown.map((u) => h("li", { class: `link ${u.id === selected ? "active" : ""}`, "data-id": u.id, "aria-current": u.id === selected ? "true" : null, onclick: () => pick(u.id) },
      h("div", { class: "main" }, h("div", { class: "title" }, u.title.trim()),
        h("div", { class: "meta pl-meta" }, subjOf(u) ? subjectLabel(subjOf(u)) : null, period.get(u.id)?.label ? h("span", {}, period.get(u.id).label) : null))))
      : [h("li", { class: "muted" }, "Inga planeringar.")]));
  };

  const pick = (id) => {
    history.replaceState(null, "", `#/planeringar/${id}`);
    open(id, true);
  };

  // Skrivbord utan vald planering: pågående just nu.
  const overview = () => {
    const act = uols.filter((u) => u.state === "active")
      .sort((a, b) => (period.get(a.id)?.end || Infinity) - (period.get(b.id)?.end || Infinity));
    reader.replaceChildren(h("h2", {}, "Pågående just nu"), h("div", { class: "meta" }, plural(act.length, "planering", "planeringar")),
      act.length ? h("div", { class: "table-wrap" }, h("table", { class: "table pl-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "Ämne"), h("th", {}, "Planering"), h("th", {}, "Period"), h("th", {}, "Kvar"))),
        h("tbody", {}, act.map((u) => h("tr", { class: "link", onclick: () => pick(u.id) },
          h("td", {}, subjOf(u) ? subjectLabel(subjOf(u)) : ""),
          h("td", {}, u.title.trim()),
          h("td", { class: "nowrap" }, period.get(u.id)?.label || "–"),
          h("td", { class: "nowrap" }, weeksLeft(period.get(u.id)?.end) || "–"))))))
        : empty("Inga pågående planeringar", "Välj Avslutade för att se tidigare arbetsområden.", { icon: "planning" }));
  };

  const open = async (id, user = false) => {
    selected = id; markActive(list, id);
    split.classList.add("has-detail");
    reader.replaceChildren(back(), loading("reader", 4));
    let u;
    try { u = await detail(id); }
    catch (e) { if (ctx.alive() && selected === id) reader.replaceChildren(back(), errorBox(e, () => open(id))); return; }
    if (!ctx.alive() || selected !== id) return;
    const base = uols.find((x) => x.id === id);
    const p = period.get(id) || uolPeriod(base || u, u);
    const title = h("h2", { class: "pl-title", tabindex: "-1" }, u.title);
    reader.replaceChildren(back(), title, h("div", { class: "meta" },
      (u.subjects || []).map((s) => subjectChip(subjects[s] || String(s))).filter(Boolean),
      p.label ? h("span", {}, [p.start && p.end ? `${smartDate(p.start)} – ${smartDate(p.end)}` : null, p.label].filter(Boolean).join(" · ")) : null));
    for (const s of u.sections || []) {
      reader.append(h("h3", { class: "pl-h3" }, s.title, s.hasNew ? newMark() : null));
      if (s.overview) {
        reader.append(h("dl", { class: "kv pl-kv" },
          s.overview.flatMap((o) => [h("dt", {}, o.label), h("dd", { class: "prose", html: sanitize(String(o.value ?? "")) })])));
      }
      if (s.resources) {
        reader.append(h("div", { class: "files" }, s.resources.map((r) => h("a", { href: r.type === "Link" ? safeUrl(r.url) : fileUrl(r.url), target: "_blank", rel: "noopener noreferrer" },
          icon(r.type === "Link" ? "external" : "file", 15), r.title, r.fileType ? h("span", { class: "muted small" }, r.fileType) : null))));
      }
      // Kunskapskrav: matrixTypes[].matrices[].statements[].text
      if (s.type === "statement") {
        for (const mt of s.matrixTypes || []) for (const m of mt.matrices || []) {
          const title = [mt.title, m.title].filter(Boolean).join(" › ");
          if (title) reader.append(h("h4", { class: "pl-h4" }, title));
          if ((m.statements || []).length) reader.append(h("ul", { class: "list" }, m.statements.map((x) => h("li", {}, h("div", { class: "main prose", html: sanitize(x.text || "") })))));
        }
      }
      // Kursplan: sections[].fields[{label, value}]
      if (s.type === "syllabus") {
        for (const sec of s.sections || []) {
          if (sec.title) reader.append(h("h4", { class: "pl-h4" }, sec.title));
          if ((sec.fields || []).length) reader.append(h("dl", { class: "kv pl-kv" },
            sec.fields.flatMap((f) => [h("dt", {}, f.label), h("dd", { class: "prose", html: sanitize(String(f.value ?? "")) })])));
        }
      }
      for (const k of ["objectives", "tasks", "items", "entries"]) {
        if (Array.isArray(s[k]) && s[k].length) {
          reader.append(h("ul", { class: "list" }, s[k].map((x) => h("li", {}, h("div", { class: "main prose", html: sanitize(x.text || x.title || x.description || "") })))));
        }
      }
    }
    if (u.hasAssessments) reader.append(h("p", { style: "margin-top:16px" }, h("a", { href: `#/bedomningar/uol/${u.id}` }, "Visa bedömning för planeringen")));
    if (user) title.focus({ preventScroll: !matchMedia("(max-width: 900px)").matches });
    if (matchMedia("(max-width: 900px)").matches) window.scrollTo(0, 0);
  };

  const nAct = count("active"), nNot = count("notstarted"), nFin = count("finished");
  ctx.sub([nAct && `${nAct} pågående`, nNot && `${nNot} kommande`, nFin && `${nFin} avslutade`].filter(Boolean).join(" · ") || "Inga planeringar");
  drawList();
  split.append(h("div", { class: "pane-list" }, h("div", { class: "pl-filter" }, filter), list), reader);
  ctx.root.replaceChildren(split);
  if (selected) open(selected); else overview();
  const loaded = await Promise.allSettled(uols.map((u) => detail(u.id)));
  if (!ctx.alive()) return;
  uols.forEach((u, i) => { if (loaded[i].value) period.set(u.id, uolPeriod(u, loaded[i].value)); });
  keepFocus(list, drawList);
  if (!selected) overview();
}

// ---------- bedömningar ----------

export async function renderBedomningar(ctx) {
  // Skelett i samma split-layout som vyn, så inget hoppar när listan kommer.
  ctx.root.append(h("div", { class: "split" },
    h("div", { class: "pane-list" }, loading("list", 8)),
    h("div", { class: "reader" }, h("p", { class: "muted small bed-wait" }, "Hämtar bedömningar…"), loading("table", 6))));
  const app = await getAssessmentApp();
  if (!ctx.alive()) return;
  const nav = app.navigationModel || {};
  const year = (app.academicYearItems || []).find((y) => y.selected)?.key || app.academicYearItems?.[0]?.key;
  const subjectsList = (nav.navigationItemsList || []).filter((s) => s.hasGrids || s.hasUols || s.hasTasks);

  // Lätta data först: ämnesomdömena för vald termin begärs före matriserna (hubben svarar i tur och ordning).
  const terms = app.summaryAssessmentTermsLgr22 || [];
  const hasSummary = !!(app.enableSummaryAssessmentLgr22 && terms.length);
  const summaries = new Map();
  const getSummary = (t) => {
    if (!summaries.has(t)) summaries.set(t, getSummaryLgr22(t).catch((e) => { summaries.delete(t); throw e; }));
    return summaries.get(t);
  };
  if (hasSummary) getSummary((terms.find((t) => t.selected) || terms.at(-1)).key).catch(() => null);

  // Alla matriser hämtas direkt: de ger "senast bedömd" till listan och översikten.
  const gridIds = [...new Set(subjectsList.flatMap((s) => s.linkedGrids || []))];
  const grids = new Map();
  let gridsDone = !gridIds.length;
  const gridsReady = Promise.all(gridIds.map((g) => getGrid(g, year).then((r) => grids.set(g, r)).catch(() => null)))
    .then(() => { gridsDone = true; });
  const lastMarked = (g) => (g?.statementItemsList || []).filter((c) => c.hasValue && !c.isBlankMark)
    .map((c) => validDate(parseDate(c.markLastUpdated || c.dateStamp))).filter(Boolean).sort((a, b) => b - a)[0] || null;
  let info, anyDates;
  const computeInfo = () => {
    info = new Map(subjectsList.map((s) => {
      const dates = s.linkedGrids.map((g) => lastMarked(grids.get(g))).filter(Boolean).sort((a, b) => b - a);
      const isNew = s.linkedGrids.some((g) => (nav.gridItemsList || []).find((x) => x.id === g)?.hasNew || grids.get(g)?.hasNew)
        || s.hasNewTask || s.hasNewLearningStep || s.hasNewSelfAssessment;
      return [s.id, { last: dates[0] || null, isNew: !!isNew }];
    }));
    anyDates = [...info.values()].some((x) => x.last);
  };
  computeInfo();

  const split = h("div", { class: "split" });
  const reader = h("div", { class: "reader", "aria-live": "polite" });
  const list = h("ul", { class: "list bed-list" });
  let selected = null;
  // Platshållare för "uppdaterad …"/"senast bedömd" medan matriserna hämtas.
  const dateSkel = () => h("span", { class: "skel bed-skel", "aria-hidden": "true" });
  const back = () => closeDetail(split, "Alla ämnen", "#/bedomningar", () => list.querySelector(".active")?.focus());
  const showDetail = (user) => { if (user) split.classList.add("has-detail"); };
  const focusTitle = (user) => {
    if (!user) return;
    const t = reader.querySelector("h2"); t.tabIndex = -1; t.classList.add("bed-title");
    t.focus({ preventScroll: !matchMedia("(max-width: 900px)").matches });
    if (matchMedia("(max-width: 900px)").matches) window.scrollTo(0, 0);
  };

  const drawList = () => {
    const items = [];
    if (hasSummary) {
      items.push(h("li", { class: `link ${selected === "summary" ? "active" : ""}`, "data-id": "summary", "aria-current": selected === "summary" ? "true" : null, onclick: () => openSummary(true) },
        h("div", { class: "main" }, h("div", { class: "title" }, "Ämnesomdömen"), h("div", { class: "meta" }, "Översikt per termin"))));
    }
    for (const s of subjectsList) {
      const inf = info.get(s.id);
      items.push(h("li", { class: `link ${selected === s.id ? "active" : ""} ${inf.isNew ? "unread" : ""}`, "data-id": s.id, "aria-current": selected === s.id ? "true" : null, onclick: () => openSubject(s, true) },
        h("div", { class: "main" }, h("div", { class: "title" }, subjectLabel(s.title)),
          inf.last ? h("div", { class: "meta bed-meta" }, `uppdaterad ${smartDate(inf.last)}`)
            : !gridsDone && s.linkedGrids?.length ? h("div", { class: "meta bed-meta" }, sr("Hämtar datum"), dateSkel()) : null),
        inf.isNew ? h("div", { class: "aside" }, newMark()) : null));
    }
    list.classList.toggle("has-unread", [...info.values()].some((x) => x.isNew));
    list.replaceChildren(...items);
  };

  const openSummary = async (user = false) => {
    selected = "summary"; markActive(list, "summary"); showDetail(user);
    let term = (terms.find((t) => t.selected) || terms.at(-1))?.key;
    const sel = h("select", { "aria-label": "Årskurser", onchange: () => { term = sel.value; draw(); } }, terms.map((t) => h("option", { value: t.key, selected: t.key === term }, `Åk ${t.value}`)));
    const out = h("div");
    let seq = 0;
    const draw = async () => {
      const my = ++seq;
      out.replaceChildren(h("p", { class: "muted small bed-wait" }, "Hämtar ämnesomdömen…"), loading("table", 6));
      let r;
      // Tabellen visas så fort omdömena finns; datumen fylls i när matriserna är hämtade.
      try { r = await getSummary(term); }
      catch (e) { if (my === seq) out.replaceChildren(errorBox(e, () => draw())); return; }
      if (my !== seq || selected !== "summary") return;
      const rows = r?.summaryAssessmentMarks || [];
      const match = (m) => subjectsList.find((x) => normSubject(x.title) === normSubject(m.subject));
      const nMarked = rows.filter((m) => m.hasMarks).length;
      const nNoGrid = rows.filter((m) => !match(m)).length;
      const termLabel = terms.find((t) => t.key === term)?.value;
      const pending = !gridsDone;
      out.replaceChildren(rows.length ? h("div", {},
        h("p", { class: "small muted bed-count" }, plural(rows.length, "ämne", "ämnen"), termLabel ? ` i åk ${termLabel}` : "", ` · ${nMarked} bedömda`,
          rows.length - nMarked ? ` · ${rows.length - nMarked} utan bedömning` : "", nNoGrid ? ` · ${nNoGrid} utan matris` : ""),
        h("div", { class: "table-wrap" }, h("table", { class: "table bed-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "Ämne"), anyDates || pending ? h("th", {}, "Senast bedömd") : h("th", {}, "Status"), h("th", {}, h("span", { class: "sr" }, "Nytt")))),
        h("tbody", {}, rows.map((m) => {
          const s = match(m);
          const inf = s ? info.get(s.id) : null;
          const second = !m.hasMarks ? status("neutral", "Ingen bedömning än")
            : !s ? h("span", {}, status("green", "Bedömd"), h("span", { class: "muted" }, " · matris visas inte"))
            : pending && s.linkedGrids?.length ? dateSkel()
            : inf?.last ? smartDate(inf.last) : (anyDates ? h("span", { class: "muted" }, "–") : status("green", "Bedömd"));
          return h("tr", { class: s ? "link" : "", onclick: s ? () => openSubject(s, true) : null },
            h("td", {}, subjectLabel(m.subject)),
            h("td", { class: "nowrap" }, second),
            h("td", { class: "r" }, (m.hasNew || inf?.isNew) ? newMark() : null));
        }))))) : empty("Inga ämnesomdömen för terminen", "Välj andra årskurser i listan ovan.", { icon: "assessment" }));
      if (pending) gridsReady.then(() => { if (ctx.alive() && my === seq && selected === "summary") draw(); });
    };
    reader.replaceChildren(back(), h("h2", {}, "Ämnesomdömen"), h("div", { class: "meta" }, h("label", { class: "bed-term" }, "Visa", sel)), out);
    focusTitle(user);
    draw();
  };

  const openSubject = async (s, user = false) => {
    selected = s.id; markActive(list, s.id); showDetail(user);
    reader.replaceChildren(back(), h("h2", {}, s.title), loading("reader", 4));
    const [uolA] = await Promise.all([Promise.all((s.linkedUols || []).map((u) => getUolAssessment(u, year).catch(() => null))), gridsReady]);
    const gs = s.linkedGrids.map((g) => grids.get(g));
    if (!ctx.alive() || selected !== s.id) return;
    const inf = info.get(s.id);
    reader.replaceChildren(back(), h("h2", {}, s.title),
      h("div", { class: "meta" }, subjectChip(s.title), inf?.last ? h("span", {}, `Senast bedömd ${smartDate(inf.last)}`) : null, inf?.isNew ? newMark() : null));
    for (const g of gs.filter(Boolean)) reader.append(gridView(g));
    for (const [i, u] of uolA.entries()) if (u) reader.append(h("h3", { class: "bed-h3" }, (nav.uolItemsList || []).find((x) => x.id === s.linkedUols[i])?.title || u.title || "Planering"), gridView(u));
    if (!gs.some(Boolean) && !uolA.some(Boolean)) reader.append(empty("Inga bedömningar publicerade", "Läraren har inte delat någon bedömning i ämnet än.", { icon: "assessment" }));
    focusTitle(user);
  };

  // Underrubriken räknar ämnena i listan (de med matris/planering). Ämnesomdömena anger sitt eget
  // antal per årskurs, inklusive ämnen utan matris, så siffrorna aldrig säger emot varandra.
  const setSub = () => {
    const nNew = [...info.values()].filter((x) => x.isNew).length;
    ctx.sub([`${plural(subjectsList.length, "ämne", "ämnen")} med matris`, nNew && `${nNew} med nya bedömningar`].filter(Boolean).join(" · "));
  };
  setSub();
  drawList();
  gridsReady.then(() => { if (!ctx.alive()) return; computeInfo(); setSub(); keepFocus(list, drawList); });
  split.append(h("div", { class: "pane-list" }, list), reader);
  ctx.root.replaceChildren(split);
  if (ctx.params[0] === "uol" && ctx.params[1]) {
    const s = subjectsList.find((x) => x.linkedUols.includes(Number(ctx.params[1])));
    if (s) return openSubject(s, true);
  }
  if (hasSummary) openSummary(); else if (subjectsList[0]) openSubject(subjectsList[0]);
}

// Matris: rubriker (parentItemsList) med celler per rad (statementItemsList).
function gridView(g) {
  const parents = g.parentItemsList || [];
  const cells = g.statementItemsList || [];
  const byParent = new Map();
  for (const c of cells) { if (!byParent.has(c.parentId)) byParent.set(c.parentId, []); byParent.get(c.parentId).push(c); }
  const out = h("div", { class: "bed-grid" }, h("div", { class: "bed-grid-title" }, g.title));
  const marked = cells.filter((c) => c.hasValue && !c.isBlankMark);
  if (marked.length) {
    const latest = marked.map((c) => validDate(parseDate(c.markLastUpdated))).filter(Boolean).sort((a, b) => b - a)[0];
    out.append(h("p", { class: "small muted bed-grid-sum" }, plural(marked.length, "markering", "markeringar"), latest ? ` · senast ${smartDate(latest)}` : ""));
  }
  const title = (id) => parents.find((p) => p.id === id)?.title;
  for (const [pid, list] of byParent) {
    const rows = new Map();
    for (const c of list) { if (!rows.has(c.row)) rows.set(c.row, []); rows.get(c.row).push(c); }
    const parent = parents.find((p) => p.id === pid);
    const heading = [title(parent?.parentId), parent?.title].filter(Boolean).join(" › ");
    if (heading) out.append(h("h4", { class: "bed-h4" }, heading));
    for (const [, r] of rows) {
      r.sort((a, b) => a.order - b.order);
      out.append(h("div", { class: "matrix", style: `grid-template-columns:repeat(${r.length},minmax(0,1fr));margin-bottom:6px` },
        r.map((c) => {
          const on = c.hasValue && !c.isBlankMark;
          const mh = c.markOptionColour ? hexHue(c.markOptionColour) : 245;
          const d = validDate(parseDate(c.markLastUpdated));
          return h("div", { class: `cell ${on ? "marked" : ""}`, style: `--mh:${mh}` },
            c.headerLabel ? h("b", { style: "display:block;margin-bottom:2px" }, c.headerLabel) : null,
            h("span", { html: sanitize(c.text) }),
            on ? h("span", { class: "stamp" }, icon("check", 12), " ", c.markTextValue && c.markTextValue !== "Markera" ? c.markTextValue : "Markerad", d ? ` · ${smartDate(d)}` : "") : null,
            c.latestGeneralComment ? h("span", { class: "stamp" }, `"${clip(text(c.latestGeneralComment), 120)}"`) : null);
        })));
    }
  }
  return out;
}

function genericAssessment(u) {
  const items = u?.statementItemsList || u?.items || [];
  if (!items.length) return h("pre", { class: "json" }, JSON.stringify(u, null, 2).slice(0, 4000));
  return h("ul", { class: "list" }, items.map((c) => h("li", {},
    h("div", { class: "main" }, h("div", { html: sanitize(c.text || c.title || "") }),
      c.hasValue && !c.isBlankMark ? h("span", { class: "tag" }, c.markTextValue || "Markerad") : null))));
}

function hexHue(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 245;
  let hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round(((hh * 60) + 360 + 20) % 360); // ungefärlig HSL->OKLCH-förskjutning
}

// ---------- dokumentation (utvecklingssamtal) ----------

// "Slutfördes Tisdag 18 feb 2025 klockan 13:01 av Efternamn, Förnamn" -> datum + person.
function parseChange(s) {
  const m = /(\d{1,2}\s+[a-zåäö]{3,}\.?\s+\d{4})(?:.*?)\bav\s+(.+?)\s*$/i.exec(String(s || ""));
  if (!m) return null;
  const d = parseSv(m[1]);
  return d ? { date: d, who: person(m[2]) } : null;
}

export async function renderDokumentation(ctx) {
  ctx.root.append(loading(4));
  const [conf, hist, extra] = await Promise.all([
    getConference().catch(() => null), getConferenceHistory().catch(() => []), getExtraAdaptations().catch(() => []),
  ]);
  if (!ctx.alive()) return;
  const statusLabel = { Completed: ["Slutfört", "green"], InProgress: ["Pågår", "amber"], NotStarted: ["Ej påbörjat", "neutral"], HomeReady: ["Hemmet klart", "neutral"] };
  const histRows = (hist || []).map((x) => ({ ...x, d: parseSv(x.changeStatusDate) }));
  const change = parseChange(conf?.lastChangesInfo);
  const latest = [change?.date, ...histRows.map((x) => x.d)].filter(Boolean).sort((a, b) => b - a)[0];
  ctx.sub(latest ? `Senaste utvecklingssamtal ${smartDate(latest)}` : conf?.id || histRows.length ? "Utvecklingssamtal" : "Inga utvecklingssamtal");

  const parts = [];
  if (conf?.id) {
    const [lbl, col] = statusLabel[conf.status] || [conf.status, "neutral"];
    const secs = (conf.templateSections || []).slice().sort((a, b) => (a.ordering ?? 0) - (b.ordering ?? 0));
    parts.push(section("Utvecklingssamtal", h("div", { class: "panel panel-pad dok-panel" },
      h("p", { class: "dok-status" }, status(col, lbl),
        change ? h("span", {}, ` ${smartDate(change.date)} · ${change.who}`) : conf.lastChangesInfo ? h("span", { class: "muted small" }, ` ${conf.lastChangesInfo}`) : null),
      conf.bannerText ? h("p", { class: "small" }, conf.bannerText) : null,
      conf.templateAgenda ? h("div", { class: "prose", html: sanitize(conf.templateAgenda) }) : null,
      secs.length ? h("div", { class: "dok-agenda" }, h("p", { class: "dok-lbl" }, "Samtalets rubriker"),
        h("ol", {}, secs.map((s) => h("li", {}, s.title)))) : null,
      h("p", { class: "muted small dok-note" }, "Innehållet i samtalsdokumentationen öppnas i originalhubben."))));
  } else parts.push(section("Utvecklingssamtal", h("p", { class: "muted small" }, "Inget pågående utvecklingssamtal.")));
  if (histRows.length) {
    parts.push(section({ title: "Tidigare samtal", meta: String(histRows.length) }, h("ul", { class: "list" }, histRows.map((x) => h("li", {},
      h("div", { class: "main" }, h("div", { class: "title" }, "Utvecklingssamtal"),
        h("div", { class: "meta" }, x.d ? smartDate(x.d) : h("span", { class: "muted" }, "Datum saknas"))))))));
  }
  parts.push(section({ title: "Extra anpassningar", meta: extra.length ? String(extra.length) : null }, extra.length ? h("ul", { class: "list" }, extra.map((x) => h("li", {}, h("div", { class: "main" }, h("div", { class: "title" }, x.title || x.name || "Anpassning"), x.description ? h("div", { class: "meta prose", html: sanitize(x.description) }) : null))))
    : h("p", { class: "muted small" }, "Inga extra anpassningar registrerade.")));
  ctx.root.replaceChildren(h("div", { class: "dok-wrap" }, parts));
}

// ---------- eTest ----------

export async function renderEtest(ctx) {
  ctx.root.append(loading(3));
  const t = await getOnlineTests();
  if (!ctx.alive()) return;
  const row = (x, late) => h("li", {}, h("div", { class: "main" }, h("div", { class: "title" }, x.title || x.name || "Test"),
    h("div", { class: "meta upp-meta" }, x.subject ? subjectLabel(x.subject) : null, x.dueDate ? h("span", {}, `Senast ${x.dueDate}`) : null)),
    late ? h("div", { class: "aside" }, status("amber", "Försenad")) : null);
  const total = t.due.length + t.overdue.length + t.done.length;
  ctx.sub(!t.due.length && !t.overdue.length ? (t.done.length ? `Inga test att göra · ${t.done.length} gjorda` : "Inga test att göra")
    : [t.due.length && `${t.due.length} att göra`, t.overdue.length && `${t.overdue.length} ${t.overdue.length === 1 ? "försenat" : "försenade"}`].filter(Boolean).join(" · "));
  if (!total) {
    ctx.root.replaceChildren(empty("Inga test att göra", "Digitala prov som skolan delar ut visas här.", { icon: "test" }));
    return;
  }
  ctx.root.replaceChildren(...[
    t.overdue.length ? section({ title: "Försenade", meta: String(t.overdue.length) }, h("ul", { class: "list" }, t.overdue.map((x) => row(x, true)))) : null,
    section({ title: "Att göra", meta: t.due.length ? String(t.due.length) : null }, t.due.length ? h("ul", { class: "list" }, t.due.map((x) => row(x))) : h("p", { class: "muted small" }, "Inga test att göra.")),
    t.done.length ? section({ title: "Gjorda", meta: String(t.done.length) }, h("ul", { class: "list" }, t.done.map((x) => row(x)))) : null,
    h("p", { class: "muted small" }, "Test genomförs i originalhubben (Inställningar → Öppna InfoMentor)."),
  ].filter(Boolean));
}

// ---------- mötesbokning ----------

export async function renderMotesbokning(ctx) {
  ctx.root.append(loading(3));
  const r = await getMeetings();
  if (!ctx.alive()) return;
  const all = r?.availabilities || [];
  const booked = all.filter((m) => m.meetingId != null);
  const free = all.filter((m) => m.meetingId == null);
  ctx.toolbar(refreshBtn(() => ctx.rerender()));
  ctx.sub(!all.length ? "Inga möten att boka" : [booked.length && `${booked.length} bokat`, free.length && plural(free.length, "ledig tid", "lediga tider")].filter(Boolean).join(" · "));
  const closed = (m) => {
    if (!m.bookingsCloseBefore || !m.date || !m.timeFrom) return false;
    const d = new Date(m.date); const [hh, mm] = m.timeFrom.split(":"); d.setHours(hh, mm);
    return Date.now() > d - m.bookingsCloseBefore * 864e5;
  };
  const row = (m, isBooked) => h("li", {},
    h("div", { class: "main" }, h("div", { class: "title" }, `${m.stringDate || m.date} · ${m.timeRange || ""}`),
      h("div", { class: "meta" }, [m.meetingType, m.registeredBy && person(m.registeredBy), m.location].filter(Boolean).join(" · ")),
      isBooked && m.meetingLink ? h("a", { href: safeUrl(m.meetingLink), target: "_blank", rel: "noopener noreferrer", class: "small" }, "Möteslänk") : null),
    h("div", { class: "aside" }, closed(m) ? h("span", { class: "muted small" }, "Stängd för ändring") :
      h("button", { class: isBooked ? "btn small danger" : "btn small primary", onclick: async () => {
        const ok = await confirmAction(isBooked ? "Avboka tiden?" : "Boka tiden?", `${m.stringDate || m.date} ${m.timeRange || ""}`, isBooked ? "Avboka" : "Boka", isBooked);
        if (!ok) return;
        let res;
        try { res = await hub(isBooked ? "/Home/meeting/CancelMeeting" : "/Home/meeting/BookMeeting", { availabilityId: m.availabilityId }); }
        catch (e) { toast(e.message, "err"); return; }
        if (res && res.isValid === false) { toast("Det gick inte. Tiden kan vara tagen.", "err"); return; }
        invalidate(); toast(isBooked ? "Avbokad" : "Bokad"); ctx.rerender();
      } }, isBooked ? "Avboka" : "Boka")));
  if (!all.length) {
    ctx.root.replaceChildren(empty("Inga möten att boka just nu", "Skolan lägger ut tider inför utvecklingssamtal.",
      { icon: "meeting", action: h("a", { class: "btn small", href: "#/dokumentation" }, "Senaste utvecklingssamtal") }));
    return;
  }
  ctx.root.replaceChildren(
    section({ title: "Bokade möten", meta: booked.length ? String(booked.length) : null }, booked.length ? h("ul", { class: "list" }, booked.map((m) => row(m, true))) : h("p", { class: "muted small" }, "Inga bokade möten.")),
    section({ title: "Lediga tider", meta: free.length ? String(free.length) : null }, free.length ? h("ul", { class: "list" }, free.map((m) => row(m, false))) : h("p", { class: "muted small" }, "Inga lediga tider just nu. Skolan lägger ut tider inför utvecklingssamtal.")));
}
