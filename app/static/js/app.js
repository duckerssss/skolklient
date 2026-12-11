// Router, navigation, session och bakgrundsnotiser.

import { $, h, icon, api, bus, toast, store, ago, person, ApiError, errorBox } from "./core.js";
import { getHome, getNotifications, getMessages, getCalendar, todoCount, todoWindow, TODO_DAYS, invalidate } from "./data.js";
import { VIEWS } from "./views/index.js";

const state = { status: null, home: null, unread: 0, unreadIds: new Set(), offlineAt: null, counts: {} };

// ---------- navigation ----------

// Utforskare ligger inte i menyn, men #/utforskare fungerar fortfarande.
const GROUPS = [
  ["Veckan", ["idag", "schema", "kalender", "laxor"]],
  ["Från skolan", ["nyheter", "meddelanden", "notiser", "dokument"]],
  ["Skolarbete", ["uppgifter", "planeringar", "bedomningar", "etest", "dokumentation"]],
  ["Närvaro och möten", ["franvaro", "motesbokning"]],
  ["Övrigt", ["kontakter", "sok", "installningar"]],
];

function appEnabled(v) {
  if (!v.app || !state.home?.apps) return true;
  return state.home.apps.some((a) => a.codeName === v.app);
}

function navCount(id) {
  if (id === "notiser") return state.unread ? { n: state.unread, label: `${state.unread} olästa` } : null;
  const c = state.counts[id];
  return c && c.n > 0 ? c : null;
}

function renderNav() {
  const cur = currentRoute().name;
  $("#nav").replaceChildren(...GROUPS.map(([label, ids], gi) => {
    const items = ids.map((id) => VIEWS[id]).filter((v) => v && appEnabled(v));
    if (!items.length) return null;
    return h("div", { class: "nav-group", role: "group", "aria-labelledby": `nav-g${gi}` },
      h("h2", { class: "nav-label", id: `nav-g${gi}` }, label),
      items.map((v) => {
        const c = navCount(v.id);
        return h("a", { href: `#/${v.id}`, class: v.id === cur ? "active" : "", "aria-current": v.id === cur ? "page" : null },
          icon(v.icon), v.title,
          c ? h("span", { class: "count", "aria-label": c.label || String(c.n) }, c.n) : null);
      }));
  }));
}

bus.addEventListener("nav-count", (e) => {
  const { id, n, label } = e.detail || {};
  if (!id) return;
  const prev = state.counts[id];
  if (prev && prev.n === n && prev.label === label) return;
  state.counts[id] = { n: n || 0, label };
  renderNav();
});

// Antal i menyn som vyerna annars bara vet om när de visas. Bara läsanrop; fel ignoreras.
async function loadNavCounts() {
  if (!state.status?.hasSession) return;
  getMessages().then((r) => {
    const n = (r?.items || []).filter((m) => m.isNew).length;
    bus.dispatchEvent(new CustomEvent("nav-count", { detail: { id: "meddelanden", n, label: `${n} olästa` } }));
  }).catch(() => {});
  // Läxor: ej avbockade läxor och prov idag och de närmaste 7 dagarna (se todoCount).
  const { from, to } = todoWindow();
  getCalendar(from, to).then((items) => {
    const n = todoCount(items, new Set(store.get("doneTodos", [])));
    bus.dispatchEvent(new CustomEvent("nav-count", { detail: { id: "laxor", n, label: `${n} att göra de närmaste ${TODO_DAYS} dagarna` } }));
  }).catch(() => {});
}

function currentRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const name = VIEWS[parts[0]] ? parts[0] : "idag";
  return { name, params: VIEWS[parts[0]] ? parts.slice(1) : [] };
}

let renderToken = 0;
let prevName = null;

async function route() {
  // Ny token direkt, så att en vy som fortfarande laddar inte skriver över inloggningssidan.
  const token = ++renderToken;
  setNav(false);
  const { name, params } = currentRoute();
  const v = VIEWS[name];
  renderNav();
  $("#viewTitle").textContent = v.title;
  $("#viewSub").textContent = " ";
  // Byte av vy: till toppen och fokus på rubriken. Bara nya parametrar: vyn sköter fokus själv.
  if (prevName != null && prevName !== name) {
    window.scrollTo(0, 0);
    $("#viewTitle").focus({ preventScroll: true });
  }
  prevName = name;
  $("#toolbar").replaceChildren();
  document.title = `${v.title} · Skolklient`;

  if (!state.status?.hasSession && !v.public) return renderLogin();

  const root = h("div");
  $("#view").replaceChildren(root);
  const ctx = {
    root, params,
    alive: () => token === renderToken,
    toolbar: (...els) => { if (token === renderToken) $("#toolbar").replaceChildren(...els.filter(Boolean)); },
    sub: (t) => { if (token === renderToken) $("#viewSub").textContent = t; },
    go: (hash) => { location.hash = hash; },
    home: state.home,
    rerender: () => { if (token === renderToken) route(); },
  };
  try {
    await v.render(ctx);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    console.error(e);
    if (ctx.alive()) root.replaceChildren(errorBox(e, () => route()));
  }
}

// ---------- session ----------

async function refreshStatus() {
  state.status = await api("/api/status");
  renderSession();
  return state.status;
}

function renderSession() {
  const s = state.status || {};
  let dot = "err", label = "Inte inloggad";
  if (s.login === "waiting") { dot = "warn"; label = "Väntar på inloggning"; }
  else if (s.loggedIn) { dot = "ok"; label = "Ansluten"; }
  else if (s.expired) { dot = "warn"; label = "Sessionen har gått ut"; }
  const box = $("#sessionBox");
  box.replaceChildren(...[
    h("div", { class: "status-line" }, h("span", { class: `status-dot ${dot}` }), label),
    s.loggedIn || s.login === "waiting" ? null : h("button", { class: "btn small primary", onclick: startLogin }, "Logga in"),
    s.login === "waiting" ? h("button", { class: "btn small", onclick: finishLogin }, "Jag är inloggad") : null,
    s.loginError ? h("div", { class: "small", style: "color:var(--red)" }, s.loginError) : null,
  ].filter(Boolean));
}

function renderLogin() {
  ++renderToken;
  const waiting = state.status?.login === "waiting";
  $("#view").replaceChildren(h("div", { class: "login" },
    h("h2", {}, waiting ? "Logga in i fönstret som öppnades" : "Logga in"),
    waiting
      ? h("p", {}, "När hubben har laddat sparas sessionen och fönstret stängs. Fastnar det, klicka på \"Jag är inloggad\".")
      : h("p", {}, "Inloggningen sker i ett separat Chromium-fönster på InfoMentors egen sida. Skolklienten sparar bara sessionscookies lokalt, aldrig lösenord."),
    h("ol", {},
      h("li", {}, "Klicka på Logga in."),
      h("li", {}, "Välj \"Logga in med e-legitimation\" och sedan Stockholm stad."),
      h("li", {}, "Legitimera dig med BankID eller Freja eID.")),
    waiting
      ? h("button", { class: "btn primary", onclick: finishLogin }, "Jag är inloggad")
      : h("button", { class: "btn primary", onclick: startLogin }, "Logga in")));
}

async function startLogin() {
  try {
    await api("/api/login", { method: "POST" });
    await refreshStatus();
  } catch (e) { toast(e.message, "err"); return; }
  renderLogin();
  pollLogin();
}

async function finishLogin() {
  try { await api("/api/login/finish", { method: "POST" }); } catch (e) { toast(e.message, "err"); }
}

let polling = false;

async function pollLogin() {
  if (polling) return; // bara en loop åt gången
  polling = true;
  try { await pollLoginLoop(); } finally { polling = false; }
}

async function pollLoginLoop() {
  for (;;) {
    try { if ((await refreshStatus()).login !== "waiting") break; } catch {}
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (state.status.loggedIn) {
    toast("Inloggad");
    $("#banner").replaceChildren();
    invalidate();
    await loadHome();
    route();
    loadNavCounts();
    pollNotifications(true);
  } else if (state.status.loginError) {
    renderLogin();
  }
}

export async function logout() {
  await api("/api/logout", { method: "POST" });
  invalidate();
  state.home = null;
  setUnread([]);
  state.counts = {};
  await refreshStatus();
  route();
}

async function loadHome() {
  try {
    state.home = await getHome();
    const acc = state.home?.account?.currentUser;
    $("#pupilName").textContent = acc ? person(acc.name) : "";
    // Klass/skola om hubben skickar det (gör den inte alltid).
    const pupil = (state.home?.account?.pupils || []).find((p) => p?.id === acc?.id) || state.home?.account?.pupils?.[0] || {};
    const pick = (...vals) => vals.find((x) => typeof x === "string" && x.trim())?.trim() || "";
    const meta = [
      pick(acc?.className, acc?.groupName, acc?.class, pupil.className, pupil.groupName, pupil.class),
      pick(acc?.schoolName, acc?.establishmentName, pupil.schoolName, pupil.establishmentName),
    ].filter(Boolean).join(" · ");
    $("#pupilMeta").textContent = meta;
  } catch {}
}

// ---------- notiser i bakgrunden ----------

function setUnread(ids) {
  state.unreadIds = new Set(ids);
  if (state.unread === state.unreadIds.size) return;
  state.unread = state.unreadIds.size;
  renderNav();
}

bus.addEventListener("notifications", (e) => setUnread(e.detail.filter((n) => n.unread).map((n) => n.id)));
bus.addEventListener("notifications-read", (e) => {
  const ids = new Set(e.detail);
  setUnread([...state.unreadIds].filter((id) => !ids.has(id)));
});

async function pollNotifications(first = false) {
  if (!state.status?.loggedIn) return;
  // Aldrig sparat något? Då är detta en baslinje, inte nya notiser.
  if (store.get("seenNotifs", null) == null) first = true;
  try {
    const list = await getNotifications({ fresh: !first });
    const unread = list.filter((n) => n.unread);
    const seen = new Set(store.get("seenNotifs", []));
    const fresh = unread.filter((n) => !seen.has(n.id));
    if (!first && store.get("desktopNotifs", false) && "Notification" in window && Notification.permission === "granted") {
      for (const n of fresh.slice(0, 3)) {
        const note = new Notification(n.title, { body: [n.subTitle, n.subjectsCourses].filter(Boolean).join(" · "), tag: String(n.id) });
        note.onclick = () => { window.focus(); location.hash = "#/notiser"; };
      }
    }
    store.set("seenNotifs", [...new Set([...seen, ...list.map((n) => n.id)])].slice(-500));
  } catch {}
}

// ---------- start ----------

bus.addEventListener("online", () => { if (state.offlineAt != null) { state.offlineAt = null; $("#banner").replaceChildren(); } });

bus.addEventListener("session-expired", async () => {
  await refreshStatus().catch(() => {});
  if (!state.status?.hasSession) renderLogin();
});

bus.addEventListener("offline", (e) => {
  state.offlineAt = e.detail;
  $("#banner").replaceChildren(h("div", { class: "banner" }, icon("alert", 16),
    `Sessionen har gått ut. Visar sparad data från ${ago(new Date(e.detail * 1000))}.`,
    h("button", { class: "btn small", style: "margin-left:auto", onclick: startLogin }, "Logga in igen")));
});

// Mobilmenyn: stängd meny är inert (utanför tabbordning och tillgänglighetsträd).
const mobileNav = matchMedia("(max-width: 900px)");
function setNav(open) {
  document.body.classList.toggle("nav-open", open);
  $("#menuBtn").setAttribute("aria-expanded", String(open));
  $("#sidebar").inert = mobileNav.matches && !open;
}
$("#menuBtn").append(icon("menu"));
$("#menuBtn").onclick = () => setNav(!document.body.classList.contains("nav-open"));
$("#navBackdrop").onclick = () => setNav(false);
$("#nav").addEventListener("click", (e) => { if (e.target.closest("a")) setNav(false); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("nav-open")) { setNav(false); $("#menuBtn").focus(); }
});
mobileNav.addEventListener("change", () => setNav(false));
window.addEventListener("hashchange", () => route());
// Hopplänken får inte ändra hash (då skulle routern byta vy).
document.querySelector(".skip")?.addEventListener("click", (e) => { e.preventDefault(); $("#view").focus(); });

(async () => {
  await refreshStatus();
  if (state.status.hasSession) await loadHome();
  route();
  loadNavCounts();
  if (state.status.login === "waiting") pollLogin();
  pollNotifications(true);
  setInterval(pollNotifications, 2 * 60e3);
  setInterval(() => refreshStatus().catch(() => {}), 60e3);
})();
