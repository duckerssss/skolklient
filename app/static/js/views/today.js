// Idag: det viktigaste först. Pågående/nästa lektion, dagens schema, att göra, notiser, nyheter.

import {
  h, icon, fmt, cap, relDay, sameDay, startOfDay, addDays, monday, weekNo, normSubject, isNeutral,
  swatch, empty, loading, errorBox, person, section, smartDate, fmtMin, plural, store, setNavCount, sr, DAY,
} from "../core.js";
import { todayBundle, isTodo } from "../data.js";
import { lessonModal, timeRange, eventRow, isTest } from "./schedule.js";
import { newsSeen } from "./info.js";

const LUNCH_RE = /^(lunch|rast|mellanmål|frukost)/i;

export async function renderIdag(ctx) {
  const now = new Date();
  ctx.sub(`${cap(fmt.dayLong.format(now))} · vecka ${weekNo(now)}`);
  ctx.toolbar(h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => ctx.rerender() }, icon("refresh")));
  ctx.root.append(loading(5));

  const [tt1, tt2, cal, news, notifs, msgs] = await todayBundle();
  if (!ctx.alive()) return;
  const lessons = [...(tt1.value || []), ...(tt2.value || [])];
  const today = startOfDay(now);
  const done = new Set(store.get("doneTodos", []));

  // Visa morgondagen (nästa skoldag) när dagens lektioner är slut.
  const todays = lessons.filter((l) => sameDay(l.start, now) && !l.allDay);
  // Senaste sluttid, inte sista startande lektionen (överlappande grupper kan sluta senare).
  const dayDone = !todays.length || Math.max(...todays.map((l) => +l.end)) < now;
  const nextDayLesson = lessons.find((l) => l.start > now && !sameDay(l.start, now));
  const focusDay = dayDone && nextDayLesson ? startOfDay(nextDayLesson.start) : today;
  const dayLessons = mergeSame(lessons.filter((l) => sameDay(l.start, focusDay) && !l.allDay));
  const realLessons = dayLessons.filter((l) => !LUNCH_RE.test(normSubject(l.title)));

  const left = h("div");
  const right = h("div");

  // ----- sammanfattning -----
  const weekday = fmt.dayLong.format(focusDay).split(" ")[0];
  const rel = relDay(focusDay);
  const dayName = rel === "Idag" ? cap(weekday) : rel === "Imorgon" ? `Imorgon ${weekday}` : cap(fmt.dayLong.format(focusDay));
  const focusTests = cal.status === "fulfilled"
    ? cal.value.filter((e) => isTodo(e) && isTest(e) && sameDay(e.start, focusDay)) : [];
  const testSubj = [...new Set(focusTests.map((e) => (e.subjects[0] ? normSubject(e.subjects[0]) : e.title)))];
  const line1 = realLessons.length
    ? `${dayName}: ${plural(realLessons.length, "lektion", "lektioner")} ${fmt.time.format(dayLessons[0].start)}–${fmt.time.format(new Date(Math.max(...dayLessons.map((l) => +l.end))))}`
    : `${dayName}: inga lektioner`;
  const current = dayLessons.find((l) => l.start <= now && now < l.end && !LUNCH_RE.test(normSubject(l.title)));
  const upcoming = dayLessons.find((l) => l.start > now && !LUNCH_RE.test(normSubject(l.title)));
  let line2 = "";
  if (current) line2 = `Just nu ${normSubject(current.title)}${current.room ? ` i ${current.room}` : ""}, slutar ${fmt.time.format(current.end)}.`;
  else if (upcoming) {
    const mins = Math.round((upcoming.start - now) / 60000);
    line2 = `Nästa: ${normSubject(upcoming.title)} ${fmt.time.format(upcoming.start)}${upcoming.room ? ` i ${upcoming.room}` : ""}${mins < 600 ? `, om ${fmtMin(mins)}` : ""}.`;
  }
  left.append(h("div", { class: "idag-sum" },
    h("p", { class: "idag-sum-1" }, line1, testSubj.length ? ` · prov i ${joinSv(testSubj)}` : ""),
    line2 ? h("p", { class: "idag-sum-2" }, line2) : null));

  // ----- dagens schema -----
  const dayTitle = sameDay(focusDay, now) ? "Dagens schema" : `Schema ${rel === "Imorgon" ? "imorgon" : fmt.day.format(focusDay)}`;
  // Fel visas när källan för den visade dagen föll bort, eller när någon föll bort och dagen är tom.
  const focusSrc = focusDay >= addDays(monday(now), 7) ? tt2 : tt1;
  const ttErr = focusSrc.status === "rejected" ? focusSrc.reason
    : !dayLessons.length ? [tt1, tt2].find((r) => r.status === "rejected")?.reason : null;
  const nextUp = !current ? upcoming : null;
  left.append(section({ title: dayTitle, more: ["#/schema", "Veckoschema"] },
    ttErr ? errorBox(ttErr, () => ctx.rerender()) :
    dayLessons.length
      ? h("ul", { class: "list dense idag-lessons" }, dayLessons.map((l) => {
          const lunch = isNeutral(l.title);
          const isNow = l.start <= now && now < l.end;
          const cls = ["link", l.end <= now && "past", isNow && "now", lunch && "idag-lunch"].filter(Boolean).join(" ");
          let aside = null;
          if (isNow && !lunch) aside = [h("span", { class: "idag-state" }, "pågår"), ` · ${fmtMin((l.end - now) / 60000)} kvar`];
          else if (l === nextUp) {
            const mins = Math.round((l.start - now) / 60000);
            aside = [h("span", { class: "idag-state" }, "nästa"), mins < 600 ? ` · om ${fmtMin(mins)}` : ""];
          }
          return h("li", { class: cls, onclick: () => lessonModal(l) },
            h("span", { class: "lead idag-lead" }, timeRange(l.start, l.end)),
            h("div", { class: "main" },
              h("div", { class: "title" }, lunch ? null : swatch(l.title), normSubject(l.title)),
              h("div", { class: "meta" }, [l.room, l.teacher && person(l.teacher)].filter(Boolean).join(" · "))),
            aside ? h("div", { class: "aside" }, h("span", {}, aside)) : null);
        }))
      : empty(`Inga lektioner ${rel === "Idag" ? "idag" : fmt.day.format(focusDay)}`, "Lov, studiedag eller så är schemat inte publicerat än.", { icon: "schedule" })));

  // ----- att göra -----
  let overdueN = 0;
  if (cal.status === "fulfilled") {
    const todosAll = cal.value.filter(isTodo);
    const soon = todosAll.filter((e) => e.start >= today && e.start < addDays(today, 8));
    const allUpcoming = todosAll.filter((e) => e.start >= today && !done.has(e.id)).length;
    overdueN = todosAll.filter((e) => e.start < today && e.start >= addDays(today, -7) && !done.has(e.id)).length;
    const other = cal.value.filter((e) => !isTodo(e) && e.end >= today && e.start < addDays(today, 8));
    const lead = (e) => h("span", { class: "lead idag-lead" }, e.start < today ? "Pågår" : relDay(e.start));
    const row = (e) => { const li = eventRow(e, lead(e)); if (done.has(e.id)) li.classList.add("done"); return li; };
    left.append(section({ title: "Läxor och prov", meta: "7 dagar framåt", more: ["#/laxor", `Visa alla ${allUpcoming}`] },
      soon.length ? h("ul", { class: "list dense" }, soon.map(row))
        : empty("Inget inlagt de kommande 7 dagarna", "Läxor och prov som lärarna lägger in i kalendern hamnar här.", { icon: "checklist" })));
    if (other.length) {
      left.append(section({ title: "Händelser", meta: "7 dagar framåt", more: ["#/kalender", "Kalender"] },
        h("ul", { class: "list dense" }, other.slice(0, 6).map(row))));
    }
  } else {
    left.append(errorBox(cal.reason, () => ctx.rerender()));
  }

  // ----- att hålla koll på -----
  const watch = [];
  if (msgs.status === "fulfilled") {
    const unread = (msgs.value?.items || []).filter((m) => m.isNew).length;
    setNavCount("meddelanden", unread, `${unread} olästa`);
    if (unread) watch.push(["mail", unread === 1 ? "1 oläst meddelande" : `${unread} olästa meddelanden`, "#/meddelanden"]);
  }
  if (overdueN) watch.push(["checklist", overdueN === 1 ? "1 läxa passerad, ej avbockad" : `${overdueN} läxor passerade, ej avbockade`, "#/laxor"]);
  if (notifs.status === "fulfilled") {
    const n = notifs.value.filter((x) => x.unread).length;
    if (n) watch.push(["bell", n === 1 ? "1 ny notis" : `${n} nya notiser`, "#/notiser"]);
  }
  let seen = null;
  if (news.status === "fulfilled") {
    seen = newsSeen(news.value);
    const n = news.value.filter((x) => x.date && now - x.date < 7 * DAY && !seen.has(x.id)).length;
    if (n) watch.push(["news", n === 1 ? "1 ny nyhet" : `${n} nya nyheter`, "#/nyheter"]);
  }
  right.append(section("Att hålla koll på",
    watch.length
      ? h("ul", { class: "list idag-watch" }, watch.map(([ic, label, href]) => h("li", { class: "link", onclick: () => { location.hash = href; } },
          icon(ic, 16), h("div", { class: "main" }, h("div", { class: "title" }, label)), icon("right", 16))))
      : h("p", { class: "muted" }, "Inget nytt sedan i går")));

  // ----- nyheter -----
  if (news.status === "fulfilled") {
    right.append(section({ title: "Nyheter", more: ["#/nyheter", `Visa alla ${news.value.length}`] },
      news.value.length ? h("ul", { class: "list has-unread" }, news.value.slice(0, 4).map((n) => {
        const unread = !seen.has(n.id);
        return h("li", { class: `link${unread ? " unread" : ""}`, onclick: () => { location.hash = `#/nyheter/${n.id}`; } },
          h("div", { class: "main" }, h("div", { class: "title" }, unread ? sr("Oläst: ") : null, n.title)),
          h("div", { class: "aside" }, n.date ? smartDate(n.date) : ""));
      })) : empty("Inga nyheter", "Nyheter från skolan hamnar här.", { icon: "news" })));
  } else {
    right.append(section("Nyheter", errorBox(news.reason, () => ctx.rerender())));
  }

  ctx.root.replaceChildren(h("div", { class: "cols" }, left, right));
}

// Samma ämne och samma tid (två salar) visas som en rad.
function mergeSame(list) {
  const out = [];
  for (const l of list) {
    const hit = out.find((o) => +o.start === +l.start && +o.end === +l.end && normSubject(o.title) === normSubject(l.title));
    if (hit) { if (l.room && !hit.room.split(" / ").includes(l.room)) hit.room = [hit.room, l.room].filter(Boolean).join(" / "); }
    else out.push({ ...l });
  }
  return out;
}

const joinSv = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} och ${a.at(-1)}`);
