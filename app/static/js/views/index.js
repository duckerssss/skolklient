// Alla vyer. `app` = hubbens codeName; vyn döljs om skolan inte har appen.

import { renderIdag } from "./today.js";
import { renderSchema, renderKalender, renderLaxor } from "./schedule.js";
import { renderNyheter, renderDokument, renderNotiser } from "./info.js";
import { renderMeddelanden } from "./messages.js";
import { renderFranvaro, renderUppgifter, renderPlaneringar, renderBedomningar, renderDokumentation, renderEtest, renderMotesbokning } from "./school.js";
import { renderKontakter, renderSok, renderInstallningar, renderUtforskare } from "./tools.js";

const list = [
  { id: "idag", title: "Idag", icon: "sun", render: renderIdag },
  { id: "schema", title: "Schema", icon: "schedule", app: "timetable", render: renderSchema },
  { id: "kalender", title: "Kalender", icon: "calendar", app: "calendarv2", render: renderKalender },
  { id: "laxor", title: "Läxor och prov", icon: "checklist", app: "calendarv2", render: renderLaxor },
  { id: "nyheter", title: "Nyheter", icon: "news", app: "communication", render: renderNyheter },
  { id: "meddelanden", title: "Meddelanden", icon: "mail", render: renderMeddelanden },
  { id: "dokument", title: "Dokument", icon: "folder", app: "communication", render: renderDokument },
  { id: "notiser", title: "Notiser", icon: "bell", render: renderNotiser },
  { id: "franvaro", title: "Frånvaro", icon: "absence", app: "attendance", render: renderFranvaro },
  { id: "uppgifter", title: "Uppgifter", icon: "tasks", app: "task", render: renderUppgifter },
  { id: "planeringar", title: "Planeringar", icon: "planning", app: "uolv2", render: renderPlaneringar },
  { id: "bedomningar", title: "Bedömningar", icon: "assessment", app: "assessmentv2", render: renderBedomningar },
  { id: "dokumentation", title: "Dokumentation", icon: "pen", app: "documentation", render: renderDokumentation },
  { id: "etest", title: "eTest", icon: "test", app: "onlinetest", render: renderEtest },
  { id: "motesbokning", title: "Mötesbokning", icon: "meeting", app: "meeting", render: renderMotesbokning },
  { id: "kontakter", title: "Kontaktlista", icon: "contacts", app: "classlist", render: renderKontakter },
  { id: "sok", title: "Sök", icon: "search", render: renderSok },
  { id: "installningar", title: "Inställningar", icon: "settings", render: renderInstallningar },
  { id: "utforskare", title: "Utforskare", icon: "terminal", render: renderUtforskare },
];

export const VIEWS = Object.fromEntries(list.map((v) => [v.id, v]));
