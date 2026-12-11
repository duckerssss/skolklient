// Datakällor mot hubben. Normaliserar svaren till enkla objekt.

import { hub, api, bus, parseDate, iso, addDays, monday, startOfDay, text } from "./core.js";

const memo = new Map();
function once(key, fn, ttl = 5 * 60e3) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = fn().catch((e) => { memo.delete(key); throw e; });
  memo.set(key, { at: Date.now(), p });
  return p;
}
export function invalidate(prefix = "") { for (const k of memo.keys()) if (k.startsWith(prefix)) memo.delete(k); }

// ---------- start ----------
export const getHome = () => once("home", async () => (await api("/api/home")).data, 10 * 60e3);

// ---------- schema ----------
export async function getTimetable(weekStart, { fresh = false } = {}) {
  const items = await hub("/timetable/timetable/gettimetablelist",
    { UTCOffset: new Date().getTimezoneOffset(), start: iso(weekStart), end: iso(addDays(weekStart, 6)) },
    { form: true, fresh }) || [];
  return items.map((x) => ({
    title: x.title || "Lektion",
    start: parseDate(x.start),
    end: parseDate(x.end),
    allDay: !!x.allDay,
    room: x.notes?.roomInfo || x.details || "",
    teacher: (x.notes?.tutors || "").trim(),
    note: x.notes?.timetableNotes || "",
  })).filter((x) => x.start).sort((a, b) => a.start - b.start);
}

// ---------- kalender ----------
export const getCalendarApp = () => once("calapp", () => hub("/calendarv2/calendarv2/appData"), 30 * 60e3);

// Ämne ur titeln när hubben inte skickar något (t.ex. "Läxa FRA åk 7").
// Ämneskoder och hela ämnesnamn matchas som egna ord, utan hänsyn till skiftläge.
// Ett namn får sitta ihop med prov/läxa ("Kemiprov", "Matematikläxa").
// Undantag: "GE" (geografi) måste skrivas med versaler, annars träffar verbet "ge".
const SUBJECT_WORDS = [
  ["Svenska som andraspråk", "svenska som andraspråk|sva"],
  ["Svenska", "svenska|sve|sv"],
  ["Matematik", "matematik|mat|ma"],
  ["Engelska", "engelska|eng"],
  ["Franska", "franska|fra"],
  ["Spanska", "spanska|spa"],
  ["Tyska", "tyska|tys"],
  ["Moderna språk", "moderna språk"],
  ["Naturorienterande ämnen", "naturorienterande ämnen|naturorienterande|no"],
  ["Samhällsorienterande ämnen", "samhällsorienterande ämnen|samhällsorienterande|so"],
  ["Biologi", "biologi|bi"],
  ["Kemi", "kemi|ke"],
  ["Fysik", "fysik|fy"],
  ["Historia", "historia|hi"],
  ["Religionskunskap", "religionskunskap|religion|re"],
  ["Samhällskunskap", "samhällskunskap|sh"],
  ["Bild", "bild|bl"],
  ["Slöjd", "slöjd|sl"],
  ["Idrott och hälsa", "idrott och hälsa|idrott|idh"],
  ["Musik", "musik|mu"],
  ["Hem- och konsumentkunskap", "hem- och konsumentkunskap|hemkunskap|hkk"],
  ["Teknik", "teknik|tk"],
].map(([name, alt]) => [name, new RegExp(`(?<![\\p{L}])(?:${alt})(?:prov|läxa|läxor|förhör|test)?(?=[^\\p{L}]|$)`, "iu")]);
SUBJECT_WORDS.push(["Geografi", /(?<![\p{L}])(?:[Gg]eografi(?:prov|läxa|läxor|förhör|test)?|GE)(?=[^\p{L}]|$)/u]);

export function inferSubjects(title) {
  const t = String(title || "");
  const hits = [];
  for (const [name, re] of SUBJECT_WORDS) {
    const m = re.exec(t);
    if (m) hits.push([m.index, name]);
  }
  // "Svenska som andraspråk" ska inte också ge "Svenska".
  const names = hits.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return [...new Set(names)].filter((n, _, all) => !(n === "Svenska" && all.includes("Svenska som andraspråk")));
}

export async function getCalendar(from, to, { fresh = false } = {}) {
  const [app, items] = await Promise.all([
    getCalendarApp().catch(() => null),
    hub("/calendarv2/calendarv2/getentries", {
      startDate: iso(from).replaceAll("-", "/"), endDate: iso(to).replaceAll("-", "/"),
    }, { fresh }),
  ]);
  const types = Object.fromEntries((app?.calendarEntryTypes || []).map((t) => [t.id, t.name]));
  return (items || []).map((x) => {
    const subjects = (x.subjects || []).map((s) => s.title).concat((x.courses || []).map((c) => c.title || c.name)).filter(Boolean);
    return {
    id: x.id,
    title: x.title || "Händelse",
    type: types[x.calendarEntryTypeId] || "",
    typeId: x.calendarEntryTypeId,
    allDay: !!x.isAllDayEvent,
    start: parseDate(x.startDateFull || x.startDate),
    end: parseDate(x.endDateFull || x.endDate),
    startTime: x.startTime, endTime: x.endTime,
    html: x.description || x.text || "",
    subjects: subjects.length ? subjects : inferSubjects(x.title),
    subjectInferred: !subjects.length,
    hasAttachments: !!x.hasAttachments,
    url: x.url,
    };
  }).filter((x) => x.start).sort((a, b) => a.start - b.start);
}

export const getAttachments = (id) => hub("/calendarv2/calendarv2/getattachments", { id: String(id) });

// Läxor, prov och liknande "att göra"-händelser i kalendern.
export const TODO_RE = /läx|prov|test|förhör|inlämn|redovis|deadline|glosor|uppgift|diagnos|quiz/i;
export const isTodo = (e) => TODO_RE.test(e.type) || TODO_RE.test(e.title);

// Antal att göra: läxor och prov som inte är avbockade och som infaller idag
// eller de närmaste 7 dagarna (idag + 7, dvs. t.o.m. samma veckodag nästa vecka).
// Samma definition i menyns siffra och i Läxor-vyns rubrik.
export const TODO_DAYS = 7;
export function todoWindow(now = new Date()) {
  const from = startOfDay(now);
  return { from, to: addDays(from, TODO_DAYS + 1) };
}
export function todoCount(events, doneSet = new Set(), now = new Date()) {
  const { from, to } = todoWindow(now);
  return (events || []).filter((e) => isTodo(e) && !doneSet.has(e.id) && e.start >= from && e.start < to).length;
}

// ---------- information ----------
export async function getNews({ fresh = false } = {}) {
  const r = await hub("/Communication/News/GetNewsList", { pageSize: -1, sortBy: "lastPublishDate___SORT_DESC" }, { fresh });
  return (r?.items || []).map((n) => ({
    id: n.id, title: n.title, html: n.content || "",
    date: parseDate(n.publishedDate), author: n.publishedBy,
    image: n.newsImageUrl, thumb: n.newsThumbnailImageUrl, attachments: n.attachments || [],
  }));
}

export async function getDocuments({ fresh = false } = {}) {
  const r = await hub("/Communication/Documents/GetDocumentsList", { typeIds: "", sortBy: "lastPublishDate___SORT_DESC", page: 1, pageSize: 500 }, { fresh });
  return (r?.items || []).map((d) => ({ ...d, date: parseDate(d.publishedDateString) }));
}

export async function getLinks() {
  const r = await hub("/Communication/Links/GetLinksList", { typeIds: "", sortBy: "lastPublishDate___SORT_DESC", page: 1, pageSize: 200 });
  return r?.items || [];
}

// ---------- notiser ----------
export async function getNotifications({ fresh = false } = {}) {
  const r = await hub("/NotificationApp/NotificationApp/appData", null, { fresh });
  const list = (r?.notifications || []).map((n) => ({ ...n, date: parseDate(n.dateSent), unread: n.state === "New" }));
  // app.js håller olästa-räknaren i menyn uppdaterad via dessa händelser.
  bus.dispatchEvent(new CustomEvent("notifications", { detail: list }));
  return list;
}
export async function markNotifications(ids, state = "Read") {
  const r = await hub("/NotificationApp/NotificationApp/UpdateNotificationState", { ids, state });
  if (state === "Read") bus.dispatchEvent(new CustomEvent("notifications-read", { detail: ids }));
  return r;
}

// ---------- meddelanden ----------
export async function getMessages({ sent = false, q = "", page = 1, fresh = false } = {}) {
  return hub("/Message/message/GetMessages", {
    page, pageSize: 50, messageText: q, inbox: !sent, sentItems: sent, generalMessages: true, taskMessages: true,
  }, { fresh });
}
export const getMessage = (id) => hub("/Message/message/GetMessage", { id }, { fresh: true });
export async function getRecipients() {
  return once("recipients", async () => {
    const all = [];
    for (let page = 1; page <= 15; page++) {
      const r = await hub("/Message/MessageRecipientSelector/GetRecipientsList", { page });
      all.push(...(r?.items || []));
      if (!r?.more) break;
    }
    return all;
  }, 30 * 60e3);
}

// ---------- frånvaro ----------
export const getAttendanceApp = (fresh = false) => hub("/attendance/attendance/appData", null, { fresh });
export async function getAttendanceList() {
  const r = await hub("/Attendance/attendance/GetAttendanceList", { page: 1, pageSize: 500 }, { form: true });
  return (r?.items || []).map((x) => ({ ...x, date: parseDate(x.shortDate) }));
}
export const getLeaveRequests = () => hub("/attendance/attendance/GetLeaveRequestList");

// ---------- planeringar ----------
export const getUolApp = () => hub("/uolv2/uolv2/appData");
export const getUol = (id) => hub("/UolV2/UolV2/GetUol", { id: Number(id) });

// ---------- bedömningar ----------
export const getAssessmentApp = () => hub("/assessmentv2/assessmentv2/appData");
// Hubben kräver läsår i URL:en, annars svarar den 500.
export const getGrid = (id, year) => hub(`/AssessmentV2/AssessmentV2Grid/GetItems/${Number(id)}?academicYearId=${Number(year)}`);
export const getUolAssessment = (id, year) => hub(`/AssessmentV2/AssessmentV2UOL/GetItems/${Number(id)}?academicYearId=${Number(year)}`);
export const getSummaryLgr22 = (termId) => hub("/AssessmentV2/SummaryAssessments/GetSummaryAssessmentsLgr22", { termId });

// ---------- uppgifter ----------
export const getTaskApp = () => hub("/task/task/appData");
export const getTasks = (filter = {}) => hub("/Task/Task/GetTasks", filter);
export const getTask = (id) => hub("/Task/Task/GetTask", { taskId: Number(id) }, { fresh: true });

// ---------- övrigt ----------
export const getMeetings = () => hub("/Home/meeting/GetPupilAvailabilities");
export const getClassApp = () => hub("/classlist/classlist/appData");
export const getStaff = (id, establishmentId) => hub("/ClassList/classlist/GetStaff", { id, establishmentId });
export const getPupil = (id, establishmentId) => hub("/ClassList/classlist/GetPupil", { id, establishmentId });
export const getConference = () => hub("/Documentation/Conference/GetCurrentConference");
export const getConferenceHistory = () => hub("/Documentation/Conference/GetHistoryConferenceList");
export const getExtraAdaptations = () => hub("/Documentation/ExtraAdaptations/GetList");
export const getDocumentationApp = () => hub("/documentation/documentation/appData");
export async function getOnlineTests() {
  const [due, over, done] = await Promise.all([
    hub("/OnlineTest/OnlineTest/GetOnlineTestList"),
    hub("/OnlineTest/OnlineTest/GetOnlineTestListOverDue"),
    hub("/OnlineTest/OnlineTest/GetOnlineTestListDone"),
  ]);
  return { due: due?.items || [], overdue: over?.items || [], done: done?.items || [] };
}

// Hämta veckans/kommande data till översikten.
export async function todayBundle() {
  const now = new Date();
  const wk = monday(now);
  return Promise.allSettled([
    getTimetable(wk),
    getTimetable(addDays(wk, 7)),
    getCalendar(addDays(now, -7), addDays(now, 14)),
    getNews(),
    getNotifications(),
    getMessages(),
  ]);
}

export function plain(html) { return text(html); }
