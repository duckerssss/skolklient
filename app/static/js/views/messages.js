// Meddelanden: inkorg, skickat, läsa, svara, skriva nytt.

import {
  h, icon, fmt, relDay, parseDate, sanitize, person, loading, empty, toast, modal, hub, confirmAction, errorBox,
  seg, backLink, sr, setNavCount, plural,
} from "../core.js";
import { getMessages, getMessage, getRecipients, invalidate } from "../data.js";

let folder = "inbox";

export async function renderMeddelanden(ctx) {
  const q = h("input", { type: "search", placeholder: "Sök meddelanden", "aria-label": "Sök meddelanden", class: "msg-search" });
  const segBox = h("div", { class: "msg-seg" });
  const list = h("ul", { class: "list has-unread msg-list" });
  const reader = h("article", { class: "reader" });
  const split = h("div", { class: "split" }, h("div", { class: "pane-list" }, segBox, q, list), reader);
  const emptyBox = h("div", { class: "msg-empty" });
  let items = [];
  let unreadN = null;
  let selected = ctx.params[0] ? Number(ctx.params[0]) : null;
  const narrow = () => matchMedia("(max-width: 900px)").matches;
  const placeholder = () => {
    split.classList.remove("has-detail");
    reader.replaceChildren(h("div", { class: "reader-empty" }, "Välj ett meddelande i listan."));
  };

  const drawSeg = () => segBox.replaceChildren(seg({
    label: "Mapp", value: folder,
    items: [{ value: "inbox", label: "Inkorg", count: unreadN || null }, { value: "sent", label: "Skickat" }],
    onChange: (k) => {
      if (folder === k) return;
      folder = k; selected = null; shown = null;
      history.replaceState(null, "", "#/meddelanden");
      placeholder();
      load();
    },
  }));

  let seq = 0;
  const load = async (fresh = false) => {
    const my = ++seq; // bara senaste anropet (mapp/sökning) får rita
    drawSeg();
    list.replaceChildren(h("li", {}, loading(3)));
    let r;
    try { r = await getMessages({ sent: folder === "sent", q: q.value.trim(), fresh }); }
    catch (e) { if (ctx.alive() && my === seq) list.replaceChildren(h("li", {}, errorBox(e, () => load(true)))); return; }
    if (!ctx.alive() || my !== seq) return;
    items = r?.items || [];
    const term = q.value.trim();
    if (folder === "inbox" && !term) {
      unreadN = items.filter((m) => m.isNew).length;
      setNavCount("meddelanden", unreadN, `${unreadN} olästa`);
    }
    drawSeg();
    // Tom inkorg: en bred ruta i stället för en tom lista och en tom läsruta.
    if (folder === "inbox" && !term && !items.length && !selected) {
      ctx.sub("Inkorgen är tom");
      emptyBox.replaceChildren(segBox, empty("Inga meddelanden i inkorgen",
        "Meddelanden från lärare och skolan hamnar här. Du kan skriva till mentor eller ämneslärare.",
        { icon: "mail", action: h("button", { class: "btn small", onclick: () => compose({}) }, icon("plus", 15), "Nytt meddelande") }));
      ctx.root.replaceChildren(emptyBox);
      return;
    }
    if (!split.isConnected) {
      split.querySelector(".pane-list").prepend(segBox);
      ctx.root.replaceChildren(split);
    }
    ctx.sub(folder === "sent" ? plural(items.length, "skickat", "skickade")
      : `${items.filter((m) => m.isNew).length} olästa · ${items.length} totalt`);
    drawList();
    // Läs bara om det valda meddelandet när det inte redan visas (eller vid Uppdatera),
    // och bara om det finns i listan – utom vid första laddningen (djuplänk).
    if (selected && (fresh || shown !== selected) && (my === 1 || items.some((m) => m.id === selected))) open(selected);
    else if (!selected) placeholder();
  };
  let shown = null;

  const drawList = () => {
    if (!items.length) { list.replaceChildren(h("li", {}, h("span", { class: "muted" }, q.value.trim() ? `Inga träffar för "${q.value.trim()}".` : folder === "sent" ? "Inga skickade meddelanden." : "Inkorgen är tom."))); return; }
    list.replaceChildren(...items.map((m) => {
      const d = parseDate(m.timeSent);
      const who = folder === "sent" ? (m.toUsers || []).map((u) => person(u.displayName)).join(", ") || person(m.sentUser?.displayName || "") : person(m.sentUser?.displayName || "");
      return h("li", {
        class: `link${m.id === selected ? " active" : ""}${m.isNew ? " unread" : ""}`,
        "aria-current": m.id === selected ? "true" : null,
        onclick: () => {
          const url = `#/meddelanden/${m.id}`;
          // Smal skärm: ny historikpost, så att bakåtknappen går tillbaka till listan.
          if (narrow()) history.pushState(null, "", url); else history.replaceState(null, "", url);
          open(m.id);
        },
      },
        h("div", { class: "main" },
          h("div", { class: "title" }, m.isNew ? sr("Oläst: ") : null, m.messageSubject || "(inget ämne)"),
          who ? h("div", { class: "meta one" }, folder === "sent" ? `Till ${who}` : who) : null),
        h("div", { class: "aside" }, d ? relDay(d) : ""));
    }));
  };

  const open = async (id) => {
    selected = id;
    split.classList.add("has-detail");
    drawList();
    reader.replaceChildren(backLink("Alla meddelanden", "#/meddelanden"), loading("reader", 4));
    let m;
    try { m = await getMessage(id); }
    catch (e) {
      if (!ctx.alive() || selected !== id) return;
      reader.replaceChildren(backLink("Alla meddelanden", "#/meddelanden"), errorBox(e, () => open(id)));
      return;
    }
    if (!ctx.alive() || selected !== id) return;
    shown = id;
    if (!m || typeof m !== "object") { reader.replaceChildren(backLink("Alla meddelanden", "#/meddelanden"), h("p", { class: "muted" }, "Meddelandet kunde inte visas.")); return; }
    const li = items.find((x) => x.id === id);
    if (li?.isNew) {
      hub("/Message/message/ViewedMessage", { id }).catch(() => {});
      li.isNew = false; drawList();
      if (folder === "inbox" && unreadN) { unreadN--; setNavCount("meddelanden", unreadN, `${unreadN} olästa`); drawSeg(); }
    }
    const d = parseDate(m.timeSent);
    const to = (m.toUsers || []).map((u) => person(u.displayName)).join(", ");
    const title = h("h2", { tabindex: "-1" }, m.messageSubject || "(inget ämne)");
    reader.replaceChildren(
      backLink("Alla meddelanden", "#/meddelanden"),
      title,
      h("div", { class: "meta" },
        h("span", {}, "Från ", h("b", {}, person(m.sentUser?.displayName || ""))),
        to ? h("span", {}, `· Till ${to}`) : null,
        d ? h("span", {}, `· ${fmt.date.format(d)} ${fmt.time.format(d)}`) : null,
        m.messageContextTypeTitle ? h("span", { class: "tag" }, m.messageContextTypeTitle) : null),
      h("div", { class: "prose", html: sanitize(m.messageBody || m.messageBodyPlainText || "") }),
      h("div", { class: "msg-actions" },
        m.messageFolder !== "Outbox" && m.sentUser?.id ? h("button", { class: "btn", onclick: () => compose({ reply: m }) }, icon("send", 15), "Svara") : null,
        h("button", { class: "btn danger", onclick: async () => {
          if (!(await confirmAction("Ta bort meddelande?", "Meddelandet tas bort i InfoMentor.", "Ta bort", true))) return;
          try { await hub("/Message/message/DeleteMessage", { id: m.id, messageFolder: m.messageFolder || "Inbox" }); }
          catch (e) { toast(e.message, "err"); return; }
          invalidate(); toast("Borttaget"); selected = null; shown = null; history.replaceState(null, "", "#/meddelanden"); placeholder(); load(true);
        } }, "Ta bort")));
    if (narrow()) window.scrollTo(0, 0);
    title.focus({ preventScroll: true });
  };

  let t;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => load(), 300); });
  ctx.toolbar(
    h("button", { class: "btn small primary", onclick: () => compose({}) }, icon("plus", 15), "Nytt meddelande"),
    h("button", { class: "icon-btn", title: "Uppdatera", "aria-label": "Uppdatera", onclick: () => load(true) }, icon("refresh")));
  placeholder();
  ctx.root.replaceChildren(split);
  await load();

  async function compose({ reply = null, draft = null } = {}) {
    // draft: det användaren redan skrivit, när formuläret öppnas igen efter en misslyckad kontroll.
    const chosen = new Map(draft?.chosen || []);
    if (!draft && reply?.sentUser?.id) chosen.set(reply.sentUser.id, reply.sentUser.displayName);
    const subject = h("input", { type: "text", maxlength: 60, value: draft ? draft.subject : reply ? `Sv: ${reply.messageSubject || ""}`.slice(0, 60) : "", style: "width:100%" });
    const body = h("textarea", { rows: 8 });
    if (draft) body.value = draft.body;
    const chips = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const search = h("input", { type: "search", id: "compose-to", placeholder: "Sök mottagare (lärare, personal)", style: "width:100%" });
    const results = h("ul", { class: "list", style: "max-height:180px;overflow:auto" });
    const drawChips = () => chips.replaceChildren(...[...chosen].map(([id, name]) =>
      h("span", { class: "tag" }, person(name), h("button", { class: "icon-btn", style: "width:18px;height:18px", "aria-label": `Ta bort ${name}`, onclick: () => { chosen.delete(id); drawChips(); } }, icon("x", 12)))));
    drawChips();
    let recips = [];
    getRecipients().then((r) => { recips = r; drawResults(); }).catch(() => results.replaceChildren(h("li", {}, "Kunde inte hämta mottagare.")));
    const drawResults = () => {
      const term = search.value.trim().toLowerCase();
      if (!term) { results.replaceChildren(); results.hidden = true; return; }
      results.hidden = false;
      const hits = recips.filter((r) => r.displayName.toLowerCase().includes(term) || person(r.displayName).toLowerCase().includes(term)).slice(0, 30);
      results.replaceChildren(...hits.map((r) => h("li", { class: "link", onclick: () => { chosen.set(r.id, r.displayName); search.value = ""; drawChips(); drawResults(); } }, person(r.displayName))));
      if (!hits.length) results.replaceChildren(h("li", { class: "muted" }, "Inga träffar."));
    };
    search.addEventListener("input", drawResults);
    results.hidden = true;
    const ok = await modal(reply ? "Svara" : "Nytt meddelande", h("div", { style: "display:flex;flex-direction:column;gap:10px" },
      // Inte <label>: en label runt chips/resultat klickar första chipets ta bort-knapp vid klick på en träff.
      h("div", { class: "field", style: "display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--ink-2)" },
        h("label", { for: "compose-to" }, "Till"), chips, search, results),
      h("label", { class: "field" }, "Ämne", subject),
      h("label", { class: "field" }, "Meddelande", body)), [
      { label: "Avbryt", value: false },
      { label: "Skicka", value: true, primary: true },
    ]);
    if (!ok) return;
    if (!chosen.size || !body.value.trim()) {
      toast("Välj mottagare och skriv ett meddelande.", "err");
      compose({ reply, draft: { chosen: [...chosen], subject: subject.value, body: body.value } });
      return;
    }
    const payload = {
      messageSubject: subject.value.trim(),
      messageBody: body.value.trim(), // samma som hubbens eget formulär (ren text)
      toUsers: [...chosen.keys()].map((id) => ({ id })),
    };
    // Hubbens eget svarsformulär lägger bara till id (originalets) i samma payload; isReply/messageContextType skickas inte.
    if (reply) payload.id = reply.id;
    try {
      const r = await hub("/Message/message/SendMessage", payload);
      if (r && r.success === false) throw new Error("InfoMentor nekade meddelandet.");
      invalidate(); toast("Meddelandet skickat"); folder = "sent"; load(true);
    } catch (e) { toast(e.message, "err"); }
  }
}
