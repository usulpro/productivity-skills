/* viz page. Renders pages/<id>/page.json (free-form blocks written by the agent) and the page's
   message log. Every unit — heading, paragraph, list item, table row, figure, card — and every
   sentence can be attached to a message or asked about. Comments go to the owning Claude Code
   session; questions get answers as annotations under the element, the main text stays as is.
   Reference for the document format: ../references/page-format.md */
(() => {
  "use strict";
  const STATIC = window.VIZ_STATIC || null;  // a published copy: no server, no composer
  const PAGE = STATIC ? STATIC.id : decodeURIComponent(location.pathname.split("/")[1] || "");
  const KEY = STATIC ? "" : new URLSearchParams(location.search).get("k") || "";  // the link is the access
  const QS = () => `page=${encodeURIComponent(PAGE)}&k=${encodeURIComponent(KEY)}`;
  let TO = "";  // which session gets messages: "" = the default (owner), a session id, or "all"
  if (STATIC) document.body.classList.add("static");
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function h(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const num = (id) => +(String(id || "").replace(/\D/g, "") || 0);
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  // ---------- language ----------
  const I18N = {
    en: {
      attach: "Attach to the message", detach: "Remove from the message",
      ask: "Ask about this: the answer appears below as a note, the text stays as is",
      selAttach: "📎 Attach", selAsk: "? Ask",
      placeholder: "Comment for the session. Enter: into the queue · Ctrl+Enter: send everything · Shift+Enter: new line. 📎 next to a sentence or element attaches it.",
      send: "Send", sendTip: "Send the queue, the box and new ✓/✕ as one message (Ctrl+Enter)", sendBatch: "Send all ({n})",
      queued: "Queued: {n}", queuedTip: "Click: take it back to edit", verdictsPending: "✓/✕ to send: {n}",
      accept: "Accepted: a shortcut instead of writing it (click again to withdraw)", reject: "Not accepted (click again to withdraw)",
      accepted: "accepted", rejected: "not accepted", sideClose: "Collapse the panel", sideOpen: "Expand the panel",
      actBusy: "session is working", actIdle: "session is waiting for you", actGone: "session is closed", actAsk: "session needs your answer in the terminal",
      actBg: "in the background", actAgents: "agents: {n}", actScripts: "scripts: {n}",
      actTip: "What the Claude Code session is doing now: working means the page may still change",
      thread: "Conversation", threadTip: "Show or hide the messages between you and the session",
      threadEmpty: "Nothing has been sent from this page yet.",
      sent: "Sent to the session {s}", saved: "Saved, but the session was not told: {r}. Write in the session.",
      error: "Error: {e}. The text stays in the box.",
      sesOk: "session {s}", sesOkTip: "Messages from this page go straight into this Claude Code session",
      sesTo: "to:", sesToTip: "Several sessions work on this page: pick who gets your messages", sesOwner: "owner", sesClosed: "closed", sesAll: "all sessions",
      sesGone: "session {s} is closed: messages are only saved",
      sesBad: "session not connected: messages are only saved", sesOther: "page belongs to another session ({s}): messages won't arrive from here",
      down: "server unavailable, retrying", open: "waiting for an answer: {n}", openTip: "Comments and questions the session has not answered yet",
      updated: "updated {t}", changed: "Updated: {n}", show: "show", answerUnder: "Answer under «{t}»", reply: "Session: {t}",
      askPh: "Ask a follow-up… Enter: send", askFirstPh: "What should be explained here? Enter: send",
      waiting: "waiting for the answer", q: "question", a: "answer", notes: "notes",
      fns: "Notes", toc: "Contents", noPage: "The page is not written yet.", orphans: "Notes on text that has changed",
      cmTip: "Comment {id}: {t}", cmDone: "answered", cmWait: "waiting for an answer",
      lbAttach: "Attach this image (a)", lbAsk: "Ask about this image (q)", lbOpen: "Open the original", lbClose: "Close (Esc)",
      lbFit: "Fit / 100% (z)", lbPrev: "Previous (←)", lbNext: "Next (→)", lbIn: "Zoom in (+)", lbOut: "Zoom out (−)",
      remove: "Remove", chipTip: "Click: show on the page", you: "You", session: "Session", delivered: "delivered",
      notDelivered: "not delivered", under: "under «{t}»", resolved: "marked as handled: {t}",
      side: "side by side", overlay: "overlay", flip: "flip", diff: "difference", flipKey: "⇄ next image (Space)",
      publish: "Publish", publishTip: "Ask the session to publish a static copy of this page as an Artifact: a link to share, without comments back",
      publishMsg: "Publish this page as a shareable Artifact: a static copy, no feedback channel.",
      dPan: "Move and zoom (no drawing)", dPen: "Pen", dArrow: "Arrow", dRect: "Box", dText: "Text: click where it goes", dUndo: "Undo (Ctrl+Z)", dClear: "Clear all marks on this image",
      dAttach: "with marks", dAttachTip: "Attach this image with your marks to the message: the session gets one merged picture. Marks you don't attach stay here only",
      dClearAsk: "Remove all marks from this image?", dTextPh: "text, Enter", dMarked: "image with marks", dAttached: "Attached with marks: write the comment and send",
      dTainted: "this image comes from another site: it can't be merged with the marks",
      wSecretTitle: "Secret", wFile: "file", wWrites: "writes", wFileWhole: "the whole file", wShow: "Show / hide",
      wSecretPh: "Paste the value", wSecretGo: "Write", wSecretNote: "The value goes straight into the file: not into the session, not into the page log. A backup of the file is kept.",
      wSecretDone: "written {at} · {a} · {n} chars · {id}", wSecretFail: "not written: {e}",
      wAct_added: "added", wAct_replaced: "replaced", wAct_created: "file created",
      wSecretSent: "Written. The session {s} was told it is done, without the value", wSecretSaved: "Written. The session was not told: tell it yourself",
      wCmdTitle: "Command", wIn: "in", wRun: "Run…", wRunAgain: "Run again…", wStop: "Stop", wNoOutput: "(no output)",
      wRunning: "running since {at}", wRunDone: "finished {at} · exit {code} · {s}s",
      wConfirm: "Run this command?", wFolder: "Folder", wCommand: "Command", wWhat: "What it does", wExpect: "What to expect",
      wTimeout: "Stops after {s} s", wReportStatus: "the session gets only the exit code, not the output", wCancel: "Cancel", wRunOk: "Run",
      done: "Question settled", doneTip: "The page is temporary: mark it done, and it is deleted in {d} days. Until then it can be taken back",
      reopen: "Take back", doneBar: "Question settled {when}. The page will be deleted after {exp}.",
      leftSide: "Left sidebar", rightSide: "Right sidebar", collapse: "Collapse or expand",
      st: { todo: "to do", open: "open", doing: "in progress", done: "done", partial: "partly done", waiting: "waiting", blocked: "blocked",
        dropped: "dropped", question: "question", new: "new", changed: "changed", moved: "moved" },
    },
    ru: {
      attach: "Приложить к сообщению", detach: "Убрать из сообщения",
      ask: "Спросить об этом: ответ появится ниже заметкой, текст не изменится",
      selAttach: "📎 Приложить", selAsk: "? Спросить",
      placeholder: "Комментарий для сессии. Enter — в очередь · Ctrl+Enter — отправить всё · Shift+Enter — новая строка. 📎 у предложения или элемента — приложить его.",
      send: "Отправить", sendTip: "Отправить очередь, поле и новые ✓/✕ одним сообщением (Ctrl+Enter)", sendBatch: "Отправить всё ({n})",
      queued: "В очереди: {n}", queuedTip: "Клик — вернуть в поле и поправить", verdictsPending: "✓/✕ к отправке: {n}",
      accept: "Принято — вместо слов (клик ещё раз — снять)", reject: "Не принято (клик ещё раз — снять)",
      accepted: "принято", rejected: "не принято", sideClose: "Свернуть панель", sideOpen: "Развернуть панель",
      actBusy: "сессия работает", actIdle: "сессия ждёт тебя", actGone: "сессия закрыта", actAsk: "сессия ждёт ответа в терминале",
      actBg: "в фоне", actAgents: "агентов: {n}", actScripts: "скриптов: {n}",
      actTip: "Что сейчас делает сессия Claude Code: пока она работает, страница ещё может поменяться",
      thread: "Переписка", threadTip: "Показать или скрыть переписку с сессией",
      threadEmpty: "С этой страницы ещё ничего не отправляли.",
      sent: "Отправлено в сессию {s}", saved: "Сохранено, но сессия не узнала: {r}. Напиши в сессию.",
      error: "Ошибка: {e}. Текст остался в поле.",
      sesOk: "сессия {s}", sesOkTip: "Сообщения со страницы уходят прямо в эту сессию Claude Code",
      sesTo: "кому:", sesToTip: "Над страницей работают несколько сессий: выбери, кому уходят сообщения", sesOwner: "владелец", sesClosed: "закрыта", sesAll: "всем сессиям",
      sesGone: "сессия {s} закрыта: сообщения только сохраняются",
      sesBad: "сессия не подключена: сообщения только сохраняются", sesOther: "страница принадлежит другой сессии ({s}): отсюда сообщения не дойдут",
      down: "сервер недоступен, пробую снова", open: "ждут ответа: {n}", openTip: "Комментарии и вопросы, на которые сессия ещё не ответила",
      updated: "обновлено {t}", changed: "Обновлено мест: {n}", show: "показать", answerUnder: "Ответ под «{t}»", reply: "Сессия: {t}",
      askPh: "Спросить ещё… Enter — отправить", askFirstPh: "Что здесь пояснить? Enter — отправить",
      waiting: "ждём ответа", q: "вопрос", a: "ответ", notes: "заметки",
      fns: "Примечания", toc: "Содержание", noPage: "Страница ещё не написана.", orphans: "Заметки к тексту, который изменился",
      cmTip: "Комментарий {id}: {t}", cmDone: "есть ответ", cmWait: "ждёт ответа",
      lbAttach: "Приложить картинку (a)", lbAsk: "Спросить про картинку (q)", lbOpen: "Открыть оригинал", lbClose: "Закрыть (Esc)",
      lbFit: "Вписать / 100% (z)", lbPrev: "Предыдущая (←)", lbNext: "Следующая (→)", lbIn: "Крупнее (+)", lbOut: "Мельче (−)",
      remove: "Убрать", chipTip: "Клик — показать на странице", you: "Ты", session: "Сессия", delivered: "доставлено",
      notDelivered: "не доставлено", under: "под «{t}»", resolved: "отмечено как сделанное: {t}",
      side: "рядом", overlay: "наложение", flip: "переключение", diff: "разница", flipKey: "⇄ следующая картинка (Пробел)",
      publish: "Опубликовать", publishTip: "Попросить сессию опубликовать статичную копию страницы как Artifact: ссылка для показа, без обратной связи",
      publishMsg: "Опубликуй эту страницу как Artifact для показа: статичная копия, без обратной связи.",
      dPan: "Двигать и масштабировать (без рисования)", dPen: "Карандаш", dArrow: "Стрелка", dRect: "Прямоугольник", dText: "Текст: кликни, где он будет", dUndo: "Отменить (Ctrl+Z)", dClear: "Стереть все пометки на этой картинке",
      dAttach: "с пометками", dAttachTip: "Приложить картинку с пометками к сообщению: сессия получит одну склеенную картинку. Неприложенные пометки остаются только здесь",
      dClearAsk: "Стереть все пометки с этой картинки?", dTextPh: "текст, Enter", dMarked: "картинка с пометками", dAttached: "Приложено с пометками: напиши комментарий и отправь",
      dTainted: "картинка с другого сайта: склеить её с пометками нельзя",
      wSecretTitle: "Секрет", wFile: "файл", wWrites: "запишет", wFileWhole: "весь файл", wShow: "Показать / скрыть",
      wSecretPh: "Вставь значение", wSecretGo: "Записать", wSecretNote: "Значение уходит прямо в файл: не в сессию и не в журнал страницы. Бэкап файла сохраняется.",
      wSecretDone: "записано {at} · {a} · {n} симв. · {id}", wSecretFail: "не записано: {e}",
      wAct_added: "добавлено", wAct_replaced: "заменено", wAct_created: "файл создан",
      wSecretSent: "Записано. Сессия {s} узнала, что готово, без значения", wSecretSaved: "Записано. Сессия не узнала: скажи ей сам",
      wCmdTitle: "Команда", wIn: "в папке", wRun: "Выполнить…", wRunAgain: "Выполнить ещё раз…", wStop: "Остановить", wNoOutput: "(вывода нет)",
      wRunning: "выполняется с {at}", wRunDone: "завершилась {at} · код {code} · {s} с",
      wConfirm: "Выполнить команду?", wFolder: "Папка", wCommand: "Команда", wWhat: "Что делает", wExpect: "Чего ждать",
      wTimeout: "Остановится через {s} с", wReportStatus: "сессия получит только код выхода, без вывода", wCancel: "Отмена", wRunOk: "Выполнить",
      done: "Вопрос решён", doneTip: "Страница временная: отметь, что вопрос решён, и через {d} дн. она удалится. До этого её можно вернуть",
      reopen: "Вернуть", doneBar: "Вопрос решён {when}. Страница удалится после {exp}.",
      leftSide: "Левая панель", rightSide: "Правая панель", collapse: "Свернуть или развернуть",
      st: { todo: "сделать", open: "открыто", doing: "в работе", done: "сделано", partial: "частично", waiting: "ждём", blocked: "блокер",
        dropped: "снято", question: "вопрос", new: "новое", changed: "изменено", moved: "перенесено" },
    },
  };
  let L = I18N.en;
  const t = (k, v = {}) => String(L[k] ?? I18N.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
  function setLang(code) {
    const c = String(code || "en").toLowerCase().slice(0, 2);
    L = I18N[c] || I18N.en;
    document.documentElement.lang = c;
    $("#msg").placeholder = t("placeholder");
    sendLabel();
    $("#toggle-thread").textContent = t("thread"); $("#toggle-thread").title = t("threadTip");
    $("#publish").textContent = t("publish"); $("#publish").title = t("publishTip");
    const sp = $("#selpill");
    $("[data-act=attach]", sp).textContent = t("selAttach"); $("[data-act=ask]", sp).textContent = t("selAsk");
    const st = $("#sntools");
    $("[data-act=attach]", st).title = t("attach"); $("[data-act=ask]", st).title = t("ask");
  }

  // ---------- statuses and tones ----------
  const STATUS = { todo: "○", open: "○", doing: "●", done: "✓", partial: "◐", waiting: "…", blocked: "⊘", dropped: "✕", question: "?", new: "✦", changed: "↻", moved: "→" };
  const STATUS_TONE = { todo: "muted", open: "muted", doing: "info", done: "ok", partial: "warn", waiting: "warn", blocked: "risk", dropped: "muted", question: "idea", new: "info", changed: "warn", moved: "muted" };
  const TONES = new Set(["ok", "warn", "risk", "info", "idea", "muted", "focus"]);
  const stLabel = (s) => (L.st && L.st[s]) || I18N.en.st[s] || s;
  const tone = (x) => (x && TONES.has(x) ? ` t-${x}` : "");
  function glyph(st, tip) { return `<span class="g g-${st}" title="${esc(tip || stLabel(st))}">${STATUS[st] || "·"}</span>`; }

  // ---------- state ----------
  let S = null, version = -1, lastLogId = null, rendered = false;
  let FN = [];                 // footnotes collected during a render
  let UNITS = new Map();       // key -> element
  let hashes = new Map();      // key -> text hash of the previous render
  let changedQueue = [];
  const att = new Map();       // draft attachments: key -> attachment
  let pointerDown = 0;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(`viz:${PAGE}:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`viz:${PAGE}:${k}`, JSON.stringify(v)); } catch { /* storage off */ } },
  };

  // ---------- urls ----------
  const fileUrl = (u) => `/file?${QS()}&path=${encodeURIComponent(u)}`;
  function linkUrl(u) {
    u = String(u || "").trim();
    if (/^(https?:|mailto:)/i.test(u) || u.startsWith("#")) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return "#";
    if (u.startsWith("/") || u.startsWith("assets/") || u.startsWith("./")) return fileUrl(u);
    return u;
  }
  function imgUrl(u) { u = String(u || "").trim(); return /^data:image\//i.test(u) ? u : linkUrl(u); }

  // ---------- inline markdown ----------
  // `code`, **bold**, *italic*, ~~del~~, ++ins++, ==mark==, [link](url), ![img](src), bare urls,
  // {{status}}, {{status:label}}, {{tone:label}}, {{...|tooltip}}, ^[footnote]
  function badge(src) {
    src = String(src ?? "").trim().replace(/^\{\{([\s\S]*)\}\}$/, "$1");
    const bar = src.indexOf("|");
    const body = (bar >= 0 ? src.slice(0, bar) : src).trim();
    const tip = bar >= 0 ? src.slice(bar + 1).trim() : "";
    const tipAttr = tip ? ` title="${esc(tip)}" data-tip="1"` : "";
    const m = body.match(/^([a-z]+)\s*:\s*(.+)$/i);
    const k = (m ? m[1] : body).toLowerCase();
    if (m && TONES.has(k)) return `<span class="badge t-${k}"${tipAttr}>${esc(m[2])}</span>`;
    if (STATUS[k]) {
      if (!m) return glyph(k, tip);
      return `<span class="badge t-${STATUS_TONE[k]}"${tipAttr || ` title="${esc(stLabel(k))}"`}><span class="g">${STATUS[k]}</span> ${esc(m[2])}</span>`;
    }
    return `<span class="badge"${tipAttr}>${esc(body)}</span>`;
  }
  function inline(raw) {
    const keep = [];
    const put = (html) => `\u0001${keep.push(html) - 1}\u0002`;
    const fmt = (s, auto) => {
      let x = esc(s);
      if (auto) x = x.replace(/(^|[\s(])(https?:\/\/[^\s<)\u0001]+)/g, (_, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? u.slice(0, 57) + "…" : u}</a>`);
      return x.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<em>$2</em>")
        .replace(/~~([^~]+)~~/g, "<del>$1</del>")
        .replace(/\+\+([^+]+)\+\+/g, "<ins>$1</ins>")
        .replace(/==([^=]+)==/g, "<mark>$1</mark>");
    };
    let x = String(raw ?? "");
    x = x.replace(/\^\[((?:[^[\]]|\[[^\]]*\])+)\]/g, (_, f) => { const n = FN.push(f); return put(`<sup class="fnref" data-fn="${n}"><a href="#fn-${n}">${n}</a></sup>`); });
    x = x.replace(/`([^`]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`));
    x = x.replace(/\{\{([^{}]+)\}\}/g, (_, b) => put(badge(b)));
    x = x.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => put(`<img class="inl-img" src="${esc(imgUrl(u))}" alt="${esc(a)}" data-cap="${esc(a)}" data-lb="page" data-src="${esc(u)}">`));
    x = x.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, u) => {
      const s = linkUrl(u);
      const ext = /^https?:/i.test(s) || s.startsWith("/file") ? ' target="_blank" rel="noopener"' : "";
      return put(`<a href="${esc(s)}"${ext}>${fmt(a, false)}</a>`);
    });
    x = fmt(x, true);
    for (let k = 0; k < 4 && x.includes("\u0001"); k++) x = x.replace(/\u0001(\d+)\u0002/g, (_, n) => keep[+n]);
    return x;
  }
  const plainMd = (s) => String(s ?? "").replace(/\{\{([^{}|]+)(\|[^{}]*)?\}\}/g, (_, b) => b.replace(/^[a-z]+:\s*/i, ""))
    .replace(/\^\[[^\]]*\]/g, "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~=+#>]/g, "").replace(/\s*\{#[\w-]+\}\s*$/, "").replace(/\s+/g, " ").trim();

  // simple markdown for annotations, messages and small fields: paragraphs, lists, quotes, code
  function mdSimple(src) {
    const lines = String(src ?? "").replace(/\r/g, "").split("\n");
    let out = "", list = null, para = [], fence = null, code = [];
    const flush = () => { if (para.length) { out += `<p>${inline(para.join(" "))}</p>`; para = []; } };
    const close = () => { if (list) { out += `</${list}>`; list = null; } };
    for (const raw of lines) {
      if (fence) { if (raw.trim().startsWith(fence)) { out += `<pre class="code"><code>${esc(code.join("\n"))}</code></pre>`; fence = null; code = []; } else code.push(raw); continue; }
      const line = raw.trimEnd(); let m;
      if ((m = line.match(/^\s*(```+|~~~+)/))) { flush(); close(); fence = m[1]; continue; }
      if (!line.trim()) { flush(); close(); continue; }
      if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flush(); if (list !== "ul") { close(); out += "<ul>"; list = "ul"; } out += `<li>${inline(m[1])}</li>`; continue; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flush(); if (list !== "ol") { close(); out += "<ol>"; list = "ol"; } out += `<li>${inline(m[1])}</li>`; continue; }
      if ((m = line.match(/^#{1,4}\s+(.*)$/))) { flush(); close(); out += `<p><strong>${inline(m[1])}</strong></p>`; continue; }
      if ((m = line.match(/^>\s?(.*)$/))) { flush(); close(); out += `<blockquote>${inline(m[1])}</blockquote>`; continue; }
      close(); para.push(line.trim());
    }
    if (fence) out += `<pre class="code"><code>${esc(code.join("\n"))}</code></pre>`;
    flush(); close();
    return out;
  }

  // ---------- sentences ----------
  const ABBR = /(^|\s)(e\.g|i\.e|etc|vs|cf|mr|mrs|dr|no|fig|approx|т\.е|т\.к|т\.д|т\.п|т\.н|др|см|ср|рис|стр|напр|г|гг|им|ул|д|с)\.$/i;
  function splitSentences(s) {
    const out = [];
    let start = 0, sq = 0, par = 0, brace = 0, code = false, bold = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "`") { code = !code; continue; }
      if (code) continue;
      if (c === "[") sq++; else if (c === "]") sq = Math.max(0, sq - 1);
      else if (c === "(") par++; else if (c === ")") par = Math.max(0, par - 1);
      else if (c === "{") brace++; else if (c === "}") brace = Math.max(0, brace - 1);
      else if (c === "*" && s[i + 1] === "*") { bold = !bold; i++; continue; }
      if (!".!?…".includes(c) || sq || par || brace || bold) continue;
      let j = i + 1;
      while (j < s.length && /[.!?…»"”')\]]/.test(s[j])) j++;
      if (j >= s.length || !/\s/.test(s[j])) continue;
      let k = j;
      while (k < s.length && /\s/.test(s[k])) k++;
      if (k >= s.length || !/[A-ZА-ЯЁ0-9«"“(*_`[{]/.test(s[k])) continue;
      if (c === "." && ABBR.test(s.slice(Math.max(start, i - 12), i + 1))) continue;
      if (c === "." && /(^|\s)[A-ZА-ЯЁ]\.$/.test(s.slice(Math.max(start, i - 3), i + 1))) continue;  // initials
      out.push(s.slice(start, j));
      start = k; i = k - 1;
    }
    out.push(s.slice(start));
    return out.map((x) => x.trim()).filter(Boolean);
  }
  function fillText(el, src) {
    const parts = splitSentences(src);
    if (parts.length < 2) { el.innerHTML = inline(src); return; }
    el.innerHTML = parts.map((p, i) => `<span class="sn" data-s="${i + 1}">${inline(p)}</span>`).join(" ");
  }

  // ---------- units ----------
  const whereOf = (ctx, withHeading = true) => [ctx.side, ...ctx.where, withHeading ? ctx.heading : null].filter(Boolean).join(" › ");
  function unit(el, key, kind, ctx, opts = {}) {
    el.classList.add("u");
    el.dataset.key = key;
    el.dataset.kind = kind;
    const w = opts.where ?? whereOf(ctx);
    if (w) el.dataset.where = w;
    if (opts.src) el.dataset.src = opts.src;
    if (opts.inside) el.dataset.anno = "inside";
    const tools = h("span", "tools",
      `<button type="button" data-act="accept" title="${esc(t("accept"))}">✓</button><button type="button" data-act="reject" title="${esc(t("reject"))}">✕</button>` +
      `<button type="button" data-act="attach" title="${esc(t("attach"))}">📎</button><button type="button" data-act="ask" title="${esc(t("ask"))}">?</button>`);
    (opts.toolsHost || el).appendChild(tools);
    if (UNITS.has(key)) console.warn("viz: duplicate key", key);
    UNITS.set(key, el);
    return el;
  }
  function plain(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll(".tools, .tools-cell, .anno, .cmk, .vd, .fnref, .anno-row, .cmp-bar, .w-status, .w-out, .w-row, .w-note, svg.ovl").forEach((x) => x.remove());
    c.querySelectorAll("p, div, li, h1, h2, h3, h4, figcaption, blockquote, pre, br").forEach((x) => x.append(" "));
    c.querySelectorAll("td, th").forEach((x, i, all) => { if (x.nextElementSibling) x.append(" | "); });
    if (el.tagName === "LI") c.querySelectorAll("ul, ol").forEach((x) => x.remove());
    if (el.classList.contains("vi")) c.querySelectorAll(".vlist").forEach((x) => x.remove());
    let s = c.textContent.replace(/\s+/g, " ").trim();
    if (!s && el.dataset.src) s = el.dataset.src;
    return s;
  }
  function hash(s) { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return x; }
  function attachmentOf(el, scope, extra = {}) {
    const a = { key: el.dataset.key, unit: el.dataset.key, kind: el.dataset.kind, scope: "unit", text: plain(el), where: el.dataset.where || "" };
    if (el.dataset.src) a.src = el.dataset.src;
    if (scope === "sentence") Object.assign(a, { key: `${a.unit}#s${extra.s}`, kind: "sentence", scope, s: extra.s, text: extra.text, in: a.kind });
    if (scope === "selection") Object.assign(a, { key: `${a.unit}#q${hash(extra.text) >>> 0}`, kind: "selection", scope, text: extra.text, in: a.kind });
    return a;
  }

  // ---------- markdown blocks into units ----------
  const LIST_RE = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
  const FENCE_RE = /^\s*(```+|~~~+)\s*([\w+#.-]*)\s*(?:\{#([\w-]+)\})?\s*$/;
  const IMG_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*(?:\{#([\w-]+)\})?\s*$/;
  const idSuffix = (s) => { const m = s.match(/\s*\{#([A-Za-z0-9][\w-]*)\}\s*$/); return m ? [s.slice(0, m.index), m[1]] : [s, null]; };
  const isTable = (lines, i) => /^\s*\|.*\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1]);
  const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  function startsBlock(lines, i) {
    const l = lines[i];
    return FENCE_RE.test(l) || /^(#{1,4})\s/.test(l) || /^\s*>/.test(l) || LIST_RE.test(l) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l) || IMG_LINE.test(l) || isTable(lines, i);
  }

  function mdInto(parent, src, key, ctx) {
    const lines = String(src ?? "").replace(/\r/g, "").split("\n");
    let i = 0, n = 0;
    const nk = (explicit) => { n++; return explicit || `${key}.${n}`; };  // positions count explicit ids too
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.trim()) { i++; continue; }
      if ((m = line.match(FENCE_RE))) {
        const fence = m[1], body = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
        i++;
        parent.appendChild(codeUnit(body.join("\n"), m[2], "", nk(m[3]), ctx));
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { parent.appendChild(h("hr")); i++; continue; }
      if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
        const [txt, eid] = idSuffix(m[2]);
        const lvl = Math.max(2, m[1].length);
        const el = h(`h${lvl}`, "", inline(txt));
        el.dataset.toc = String(lvl);
        ctx.heading = plainMd(txt);
        parent.appendChild(unit(el, nk(eid), "heading", ctx, { where: whereOf(ctx, false) }));
        i++;
        continue;
      }
      if (isTable(lines, i)) {
        const head = cells(lines[i]); i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
        parent.appendChild(tableEl(head, rows.map((r) => {
          const last = r[r.length - 1] || "";
          const [lt, eid] = idSuffix(last);
          return { cells: [...r.slice(0, -1), lt], id: eid };
        }), nk, ctx));
        continue;
      }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        const bq = h("blockquote");
        buf.join("\n").split(/\n\s*\n/).forEach((para) => {
          const [txt, eid] = idSuffix(para.replace(/\n/g, " ").trim());
          if (!txt) return;
          const p = h("p");
          fillText(p, txt);
          bq.appendChild(unit(p, nk(eid), "quote", ctx));
        });
        parent.appendChild(bq);
        continue;
      }
      if (LIST_RE.test(line)) { i = listInto(parent, lines, i, nk, ctx); continue; }
      if ((m = line.match(IMG_LINE))) {
        parent.appendChild(figure({ src: m[2], caption: m[1] }, nk(m[3]), ctx, "page"));
        i++;
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && (!buf.length || !startsBlock(lines, i))) buf.push(lines[i++].trim());
      const [txt, eid] = idSuffix(buf.join(" "));
      const p = h("p");
      fillText(p, txt);
      parent.appendChild(unit(p, nk(eid), "paragraph", ctx));
    }
  }
  function listInto(parent, lines, i, nk, ctx) {
    const items = [];
    while (i < lines.length) {
      const l = lines[i], m = l.match(LIST_RE);
      if (m) { items.push({ ind: m[1].replace(/\t/g, "    ").length, ord: /\d/.test(m[2]), text: m[3] }); i++; continue; }
      if (!l.trim()) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && LIST_RE.test(lines[j])) { i = j; continue; }
        break;
      }
      if (/^\s{2,}\S/.test(l) && items.length) { items[items.length - 1].text += " " + l.trim(); i++; continue; }
      break;
    }
    const stack = [];
    for (const it of items) {
      while (stack.length && it.ind < stack[stack.length - 1].ind) stack.pop();
      let cur = stack[stack.length - 1];
      const wantTag = it.ord ? "OL" : "UL";
      if (!cur || it.ind > cur.ind || cur.el.tagName !== wantTag) {
        const list = h(wantTag.toLowerCase());
        if (cur && it.ind > cur.ind && cur.li) cur.li.appendChild(list);
        else if (cur && cur.el.tagName !== wantTag && it.ind === cur.ind) { cur.el.after(list); stack.pop(); }
        else parent.appendChild(list);
        cur = { ind: it.ind, el: list, li: null };
        stack.push(cur);
      }
      let [txt, eid] = idSuffix(it.text);
      const li = h("li");
      const task = txt.match(/^\[( |x|X)\]\s+(.*)$/);
      if (task) {
        li.classList.add("task");
        if (task[1] !== " ") li.classList.add("task-done");
        txt = task[2];
      }
      fillText(li, txt);
      if (task) li.insertAdjacentHTML("afterbegin", glyph(task[1] === " " ? "todo" : "done"));
      cur.el.appendChild(unit(li, nk(eid), "item", ctx));
      cur.li = li;
    }
    return i;
  }
  function tableEl(head, rows, nk, ctx, caption) {
    const wrap = h("div", "tbl-wrap");
    const tb = h("table", "tbl");
    if (head && head.length) tb.innerHTML = `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}<th></th></tr></thead>`;
    const body = h("tbody");
    rows.forEach((r) => {
      const tr = h("tr", r.tone ? `t-${r.tone}` : "");
      (r.cells || []).forEach((c, ci) => {
        const td = h("td", "", inline(c));
        if (ci === 0 && r.status && STATUS[r.status]) td.insertAdjacentHTML("afterbegin", glyph(r.status) + " ");
        tr.appendChild(td);
      });
      const tc = h("td", "tools-cell");
      tr.appendChild(tc);
      body.appendChild(unit(tr, nk(r.id), "row", ctx, { toolsHost: tc }));
    });
    tb.appendChild(body);
    if (caption) tb.insertAdjacentHTML("beforeend", `<caption>${inline(caption)}</caption>`);
    wrap.appendChild(tb);
    return wrap;
  }
  function codeUnit(code, lang, caption, key, ctx, wrap = true) {
    const f = h("figure", `code${wrap ? "" : " nowrap"}`);
    const lines = String(code ?? "").split("\n");
    const body = lang === "diff"
      ? lines.map((l) => { const c = /^\+(?!\+\+)/.test(l) ? "add" : /^-(?!--)/.test(l) ? "del" : /^@@/.test(l) ? "hunk" : ""; return c ? `<span class="${c}">${esc(l)}</span>` : esc(l); }).join("\n")
      : esc(code);
    f.innerHTML = `<pre><code>${body}</code></pre>${lang ? `<span class="code-lang">${esc(lang)}</span>` : ""}${caption ? `<figcaption>${inline(caption)}</figcaption>` : ""}`;
    return unit(f, key, "code", ctx);
  }
  function figure(img, key, ctx, group, inside) {
    const f = h("figure", "fig");
    const cap = img.caption || img.alt || "";
    f.innerHTML = `<img src="${esc(imgUrl(img.src))}" alt="${esc(plainMd(cap))}" data-cap="${esc(plainMd(cap))}" data-lb="${esc(group)}" data-src="${esc(img.src)}" loading="lazy"${img.width ? ` style="max-width:${esc(String(img.width))}${/^\d+$/.test(String(img.width)) ? "px" : ""}"` : ""}>${cap ? `<figcaption>${inline(cap)}</figcaption>` : ""}`;
    return unit(f, key, "image", ctx, { src: img.src, inside });
  }

  // ---------- block renderers ----------
  const R = {
    md(b, key, ctx) { const d = h("div", "blk md"); mdInto(d, b.md ?? b.text ?? "", key, ctx); return d; },
    section(b, key, ctx) {
      const collapsible = b.collapsible || b.collapsed != null;
      const isCollapsed = collapsible && store.get(`col:${key}`, !!b.collapsed);
      const sec = h("section", `blk sec${tone(b.tone)}${collapsible ? " collapsible" : ""}${isCollapsed ? " collapsed" : ""}`);
      sec.id = `s-${key}`;
      const title = b.title || "";
      const head = h("div", "sec-head",
        `${b.kicker ? `<div class="sec-kicker">${inline(b.kicker)}</div>` : ""}<h2 class="sec-title"${collapsible ? ` title="${esc(t("collapse"))}"` : ""}>${inline(title)}${(b.badges || []).map((x) => " " + badge(x)).join("")}</h2>${b.note ? `<div class="sec-note">${inline(b.note)}</div>` : ""}`);
      if (title) $(".sec-title", head).dataset.toc = "1";
      const inner = { ...ctx, where: [...ctx.where, plainMd(title)].filter(Boolean), heading: null };
      sec.appendChild(unit(head, key, "section", ctx, { where: whereOf(ctx, false) }));
      const body = h("div", "sec-body");
      if (b.md) { const d = h("div", "md"); mdInto(d, b.md, key, inner); body.appendChild(d); }
      (b.blocks || []).forEach((c, i) => { const el = block(c, `${key}.b${i + 1}`, inner); if (el) body.appendChild(el); });
      sec.appendChild(body);
      return sec;
    },
    callout(b, key, ctx) {
      const d = h("div", `blk callout${tone(b.tone || "info")}`);
      if (b.title) d.appendChild(h("div", "callout-title", inline(b.title)));
      const m = h("div", "md");
      mdInto(m, b.md ?? b.text ?? "", key, ctx);
      d.appendChild(m);
      return unit(d, key, "callout", ctx);
    },
    aside(b, key, ctx) {
      const d = h("div", "blk aside-b");
      if (b.title) d.appendChild(h("div", "callout-title", inline(b.title)));
      const m = h("div", "md");
      mdInto(m, b.md ?? b.text ?? "", key, ctx);
      d.appendChild(m);
      return unit(d, key, "aside", ctx);
    },
    quote(b, key, ctx) {
      const f = h("figure", `blk quote${b.small === "original" ? " orig-small" : ""}`);
      const meta = [b.who, b.where, b.when].filter(Boolean).map(esc).join(" · ");
      if (meta) f.appendChild(h("div", "quote-meta", b.link ? `<a href="${esc(linkUrl(b.link))}" target="_blank" rel="noopener">${meta}</a>` : meta));
      const q = h("div", "quote-text");
      fillText(q, b.text || "");
      f.appendChild(q);
      if (b.translation) f.appendChild(h("div", "quote-tr", inline(b.translation)));
      return unit(f, key, "quote", ctx);
    },
    list(b, key, ctx) {
      const box = h("div", "blk");
      if (b.title) box.appendChild(h("div", "callout-title", inline(b.title)));
      box.appendChild(vlist(b.items || [], key, ctx));
      return box;
    },
    kv(b, key, ctx) {
      const d = h("div", "blk kv");
      if (b.kWidth) d.style.setProperty("--kw", b.kWidth);
      (b.rows || []).forEach((r, i) => {
        const row = h("div", `kv-row${tone(r.tone)}`, `<div class="kv-k">${inline(r.k)}</div><div class="kv-v">${inline(r.v)}</div>`);
        d.appendChild(unit(row, r.id || `${key}.${i + 1}`, "row", ctx));
      });
      return d;
    },
    table(b, key, ctx) {
      let n = 0;
      const rows = (b.rows || []).map((r) => (Array.isArray(r) ? { cells: r } : r));
      const d = h("div", "blk");
      d.appendChild(tableEl(b.columns || [], rows, (id) => id || `${key}.${++n}`, ctx, b.caption));
      return d;
    },
    code(b, key, ctx) { return codeUnit(b.code || "", b.lang || "", b.caption || "", key, ctx, b.wrap !== false); },
    image(b, key, ctx) { const f = figure(b, key, ctx, b.group || "page"); f.classList.add("blk"); return f; },
    gallery(b, key, ctx) {
      const d = h("div", "blk gal");
      if (b.cols) d.style.setProperty("--cols", b.cols);
      if (b.height) d.style.setProperty("--th", `${b.height}px`);
      (b.images || []).forEach((img, i) => d.appendChild(figure(typeof img === "string" ? { src: img } : img, (img && img.id) || `${key}.${i + 1}`, ctx, key, true)));
      return d;
    },
    compare(b, key, ctx) {
      const items = b.items || [b.left, b.right].filter(Boolean);
      const d = h("div", "blk cmp");
      const allImg = items.every((it) => it.src);
      const modes = allImg ? ["side", "overlay", "flip", "diff"] : ["side"];
      let mode = store.get(`cmp:${key}`, b.mode || "side");
      if (!modes.includes(mode)) mode = "side";
      const bar = h("div", "cmp-bar");
      if (modes.length > 1) {
        const seg = h("span", "seg", modes.map((m) => `<button type="button" data-mode="${m}" aria-pressed="false">${esc(t(m))}</button>`).join(""));
        bar.appendChild(seg);
        bar.insertAdjacentHTML("beforeend", `<input type="range" min="0" max="100" value="50" title="${esc(t("overlay"))}"><span class="seg flip-hint"><button type="button" data-flip="1">${esc(t("flipKey"))}</button></span>`);
      }
      if (b.title) bar.insertAdjacentHTML("afterbegin", `<span class="callout-title">${inline(b.title)}</span>`);
      d.appendChild(bar);
      const panes = h("div", "cmp-panes");
      items.forEach((it, i) => {
        const p = h("div", `cmp-pane${i === 0 ? " front" : ""}`);
        p.innerHTML = `<div class="cmp-label">${inline(it.label || String.fromCharCode(65 + i))}</div>` +
          (it.src ? `<img src="${esc(imgUrl(it.src))}" alt="${esc(plainMd(it.label || ""))}" data-cap="${esc(plainMd(it.label || ""))}" data-lb="${esc(key)}" data-src="${esc(it.src)}">` : `<div class="md">${mdSimple(it.md || "")}</div>`);
        panes.appendChild(p);
      });
      d.appendChild(panes);
      if (b.caption) d.appendChild(h("figcaption", "", inline(b.caption)));
      const setMode = (m) => {
        d.dataset.mode = m;
        $$(".seg button", bar).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.mode === m)));
        const r = $("input[type=range]", bar); if (r) r.hidden = m !== "overlay";
        const fh = $(".flip-hint", bar); if (fh) fh.hidden = m !== "flip";
        store.set(`cmp:${key}`, m);
      };
      const flipNext = () => {
        const ps = $$(".cmp-pane", panes), cur = ps.findIndex((p) => p.classList.contains("front"));
        ps.forEach((p, j) => p.classList.toggle("front", j === (cur + 1) % ps.length));
      };
      bar.addEventListener("click", (e) => {
        const m = e.target.closest("[data-mode]");
        if (m) { setMode(m.dataset.mode); d.focus(); }
        if (e.target.closest("[data-flip]")) { flipNext(); d.focus(); }
      });
      bar.addEventListener("input", (e) => { if (e.target.type === "range") d.style.setProperty("--ov", e.target.value / 100); });
      d.tabIndex = 0;
      d.addEventListener("keydown", (e) => {
        if (e.target !== d && !e.target.closest(".cmp-bar")) return;
        if (e.key === " " && d.dataset.mode === "flip") { e.preventDefault(); flipNext(); }
      });
      setMode(mode);
      return unit(d, key, "compare", ctx, { src: items.map((x) => x.src).filter(Boolean).join(" | ") || undefined });
    },
    progress(b, key, ctx) {
      const box = h("div", "blk");
      (b.bars || [b]).forEach((p, i) => {
        const max = p.max || 100, v = Math.max(0, Math.min(max, p.value || 0));
        const d = h("div", `prog${tone(p.tone)}`,
          `<div class="prog-head"><span>${inline(p.label || "")}</span><span>${esc(p.caption || Math.round((v / max) * 100) + "%")}</span></div><div class="prog-bar"><span style="width:${(v / max) * 100}%"></span></div>${p.md ? `<div class="cap">${inline(p.md)}</div>` : ""}`);
        box.appendChild(unit(d, p.id || (b.bars ? `${key}.${i + 1}` : key), "progress", ctx));
      });
      return box;
    },
    timeline(b, key, ctx) {
      const box = h("div", "blk tl");
      (b.events || b.items || []).forEach((ev, i) => {
        const st = ev.status && STATUS[ev.status] ? ev.status : "";
        const row = h("div", `tl-ev${st ? " st-" + st : ""}${tone(ev.tone)}`);
        row.innerHTML = `<div class="tl-when">${esc(ev.when || "")}</div><div class="tl-dot"></div><div class="tl-body">${ev.title ? `<div class="tl-title">${inline(ev.title)}${st ? " " + badge(`${st}:${stLabel(st)}`) : ""}</div>` : ""}${ev.md ? `<div class="md">${mdSimple(ev.md)}</div>` : ""}</div>`;
        box.appendChild(unit(row, ev.id || `${key}.${i + 1}`, "event", ctx, { inside: true }));
      });
      return box;
    },
    cards(b, key, ctx) {
      const d = h("div", "blk cards");
      if (b.cols) d.style.setProperty("--cols", b.cols);
      (b.cards || b.items || []).forEach((c, i) => {
        const st = c.status && STATUS[c.status] ? c.status : "";
        const card = h("div", `card${tone(c.tone)}`);
        card.innerHTML = `${c.image ? `<img class="card-img" src="${esc(imgUrl(c.image))}" alt="" data-lb="${esc(key)}" data-cap="${esc(plainMd(c.title || ""))}" data-src="${esc(c.image)}">` : ""}` +
          `<div class="card-title">${st ? glyph(st) : ""}${inline(c.title || "")}${(c.badges || []).map((x) => " " + badge(x)).join("")}</div>` +
          `${c.md ? `<div class="md">${mdSimple(c.md)}</div>` : ""}${c.meta ? `<div class="card-meta">${inline(c.meta)}</div>` : ""}`;
        d.appendChild(unit(card, c.id || `${key}.${i + 1}`, "card", ctx, { inside: true, src: c.image }));
      });
      return d;
    },
    stats(b, key, ctx) {
      const d = h("div", "blk stats");
      (b.stats || b.items || []).forEach((s, i) => {
        const el = h("div", `stat${tone(s.tone)}`,
          `<div class="stat-label">${inline(s.label || "")}</div><div class="stat-value">${inline(String(s.value ?? ""))}</div>${s.delta ? `<div class="stat-delta">${inline(s.delta)}</div>` : ""}${s.note ? `<div class="stat-note">${inline(s.note)}</div>` : ""}`);
        d.appendChild(unit(el, s.id || `${key}.${i + 1}`, "stat", ctx, { inside: true }));
      });
      return d;
    },
    columns(b, key, ctx) {
      const d = h("div", "blk cols");
      d.style.setProperty("--n", (b.columns || []).length || 2);
      (b.columns || []).forEach((col, c) => {
        const cell = h("div", "sec-body");
        (col || []).forEach((x, i) => { const el = block(x, `${key}.c${c + 1}.${i + 1}`, ctx); if (el) cell.appendChild(el); });
        d.appendChild(cell);
      });
      return d;
    },
    toc(b) { const n = h("nav", "blk toc"); n.dataset.depth = b.depth || 3; n.dataset.title = b.title ?? t("toc"); return n; },
    footnotes(b) { const n = h("div", "blk fns"); n.dataset.title = b.title ?? t("fns"); return n; },
    html(b, key, ctx) {
      const d = h("div", "blk html-b");
      if (b.sandbox) {
        // scripts allowed, but in an opaque origin: the frame cannot reach this server's API
        const f = h("iframe");
        f.setAttribute("sandbox", "allow-scripts");
        f.srcdoc = b.html || "";
        f.style.height = `${b.height || 360}px`;
        d.appendChild(f);
      } else {
        d.innerHTML = sanitize(b.html || "");
      }
      if (b.caption) d.appendChild(h("figcaption", "", inline(b.caption)));
      return unit(d, key, "diagram", ctx);
    },
    audio(b, key, ctx) {
      const d = h("figure", "blk media");
      d.innerHTML = `${b.title ? `<div class="callout-title">${inline(b.title)}</div>` : ""}<audio controls preload="metadata" src="${esc(linkUrl(b.src))}"></audio>${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ""}${b.md ? `<div class="md">${mdSimple(b.md)}</div>` : ""}`;
      return unit(d, key, "audio", ctx, { src: b.src });
    },
    video(b, key, ctx) {
      const d = h("figure", "blk media");
      d.innerHTML = `<video controls preload="metadata" src="${esc(linkUrl(b.src))}"${b.poster ? ` poster="${esc(imgUrl(b.poster))}"` : ""}></video>${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ""}`;
      return unit(d, key, "video", ctx, { src: b.src });
    },
    divider() { return h("hr", "divider"); },

    // a secret goes from this field straight into a file by the service; the session only hears that it was written
    secret(b, key, ctx) {
      const d = h("div", "blk widget w-secret");
      const fmt = b.format || "env";
      const mask = "••••••";
      const target = fmt === "env" ? `${b.export ? "export " : ""}${b.key}=${mask}`
        : fmt === "json" ? `${b.key} = "${mask}"`
          : fmt === "line" ? String(b.template || "").replace("{key}", b.key || "").replace("{value}", mask)
            : t("wFileWhole");
      const last = ((S.widgets || {}).secrets || {})[key];
      let status = "";
      if (last) status = last.action === "refused" || last.action === "failed"
        ? `<span class="w-bad">${esc(t("wSecretFail", { e: last.error || last.action }))}</span>`
        : `<span class="w-ok">✓ ${esc(t("wSecretDone", { at: (last.at || "").slice(11, 16), a: t("wAct_" + last.action) || last.action, n: last.length || "?", id: last.id }))}</span>`;
      const multi = fmt === "file";
      d.innerHTML = `<div class="w-head"><span class="w-ico">🔑</span><span class="w-title">${inline(b.title || t("wSecretTitle"))}</span></div>` +
        (b.md ? `<div class="md w-md">${mdSimple(b.md)}</div>` : "") +
        `<div class="w-kv"><span>${esc(t("wFile"))}</span><code>${esc(b.path || "?")}</code><span>${esc(t("wWrites"))}</span><code>${esc(target)}</code></div>` +
        `<div class="w-row">${multi ? `<textarea class="w-in w-in-multi" rows="3" spellcheck="false" autocomplete="off"></textarea>` : `<input class="w-in" type="password" autocomplete="off" spellcheck="false" data-lpignore="true" data-1p-ignore>`}` +
        `${multi ? "" : `<button type="button" class="w-eye" title="${esc(t("wShow"))}">👁</button>`}<button type="button" class="btn btn-primary w-go">${esc(t("wSecretGo"))}</button></div>` +
        `<div class="w-status">${status}</div><div class="cap w-note">${esc(t("wSecretNote"))}</div>`;
      const inp = $(".w-in", d);
      inp.placeholder = t("wSecretPh");
      if (SECRET_DRAFT.has(key)) inp.value = SECRET_DRAFT.get(key);
      inp.addEventListener("input", () => { if (inp.value) SECRET_DRAFT.set(key, inp.value); else SECRET_DRAFT.delete(key); });
      const eye = $(".w-eye", d);
      if (eye) eye.addEventListener("click", () => { inp.type = inp.type === "password" ? "text" : "password"; });
      const go = async () => {
        const value = inp.value.trim();
        if (!value) return;
        const btn = $(".w-go", d);
        btn.disabled = true;
        try {
          const res = await post({ kind: "secret", block: key, value, sig: pick(b, ["path", "format", "key", "template", "export", "create"]) });
          inp.value = ""; SECRET_DRAFT.delete(key);
          toast(res.delivered ? t("wSecretSent", { s: res.session }) : t("wSecretSaved"), null, null, res.delivered ? "" : "warn");
          await refresh(true);
        } catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
        btn.disabled = false;
      };
      $(".w-go", d).addEventListener("click", go);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !multi) { e.preventDefault(); go(); } });
      return unit(d, key, "secret", ctx);
    },

    // a command the user reads in a dialog and runs; the output streams in, the session gets the result
    command(b, key, ctx) {
      const d = h("div", "blk widget w-cmd");
      const run = ((S.widgets || {}).runs || {})[key];
      let status = "";
      if (run) status = run.running ? `<span class="w-run">● ${esc(t("wRunning", { at: (run.started || "").slice(11, 16) }))}</span> <button type="button" class="linkbtn w-stop">${esc(t("wStop"))}</button>`
        : `<span class="${run.exit === 0 ? "w-ok" : "w-bad"}">${esc(t("wRunDone", { at: (run.ended || "").slice(11, 16), code: run.exit, s: run.seconds }))}${run.stopped ? " · " + esc(run.stopped) : ""}</span>`;
      d.innerHTML = `<div class="w-head"><span class="w-ico">▶</span><span class="w-title">${inline(b.title || t("wCmdTitle"))}</span></div>` +
        (b.md ? `<div class="md w-md">${mdSimple(b.md)}</div>` : "") +
        `<div class="w-cwd">${esc(t("wIn"))} <code>${esc(b.cwd || "?")}</code></div><pre class="w-code"><code>${esc(b.command || "")}</code></pre>` +
        `<div class="w-row"><button type="button" class="btn btn-primary w-go"${run && run.running ? " disabled" : ""}>${esc(t(run ? "wRunAgain" : "wRun"))}</button><span class="w-status">${status}</span></div>` +
        (run && run.tail != null ? `<pre class="w-out">${esc(run.tail || t("wNoOutput"))}</pre>` : "");
      const out = $(".w-out", d);
      if (out) requestAnimationFrame(() => { out.scrollTop = out.scrollHeight; });
      $(".w-go", d).addEventListener("click", () => confirmRun(b, key));
      const stop = $(".w-stop", d);
      if (stop) stop.addEventListener("click", async () => {
        try { await post({ kind: "run-stop", block: key }); } catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
      });
      return unit(d, key, "command", ctx);
    },
  };
  R.text = R.md; R.story = R.md;
  const SECRET_DRAFT = new Map();  // typed secrets survive re-renders in memory only: never in storage
  const pick = (o, ks) => Object.fromEntries(ks.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  function confirmRun(b, key) {
    const m = h("div", "w-modal");
    m.innerHTML = `<div class="w-dlg" role="dialog" aria-modal="true"><div class="w-dlg-title">${esc(t("wConfirm"))}</div>` +
      `<div class="w-dlg-k">${esc(t("wFolder"))}</div><pre class="w-code"><code>${esc(b.cwd || "")}</code></pre>` +
      `<div class="w-dlg-k">${esc(t("wCommand"))}</div><pre class="w-code"><code>${esc(b.command || "")}</code></pre>` +
      (b.md ? `<div class="w-dlg-k">${esc(t("wWhat"))}</div><div class="md">${mdSimple(b.md)}</div>` : "") +
      (b.expect ? `<div class="w-dlg-k">${esc(t("wExpect"))}</div><div class="md">${mdSimple(b.expect)}</div>` : "") +
      `<div class="cap">${esc(t("wTimeout", { s: b.timeout || 600 }))}${b.report === "status" ? " · " + esc(t("wReportStatus")) : ""}</div>` +
      `<div class="w-dlg-btns"><button type="button" class="btn w-cancel">${esc(t("wCancel"))}</button><button type="button" class="btn btn-primary w-ok-btn">${esc(t("wRunOk"))}</button></div></div>`;
    const close = () => { m.remove(); document.removeEventListener("keydown", onKey, true); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    m.addEventListener("click", (e) => { if (e.target === m) close(); });
    $(".w-cancel", m).addEventListener("click", close);
    $(".w-ok-btn", m).addEventListener("click", async () => {
      close();
      try { await post({ kind: "run", block: key, sig: pick(b, ["cwd", "command", "timeout"]) }); await refresh(true); }
      catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
    });
    document.body.appendChild(m);
    $(".w-cancel", m).focus();
  }

  function vlist(items, key, ctx) {
    const ul = h("ul", "vlist");
    items.forEach((it, i) => {
      if (typeof it === "string") it = { md: it };
      const st = it.status && STATUS[it.status] ? it.status : "";
      const li = h("li", `vi${st ? " st-" + st : ""}${tone(it.tone)}`);
      li.innerHTML = `<span class="vi-g">${st ? glyph(st) : `<span class="g">·</span>`}</span>`;
      const body = h("div", "vi-body");
      const md = h("div", "md");
      const p = h("div");
      fillText(p, it.md || it.text || it.title || "");
      md.appendChild(p);
      body.appendChild(md);
      const meta = [...(it.badges || []).map(badge)];
      if (st && it.showStatus) meta.unshift(badge(`${st}:${stLabel(st)}`));
      if (it.meta) meta.push(`<span>${inline(it.meta)}</span>`);
      if (meta.length) body.appendChild(h("div", "vi-meta", meta.join(" ")));
      li.appendChild(body);
      const k = it.id || `${key}.${i + 1}`;
      unit(li, k, "item", ctx);
      if (it.items && it.items.length) li.appendChild(vlist(it.items, k, ctx));
      ul.appendChild(li);
    });
    return ul;
  }

  function sanitize(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    tpl.content.querySelectorAll("script, iframe, object, embed, link, meta, base, form").forEach((x) => x.remove());
    tpl.content.querySelectorAll("*").forEach((el) => {
      [...el.attributes].forEach((a) => {
        if (/^on/i.test(a.name) || (/^(href|src|xlink:href|action|formaction)$/i.test(a.name) && /^\s*(javascript|data:text)/i.test(a.value))) el.removeAttribute(a.name);
      });
    });
    const d = document.createElement("div");
    d.appendChild(tpl.content);
    return d.innerHTML;
  }

  function block(b, key, ctx) {
    if (!b || typeof b !== "object" || !b.type) return null;
    const fn = R[b.type];
    if (!fn) return h("div", "cap", `unknown block ${esc(b.type)}`);
    try { return fn(b, b.id || key, ctx); } catch (e) { console.error(e); return h("div", "cap", `block ${esc(b.type)}: ${esc(e.message)}`); }
  }

  // ---------- render ----------
  function renderArea(el, blocks, area) {
    el.innerHTML = "";
    const side = area === "left" ? t("leftSide") : area === "right" ? t("rightSide") : "";
    const ctx = { area, side, where: [], heading: null };
    (blocks || []).forEach((b, i) => { const n = block(b, `${area}.${i + 1}`, ctx); if (n) el.appendChild(n); });
  }

  function render() {
    const page = S.page || {};
    setLang(page.lang || "en");
    FN = [];
    UNITS = new Map();
    const kicker = $("#kicker"), sub = $("#subtitle");
    kicker.innerHTML = page.kicker ? inline(page.kicker) : "";
    $("#title").innerHTML = inline(page.title || PAGE);
    sub.innerHTML = page.subtitle ? mdSimple(page.subtitle) : "";
    $("#badges").innerHTML = (page.badges || []).map(badge).join("");
    $("#meta").innerHTML = [page.meta ? inline(page.meta) : "", page.updated ? esc(t("updated", { t: page.updated })) : ""].filter(Boolean).join(" · ");
    document.title = plainMd(page.short || page.title || PAGE);
    favicon(page);
    if (!S.page) {
      $("#main").innerHTML = `<div class="empty">${esc(S.page_error || t("noPage"))}</div>`;
      $("#left").innerHTML = ""; $("#right").innerHTML = "";
    } else {
      renderArea($("#left"), page.left, "left");
      renderArea($("#main"), page.main, "main");
      renderArea($("#right"), page.right, "right");
      if (S.page_error) $("#main").insertAdjacentHTML("afterbegin", `<div class="callout t-risk">${esc(S.page_error)}</div>`);
    }
    fillFootnotes();
    fillTocs();
    const lay = $("#layout");
    const hasL = $("#left").children.length > 0, hasR = $("#right").children.length > 0;
    lay.classList.toggle("has-left", hasL);
    lay.classList.toggle("has-right", hasR);
    const maxw = page.width === "wide" ? 1640 : page.width === "narrow" ? 760 : hasL && hasR ? 1440 : hasL || hasR ? 1180 : 900;
    document.documentElement.style.setProperty("--maxw", `${maxw}px`);
    sideToggles(hasL, hasR);
    renderAnnotations();
    renderMarkers();
    renderVerdicts();
    syncOverlays();
    renderQueue();
    syncAttach();
    renderThread();
    renderStatus();
    detectChanges();
    if (!rendered && location.hash) goHash();
    rendered = true;
  }

  // ---------- collapsible sidebars: the main column takes their width ----------
  function sideToggles(hasL, hasR) {
    const lay = $("#layout");
    [["left", hasL, "‹", "›"], ["right", hasR, "›", "‹"]].forEach(([side, has, close, open]) => {
      const aside = $(`#${side}`);
      const collapsed = has && store.get(`side:${side}`, false);
      lay.classList.toggle(`${side}-collapsed`, collapsed);
      aside.classList.toggle("collapsed", collapsed);
      if (!has) return;
      const b = h("button", "side-tog", collapsed ? open : close);
      b.type = "button";
      b.title = collapsed ? t("sideOpen") : t("sideClose");
      b.addEventListener("click", () => { store.set(`side:${side}`, !collapsed); render(); });
      aside.prepend(b);
    });
  }

  // ---------- ✓ / ✕ verdicts on elements ----------
  // A click marks the element at once, in the DOM; the request is saved in the background and
  // waits for the next message to the session. Local marks overlay the server log until it has them.
  const localV = new Map(); // key -> {v, id}
  function verdicts() {
    const v = new Map();
    const seen = new Set();
    for (const r of S.log || []) if (r.kind === "verdict") { seen.add(r.id); if (r.verdict === "clear") v.delete(r.anchor); else v.set(r.anchor, r.verdict); }
    localV.forEach((l, key) => {
      if (l.id && seen.has(l.id)) { localV.delete(key); return; }
      if (l.v === "clear") v.delete(key); else v.set(key, l.v);
    });
    return v;
  }
  function applyVerdict(el, v) {
    el.classList.remove("vd-ok", "vd-no");
    $$(".vd", el).forEach((g) => { if (g.closest(".u") === el) g.remove(); });
    if (!v) return;
    el.classList.add(v === "accept" ? "vd-ok" : "vd-no");
    // the user's verdict sits right after the text; the left side belongs to statuses the agent sets
    const textual = /^(P|H2|H3|H4|LI|BLOCKQUOTE)$/.test(el.tagName) || el.classList.contains("vi") || el.classList.contains("kv-row");
    const g = h("span", `vd ${textual || el.tagName === "TR" ? "vd-r" : "vd-corner"}`, v === "accept" ? "✓" : "✕");
    g.title = v === "accept" ? t("accepted") : t("rejected");
    if (el.tagName === "TR") { const cells = [...el.children].filter((c) => !c.classList.contains("tools-cell")); cells[cells.length - 1].appendChild(g); }
    else if (el.classList.contains("vi")) ($(".vi-body .md > div", el) || el).appendChild(g);
    else if (el.classList.contains("kv-row")) ($(".kv-v", el) || el).appendChild(g);
    else if (el.tagName === "LI") { const sub = $(":scope > ul, :scope > ol, :scope > .anno, :scope > .tools", el); el.insertBefore(g, sub); }
    else if (textual) el.insertBefore(g, $(":scope > .tools", el));
    else el.appendChild(g);
  }
  function syncVerdictButtons(v = verdicts()) {
    $$(".tools button[data-act=accept], .tools button[data-act=reject]").forEach((b) => {
      const u = b.closest(".u");
      b.classList.toggle("on", !!u && v.get(u.dataset.key) === b.dataset.act);
    });
  }
  function renderVerdicts() {
    const v = verdicts();
    v.forEach((val, key) => { const el = UNITS.get(key); if (el) applyVerdict(el, val); });
    syncVerdictButtons(v);
  }
  function setVerdict(el, v) {
    const key = el.dataset.key;
    const next = verdicts().get(key) === v ? "clear" : v;
    const l = { v: next, id: null };
    localV.set(key, l);
    applyVerdict(el, next === "clear" ? null : next);
    syncVerdictButtons();
    renderQueue();
    post({ kind: "verdict", verdict: next, anchor: key, text: clip(plain(el), 600), where: el.dataset.where || "" })
      .then((res) => { if (localV.get(key) === l) l.id = res.id; })
      .catch((e) => {
        if (localV.get(key) === l) { localV.delete(key); applyVerdict(el, verdicts().get(key) || null); syncVerdictButtons(); renderQueue(); }
        toast(t("error", { e: e.message }), null, null, "warn");
      });
  }

  // tab icon: a square in the page colour (`color` in page.json, or a stable hue from the page id) with the first letter
  let iconKey = "";
  function favicon(page) {
    const color = page.color || `hsl(${(hash(PAGE) >>> 0) % 360}, 55%, 42%)`;
    const letter = (page.icon || plainMd(page.short || page.title || PAGE).trim()[0] || "v").slice(0, 2);
    const k = `${color}|${letter}`;
    if (k === iconKey) return;
    iconKey = k;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="${esc(color)}"/>` +
      `<text x="32" y="45" font-family="system-ui,sans-serif" font-size="${letter.length > 1 ? 30 : 40}" font-weight="700" text-anchor="middle" fill="#fff">${esc(letter.toUpperCase())}</text></svg>`;
    let link = document.querySelector("link[rel=icon]");
    if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
    link.type = "image/svg+xml";
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  function fillFootnotes() {
    let boxes = $$(".fns");
    if (FN.length && !boxes.length) {
      const b = R.footnotes({});
      $("#right").appendChild(b);
      boxes = [b];
    }
    const notes = [...FN];
    boxes.forEach((box, bi) => {
      if (!notes.length) { box.remove(); return; }
      box.innerHTML = `<div class="fns-title">${esc(box.dataset.title)}</div>`;
      const ol = h("ol");
      notes.forEach((f, i) => {
        const li = h("li", "fn", inline(f));
        if (bi === 0) li.id = `fn-${i + 1}`;
        ol.appendChild(unit(li, `fn.${i + 1}`, "footnote", { side: "", where: [], heading: null }, { where: t("fns") }));
      });
      box.appendChild(ol);
    });
  }

  function fillTocs() {
    $$(".toc").forEach((nav) => {
      const depth = +nav.dataset.depth || 3;
      const hs = $$("#main [data-toc]").filter((x) => +x.dataset.toc <= depth);
      if (!hs.length) { nav.remove(); return; }
      const min = Math.min(...hs.map((x) => +x.dataset.toc));
      nav.innerHTML = nav.dataset.title ? `<div class="toc-title">${esc(nav.dataset.title)}</div>` : "";
      hs.forEach((x, i) => {
        if (!x.id) x.id = `h-${i + 1}`;
        const a = h("a", `l${+x.dataset.toc - min + 1}`);
        a.href = `#${x.id}`;
        a.textContent = plain(x) || x.textContent;
        a.dataset.for = x.id;
        nav.appendChild(a);
      });
    });
    spy();
  }
  function spy() {
    const links = $$(".toc a");
    if (!links.length) return;
    let cur = null;
    for (const a of links) { const el = document.getElementById(a.dataset.for); if (el && el.getBoundingClientRect().top < 140) cur = a; }
    links.forEach((a) => a.classList.toggle("on", a === (cur || links[0])));
  }

  // ---------- annotations ----------
  function threads() {
    const log = S.log || [];
    const byId = new Map(log.map((r) => [r.id, r]));
    const T = new Map();
    const add = (a, r) => { if (!T.has(a)) T.set(a, []); const arr = T.get(a); if (!arr.includes(r)) arr.push(r); };
    for (const r of log) {
      if (!r.anchor || (r.kind !== "ask" && r.kind !== "note")) continue;
      add(r.anchor, r);
      if (r.kind === "note") [].concat(r.to || []).forEach((id) => { const q = byId.get(id); if (q && q.role === "user") add(r.anchor, q); });
    }
    T.forEach((arr) => arr.sort((a, b) => num(a.id) - num(b.id)));
    return T;
  }
  function placeAnno(el, box) {
    if (el.tagName === "TR") {
      const tr = h("tr", "anno-row");
      const td = h("td");
      td.colSpan = el.children.length;
      td.appendChild(box);
      tr.appendChild(td);
      el.after(tr);
    } else if (el.tagName === "LI") {
      const sub = $(":scope > ul, :scope > ol, :scope > .vlist", el);
      if (sub) el.insertBefore(box, sub); else el.appendChild(box);
    } else if (el.dataset.anno === "inside") el.appendChild(box);
    else el.after(box);
  }
  function annoBox(anchor, recs) {
    const answered = new Set(S.answered || []);
    const box = h("div", "anno");
    box.dataset.anchor = anchor;
    if (store.get(`anno:${anchor}`, false)) box.classList.add("collapsed");
    const nAns = recs.filter((r) => r.role === "agent").length;
    const head = h("div", "anno-head", `<span>${esc(t("notes"))} · ${recs.length}</span>`);
    head.title = t("collapse");
    head.addEventListener("click", () => { box.classList.toggle("collapsed"); store.set(`anno:${anchor}`, box.classList.contains("collapsed")); });
    const body = h("div", "anno-body");
    for (const r of recs) {
      if (r.role === "user") {
        const quote = r.scope && r.scope !== "unit" && r.quote ? `<span class="an-quote">«${esc(clip(r.quote, 220))}»</span> ` : "";
        body.appendChild(h("div", "an an-q", `<span class="an-lbl">${esc(t("q"))}</span>${quote}${inline(r.text || "")}`));
      } else {
        const d = h("div", "an an-a", mdSimple(r.text || ""));
        d.dataset.id = r.id;
        body.appendChild(d);
      }
    }
    const lastUser = [...recs].reverse().find((r) => r.role === "user");
    if (lastUser && !answered.has(lastUser.id) && !recs.some((r) => r.role === "agent" && num(r.id) > num(lastUser.id))) {
      body.appendChild(h("div", "an an-wait", esc(t("waiting"))));
    }
    body.appendChild(askBox(anchor, nAns ? t("askPh") : t("askFirstPh")));
    box.appendChild(head);
    box.appendChild(body);
    return box;
  }
  function askBox(anchor, ph) {
    const d = h("div", "anno-ask");
    const ta = h("textarea");
    ta.rows = 1;
    ta.placeholder = ph;
    ta.dataset.anchor = anchor;
    ta.addEventListener("input", () => grow(ta, 200));
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendAsk(ta); }
      if (e.key === "Escape") ta.blur();
    });
    d.appendChild(ta);
    return d;
  }
  function renderAnnotations() {
    const T = threads();
    const orphans = [];
    T.forEach((recs, anchor) => {
      const el = UNITS.get(anchor);
      const box = annoBox(anchor, recs);
      if (el) placeAnno(el, box); else orphans.push(box);
    });
    if (orphans.length) {
      const o = h("div", "orphans", `<div class="orphans-title">${esc(t("orphans"))}</div>`);
      orphans.forEach((b) => {
        const first = (T.get(b.dataset.anchor) || []).find((r) => r.quote);
        if (first) b.insertAdjacentHTML("afterbegin", `<div class="an-quote">«${esc(clip(first.quote, 300))}»</div>`);
        o.appendChild(b);
      });
      $("#main").appendChild(o);
    }
  }
  function openAsk(el, quote, scope) {
    const key = el.dataset.key;
    let box = $$(".anno").find((b) => b.dataset.anchor === key);
    if (!box) {
      box = h("div", "anno new");
      box.dataset.anchor = key;
      if (quote && scope !== "unit") box.appendChild(h("div", "an-quote", `«${esc(clip(quote, 300))}»`));
      box.appendChild(askBox(key, t("askFirstPh")));
      placeAnno(el, box);
    }
    box.classList.remove("collapsed");
    const ta = $("textarea", box);
    ta.dataset.quote = quote || "";
    ta.dataset.scope = scope || "unit";
    ta.focus();
  }

  // ---------- comment markers ----------
  function renderMarkers() {
    const answered = new Set(S.answered || []);
    const per = new Map();
    for (const r of S.log || []) {
      if (r.role !== "user" || r.kind !== "comment") continue;
      for (const a of r.attachments || []) {
        const el = UNITS.get(a.unit || a.key);
        if (!el) continue;
        if (a.scope === "sentence" && a.s) { const sn = $(`.sn[data-s="${a.s}"]`, el); if (sn) sn.classList.add("cm"); }
        if (!per.has(el)) per.set(el, []);
        if (!per.get(el).includes(r)) per.get(el).push(r);
      }
    }
    per.forEach((recs, el) => {
      const done = recs.every((r) => answered.has(r.id));
      const m = h("span", `cmk ${done ? "done" : "wait"}`, recs.length > 1 ? `${recs.length}` : recs[0].id);
      m.title = recs.map((r) => `${t("cmTip", { id: r.id, t: clip(r.text, 140) })} — ${answered.has(r.id) ? t("cmDone") : t("cmWait")}`).join("\n");
      m.dataset.msg = recs[recs.length - 1].id;
      (el.tagName === "TR" ? el.firstElementChild : el).appendChild(m);
    });
  }

  // ---------- attachments ----------
  function toggleAttach(a) {
    if (!att.has(a.key) && a.src && (OVL.get(a.src) || []).length) {
      const el = UNITS.get(a.unit);
      const img = el && (el.matches("img") ? el : $$("img[data-lb]", el).find((x) => srcOf(x) === a.src));
      if (img) { attachWithMarks(a, img, img.dataset.cap); return; }
    }
    if (att.has(a.key)) att.delete(a.key); else att.set(a.key, a);
    saveDraft(); renderChips(); syncAttach(); sendLabel();
  }
  function syncAttach() {
    $$(".att-on, .att-sel").forEach((x) => x.classList.remove("att-on", "att-sel"));
    att.forEach((a) => {
      const el = UNITS.get(a.unit);
      if (!el) return;
      if (a.scope === "unit") el.classList.add("att-on");
      else if (a.scope === "sentence") { const sn = $(`.sn[data-s="${a.s}"]`, el); if (sn) sn.classList.add("att-on"); else el.classList.add("att-sel"); }
      else el.classList.add("att-sel");
    });
    $$(".tools button[data-act=attach]").forEach((b) => {
      const u = b.closest(".u");
      b.title = u && att.has(u.dataset.key) ? t("detach") : t("attach");
    });
  }
  const KIND_MARK = { sentence: "❝", selection: "❝", paragraph: "¶", heading: "§", section: "§", item: "•", row: "≡", image: "▣", code: "</>", card: "▭", quote: "❞", marked: "✎" };
  function renderChips() {
    const c = $("#chips");
    c.innerHTML = "";
    att.forEach((a, key) => {
      const ch = h("span", "achip", `${a.preview ? `<img class="ach-img" src="${esc(a.preview)}" alt="">` : ""}<span class="k">${esc(KIND_MARK[a.kind] || "◇")}</span><span class="x-t">${esc(clip(a.text || a.key, 60))}</span>`);
      ch.title = `${a.where ? a.where + "\n" : ""}${clip(a.text, 400)}\n\n${t("chipTip")}`;
      ch.addEventListener("click", () => reveal(a.unit));
      const x = h("button", "", "✕");
      x.type = "button";
      x.title = t("remove");
      x.addEventListener("click", (e) => { e.stopPropagation(); att.delete(key); saveDraft(); renderChips(); syncAttach(); });
      ch.appendChild(x);
      c.appendChild(ch);
    });
    footH();
  }
  function reveal(key, cls = "flash") {
    const el = UNITS.get(key) || document.getElementById(key);
    if (!el) return false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    return true;
  }

  // ---------- hover: units and sentences ----------
  let hovUnit = null, hovTimer = null;
  function setHover(u) {
    clearTimeout(hovTimer);
    if (u === hovUnit) return;
    if (hovUnit) hovUnit.classList.remove("hov");
    hovUnit = u;
    if (u) u.classList.add("hov");
  }
  document.addEventListener("mouseover", (e) => {
    if (e.target.closest(".foot, .lb, .sntools, .selpill")) return;
    const u = e.target.closest(".u");
    if (u) {
      // moving out to an ancestor (e.g. towards the gutter tools): keep the inner unit a moment
      if (hovUnit && u !== hovUnit && u.contains(hovUnit)) { clearTimeout(hovTimer); hovTimer = setTimeout(() => setHover(u), 350); }
      else setHover(u);
    } else if (hovUnit) { clearTimeout(hovTimer); hovTimer = setTimeout(() => setHover(null), 350); }
    const sn = e.target.closest(".sn");
    if (sn) showSnTools(sn);
    else if (!e.target.closest(".sntools")) hideSnToolsSoon();
  });

  let snCur = null, snTimer = null;
  function showSnTools(sn) {
    clearTimeout(snTimer);
    if (snCur === sn) return;
    if (snCur) snCur.classList.remove("hov");
    snCur = sn;
    sn.classList.add("hov");
    const bar = $("#sntools");
    bar.hidden = false;
    // right after the sentence end, on its last line: covers at most the start of the next sentence
    const rects = sn.getClientRects();
    const r = rects[rects.length - 1];
    const u = sn.closest(".u"), ur = u ? u.getBoundingClientRect() : r;
    const w = bar.offsetWidth, vw = document.documentElement.clientWidth;
    const left = Math.min(r.right + 3, ur.right + 38 - w, vw - w - 8);
    bar.style.left = `${window.scrollX + left}px`;
    bar.style.top = `${window.scrollY + r.top + (r.height - bar.offsetHeight) / 2}px`;
  }
  function hideSnToolsSoon() {
    clearTimeout(snTimer);
    snTimer = setTimeout(() => { if (snCur) snCur.classList.remove("hov"); snCur = null; $("#sntools").hidden = true; }, 300);
  }
  $("#sntools").addEventListener("mouseover", () => clearTimeout(snTimer));
  $("#sntools").addEventListener("mouseleave", hideSnToolsSoon);
  $("#sntools").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !snCur) return;
    const el = snCur.closest(".u");
    const text = plainSn(snCur);
    if (b.dataset.act === "attach") toggleAttach(attachmentOf(el, "sentence", { s: snCur.dataset.s, text }));
    else openAsk(el, text, "sentence");
  });
  function plainSn(sn) { const c = sn.cloneNode(true); c.querySelectorAll(".fnref").forEach((x) => x.remove()); return c.textContent.replace(/\s+/g, " ").trim(); }

  // unit tools
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".tools button");
    if (b) {
      e.preventDefault(); e.stopPropagation();
      const el = b.closest(".u");
      if (b.dataset.act === "accept" || b.dataset.act === "reject") setVerdict(el, b.dataset.act);
      else if (b.dataset.act === "attach") toggleAttach(attachmentOf(el, "unit"));
      else openAsk(el, plain(el), "unit");
      return;
    }
    const mk = e.target.closest(".cmk");
    if (mk) { openThread(mk.dataset.msg); return; }
    const st = e.target.closest(".sec.collapsible > .sec-head .sec-title");
    if (st && !e.target.closest("a, .tools")) {
      const sec = st.closest(".sec");
      sec.classList.toggle("collapsed");
      store.set(`col:${sec.querySelector(":scope > .sec-head").dataset.key}`, sec.classList.contains("collapsed"));
      return;
    }
    const a = e.target.closest("a[href^='#']");
    if (a) {
      const id = decodeURIComponent(a.getAttribute("href").slice(1));
      if (id.startsWith("u=")) { e.preventDefault(); reveal(id.slice(2)); history.replaceState(null, "", `#${id}`); }
      else if (document.getElementById(id)) { e.preventDefault(); document.getElementById(id).scrollIntoView({ block: "start", behavior: "smooth" }); }
    }
  }, true);
  function goHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id.startsWith("u=")) setTimeout(() => reveal(id.slice(2)), 50);
  }
  window.addEventListener("hashchange", goHash);

  // footnote cross-highlight
  document.addEventListener("mouseover", (e) => {
    const r = e.target.closest(".fnref, .fn");
    $$(".fnref.hl, .fn.hl").forEach((x) => x.classList.remove("hl"));
    if (!r) return;
    const n = r.classList.contains("fnref") ? r.dataset.fn : (r.id || "").replace("fn-", "");
    $$(`.fnref[data-fn="${n}"]`).forEach((x) => x.classList.add("hl"));
    const f = document.getElementById(`fn-${n}`);
    if (f) f.classList.add("hl");
  });

  // ---------- selection pill ----------
  let selInfo = null;
  function selectedQuote() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const c = range.commonAncestorContainer, holder = c.nodeType === 1 ? c : c.parentElement;
    if (!holder || !holder.closest("#layout") || holder.closest("textarea, input, .tools")) return null;
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) return null;
    const start = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const el = start.closest(".u") || holder.closest(".u");
    return el ? { rect: range.getBoundingClientRect(), text: text.slice(0, 2000), el } : null;
  }
  function showPill() {
    const pill = $("#selpill");
    selInfo = selectedQuote();
    if (!selInfo) { pill.hidden = true; return; }
    pill.hidden = false;
    const r = selInfo.rect, vw = document.documentElement.clientWidth;
    pill.style.top = `${window.scrollY + r.bottom + 8}px`;
    pill.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + vw - pill.offsetWidth - 8))}px`;
  }
  document.addEventListener("mouseup", (e) => { pointerDown = 0; if (!e.target.closest(".selpill")) setTimeout(showPill, 0); });
  document.addEventListener("mousedown", (e) => { if (!e.target.closest(".selpill")) pointerDown = Date.now(); });
  window.addEventListener("blur", () => { pointerDown = 0; });
  document.addEventListener("keyup", (e) => { if (e.shiftKey) showPill(); if (e.key === "Escape") $("#selpill").hidden = true; });
  $("#selpill").addEventListener("mousedown", (e) => e.preventDefault());
  $("#selpill").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !selInfo) return;
    if (b.dataset.act === "attach") toggleAttach(attachmentOf(selInfo.el, "selection", { text: selInfo.text }));
    else openAsk(selInfo.el, selInfo.text, "selection");
    getSelection().removeAllRanges();
    $("#selpill").hidden = true;
  });

  // ---------- conversation and status ----------
  function anchorLabel(key) {
    const el = UNITS.get(key);
    return clip(el ? plain(el) : key, 50);
  }
  function renderThread() {
    const th = $("#thread");
    const log = (S.log || []).filter((r) => r.kind !== "verdict");
    const answered = new Set(S.answered || []);
    th.innerHTML = log.length ? "" : `<div class="cap">${esc(t("threadEmpty"))}</div>`;
    for (const r of log) {
      const user = r.role === "user";
      const d = h("div", `msg ${user ? "msg-user" : "msg-agent"}`);
      d.dataset.id = r.id;
      const multi = (S.sessions || []).length > 1;
      const bits = [user ? t("you") : multi && r.by ? r.by : t("session"), (r.at || "").slice(11, 16), r.id];
      if (user && multi && (r.to_sessions || []).length) bits.push(`→ ${r.to_sessions.join(", ")}`);
      if (r.to) bits.push(`→ ${[].concat(r.to).join(", ")}`);
      if (user && !["secret", "run"].includes(r.kind)) bits.push(r.delivered === false ? `${t("notDelivered")}${r.reason ? ": " + r.reason : ""}` : answered.has(r.id) ? t("cmDone") : t("cmWait"));
      let where = "";
      if (r.anchor) where = ` · <a data-go="${esc(r.anchor)}">${esc(t("under", { t: anchorLabel(r.anchor) }))}</a>`;
      d.innerHTML = `<div class="msg-meta">${bits.map(esc).join(" · ")}${where}</div>` +
        (r.kind === "resolve" ? `<div class="cap">${esc(t("resolved", { t: [].concat(r.to || []).join(", ") }))}</div>` : mdSimple(r.text || ""));
      if ((r.attachments || []).length) {
        const box = h("div", "msg-att");
        r.attachments.forEach((a) => { const s = h("span", "", `${esc(KIND_MARK[a.kind] || "◇")} ${esc(clip(a.text, 60))}`); s.dataset.go = a.unit || a.key; box.appendChild(s); });
        d.appendChild(box);
      }
      th.appendChild(d);
    }
    if (!th.hidden) th.scrollTop = th.scrollHeight;
  }
  $("#thread").addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) reveal(g.dataset.go); });
  function openThread(id) {
    const th = $("#thread");
    th.hidden = false;
    store.set("thread", true);
    $("#toggle-thread").classList.remove("unread");
    footH();
    const m = id && $(`.msg[data-id="${id}"]`, th);
    if (m) { m.scrollIntoView({ block: "nearest" }); m.classList.remove("flash"); void m.offsetWidth; m.classList.add("flash"); }
    else th.scrollTop = th.scrollHeight;
  }
  function renderStatus(down) {
    const s = $("#st-session");
    if (down) { s.innerHTML = `<span class="dot bad"></span>${esc(t("down"))}`; return; }
    // sessions working on this page: one → its name; several → a choice of who gets the messages
    const ses = S.sessions || [];
    if (TO && TO !== "all" && !ses.some((x) => x.sid === TO)) TO = "";
    const target = TO === "all" ? null : ses.find((x) => x.sid === (TO || S.target_default));
    const ok = TO === "all" ? ses.some((x) => x.alive && x.can_notify) : !!(target && target.alive && target.can_notify);
    const dot = `<span class="dot ${ok ? "ok" : "bad"}"></span>`;
    if (ses.length > 1) {
      const key = JSON.stringify([ses, TO, S.target_default]);
      if (s.dataset.k !== key) {
        s.dataset.k = key;
        const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
        s.innerHTML = `${dot}${esc(t("sesTo"))} <select id="to">${ses.map((x) => opt(x.sid, `${x.name}${x.owner ? " · " + t("sesOwner") : ""}${x.alive ? "" : " · " + t("sesClosed")}`, x.sid === (TO || S.target_default))).join("")}${opt("all", t("sesAll"), TO === "all")}</select>`;
        $("#to", s).addEventListener("change", (e) => { TO = e.target.value === S.target_default ? "" : e.target.value; actKey = ""; s.dataset.k = ""; renderStatus(); refresh(); });
      }
      s.title = t("sesToTip");
    } else if (target && ok) { s.innerHTML = `${dot}${esc(t("sesOk", { s: target.name }))}`; s.title = t("sesOkTip"); s.dataset.k = ""; }
    else { s.innerHTML = `${dot}${esc(target && !target.alive ? t("sesGone", { s: target.name }) : t("sesBad"))}`; s.dataset.k = ""; }
    const answered = new Set(S.answered || []);
    const open = (S.log || []).filter((r) => r.role === "user" && !["verdict", "secret", "run"].includes(r.kind) && !answered.has(r.id)).length;
    const o = $("#st-open");
    o.textContent = open ? t("open", { n: open }) : "";
    o.title = t("openTip");
    $("#st-updated").textContent = S.soft_error ? `⚠ ${S.soft_error}` : `viz · ${PAGE}`;
    const m = S.meta || {};
    const db = $("#done");
    db.textContent = m.done ? t("reopen") : t("done");
    db.title = t("doneTip", { d: m.done_days || 3 });
    const bar = $("#donebar");
    bar.hidden = !m.done;
    document.body.classList.toggle("is-done", !!m.done);
    if (m.done) bar.innerHTML = `${esc(t("doneBar", { when: (m.done || "").slice(0, 16), exp: m.expires || "?" }))} <button type="button" class="linkbtn">${esc(t("reopen"))}</button>`;
  }

  // ---------- change detection ----------
  function detectChanges() {
    const next = new Map();
    UNITS.forEach((el, k) => next.set(k, hash(plain(el))));
    if (hashes.size) {
      let changed = [...UNITS.entries()].filter(([k]) => hashes.get(k) !== next.get(k)).map(([, el]) => el);
      changed = changed.filter((el) => !changed.some((o) => o !== el && el.contains(o)));
      changed.forEach((el) => {
        el.classList.add("chg", "chg-keep");
        el.addEventListener("mouseenter", () => el.classList.remove("chg-keep"), { once: true });
      });
      if (changed.length) {
        changedQueue = changed.map((el) => el.dataset.key);
        toast(t("changed", { n: changed.length }), t("show"), () => { const k = changedQueue.shift(); if (k) { reveal(k, "chg"); changedQueue.push(k); } return true; });
      }
    }
    hashes = next;
    // fresh answers from the session
    const log = S.log || [];
    if (lastLogId != null) {
      for (const r of log.filter((x) => num(x.id) > lastLogId && x.role === "agent")) {
        if (r.kind === "note" && r.anchor) {
          const a = $(`.an-a[data-id="${r.id}"]`);
          if (a) a.classList.add("new");
          toast(t("answerUnder", { t: anchorLabel(r.anchor) }), t("show"), () => { if (a) { a.scrollIntoView({ block: "center", behavior: "smooth" }); } });
        } else if (r.kind === "reply") {
          if ($("#thread").hidden) $("#toggle-thread").classList.add("unread");
          toast(t("reply", { t: clip(r.text, 90) }), t("show"), () => openThread(r.id));
        }
      }
    }
    lastLogId = log.length ? num(log[log.length - 1].id) : 0;
  }

  // ---------- toasts ----------
  function toast(msg, action, fn, cls = "") {
    const box = $("#toasts");
    const d = h("div", `toast ${cls}`, `<span>${esc(msg)}</span>`);
    if (action) {
      const b = h("button", "", esc(action));
      b.type = "button";
      b.addEventListener("click", () => { const keep = fn && fn(); if (!keep) d.remove(); });
      d.appendChild(b);
    }
    box.appendChild(d);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.remove(), action ? 9000 : 4500);
  }

  // ---------- sending ----------
  function saveDraft() { store.set("draft", { text: $("#msg").value, att: [...att.entries()] }); store.set("queue", queue); }
  function loadDraft() {
    const d = store.get("draft", null);
    if (d) { $("#msg").value = d.text || ""; (d.att || []).forEach(([k, v]) => att.set(k, v)); }
    queue = store.get("queue", []) || [];
  }
  // ---------- queue: Enter collects, Ctrl+Enter sends the queue, the box and new ✓/✕ as one message ----------
  let queue = [];
  const pendingV = () => ((S && S.verdicts_pending) || 0) + localV.size;
  function sendLabel() {
    const b = $("#send");
    const n = queue.length + ($("#msg").value.trim() || att.size ? 1 : 0);
    b.textContent = n > 1 ? t("sendBatch", { n }) : t("send");
    b.title = t("sendTip");
  }
  function enqueue() {
    const text = $("#msg").value.trim();
    if (!text && !att.size) return;
    queue.push({ text, attachments: [...att.values()] });
    $("#msg").value = ""; grow($("#msg")); att.clear();
    saveDraft(); renderChips(); syncAttach(); renderQueue();
  }
  function renderQueue() {
    const q = $("#queue");
    const pv = pendingV();
    q.hidden = !queue.length && !pv;
    q.innerHTML = queue.length || pv ? `<div class="q-head">${queue.length ? esc(t("queued", { n: queue.length })) : ""}${queue.length && pv ? " · " : ""}${pv ? esc(t("verdictsPending", { n: pv })) : ""}</div>` : "";
    queue.forEach((it, i) => {
      const row = h("div", "qi", `<span class="qn">${i + 1}</span><span class="qt">${esc(clip(it.text || (it.attachments[0] && it.attachments[0].text) || "", 140))}</span>${it.attachments.length ? `<span class="qa">📎${it.attachments.length}</span>` : ""}`);
      row.title = t("queuedTip");
      row.addEventListener("click", () => {
        // take it back into the box; what was in the box goes into the batch in its place
        const cur = { text: $("#msg").value.trim(), attachments: [...att.values()] };
        queue.splice(i, 1, ...(cur.text || cur.attachments.length ? [cur] : []));
        $("#msg").value = it.text; att.clear(); it.attachments.forEach((a) => att.set(a.key, a));
        grow($("#msg")); saveDraft(); renderChips(); syncAttach(); renderQueue(); $("#msg").focus();
      });
      const x = h("button", "", "✕");
      x.type = "button"; x.title = t("remove");
      x.addEventListener("click", (e) => { e.stopPropagation(); queue.splice(i, 1); saveDraft(); renderQueue(); });
      row.appendChild(x);
      q.appendChild(row);
    });
    sendLabel(); footH();
  }
  async function post(body) {
    const r = await fetch("/api/message", { method: "POST", headers: { "Content-Type": "application/json", "X-Viz": "1" }, body: JSON.stringify({ page: PAGE, k: KEY, to: TO || undefined, ...body }) });
    const res = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(res.error ? `${res.error}${res.owner ? " (" + res.owner + ")" : ""}` : `HTTP ${r.status}`);
    return res;
  }
  function deliveredToast(res) {
    if (res.delivered) toast(t("sent", { s: res.session || "" }));
    else toast(t("saved", { r: res.reason || "?" }), null, null, "warn");
  }
  async function send() {
    const text = $("#msg").value.trim();
    if (!text && !att.size && !queue.length && !pendingV()) return;
    const btn = $("#send");
    btn.disabled = true;
    try {
      const cur = text || att.size ? [{ text, attachments: [...att.values()] }] : [];
      const items = [...queue, ...cur];
      const res = items.length > 1 ? await post({ kind: "batch", items })
        : items.length ? await post({ kind: "comment", text: items[0].text, attachments: items[0].attachments })
          : await post({ kind: "verdicts" });
      queue = []; renderQueue();
      deliveredToast(res);
      $("#msg").value = ""; grow($("#msg")); att.clear(); saveDraft(); renderChips(); syncAttach();
      await refresh(true);
    } catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
    btn.disabled = false;
  }
  async function sendAsk(ta) {
    const text = ta.value.trim();
    if (!text) return;
    const anchor = ta.dataset.anchor;
    const el = UNITS.get(anchor);
    ta.disabled = true;
    try {
      const res = await post({ kind: "ask", anchor, text, quote: ta.dataset.quote || (el ? plain(el) : ""), scope: ta.dataset.scope || "unit", where: el ? el.dataset.where || "" : "" });
      deliveredToast(res);
      ta.value = "";
      await refresh(true);
    } catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
    ta.disabled = false;
  }
  function grow(ta, max) {
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight + 2, max || window.innerHeight * 0.4)}px`;
    if (ta.id === "msg") footH();
  }
  function footH() { document.documentElement.style.setProperty("--foot-h", `${$("#foot").offsetHeight + 8}px`); }

  // ---------- lightbox (from the RND review kit, with capture-phase keys from epic-loop) ----------
  const lb = h("div", "lb");
  lb.setAttribute("role", "dialog");
  lb.setAttribute("aria-modal", "true");
  lb.innerHTML = `<div class="lb-stage"><div class="lb-wrap"><img alt=""><svg class="ovl lb-ovl" xmlns="http://www.w3.org/2000/svg"></svg></div></div>
    <div class="lb-draw"></div>
    <button class="lb-nav lb-prev" data-a="prev">‹</button><button class="lb-nav lb-next" data-a="next">›</button>
    <div class="lb-bar"><span class="lb-count"></span><button data-a="out">−</button><button data-a="fit"></button><button data-a="in">+</button>
    <span class="lb-title"></span><button data-a="attach">📎</button><button data-a="ask">?</button><a data-a="open" target="_blank" rel="noopener">↗</a><button data-a="close">✕</button></div>`;
  document.body.appendChild(lb);
  const lbStage = $(".lb-stage", lb), lbImg = $("img", lbStage), lbWrap = $(".lb-wrap", lb), lbOvl = $(".lb-ovl", lb);
  let lbItems = [], lbIdx = 0, sc = 1, px = 0, py = 0, lbOpener = null;
  const lbTf = () => { lbWrap.style.transform = `translate(${px}px, ${py}px) scale(${sc})`; $("[data-a=fit]", lb).textContent = `${Math.round(sc * 100)}%`; };
  const lbZoom = (f) => { sc = Math.min(8, Math.max(0.25, sc * f)); lbTf(); };
  const lbReset = () => { sc = 1; px = 0; py = 0; lbTf(); };
  function lbShow(i) {
    lbIdx = (i + lbItems.length) % lbItems.length;
    const it = lbItems[lbIdx];
    lbImg.src = it.currentSrc || it.src;
    lbReset();
    $(".lb-title", lb).textContent = it.dataset.cap || it.alt || "";
    $(".lb-count", lb).textContent = lbItems.length > 1 ? `${lbIdx + 1} / ${lbItems.length}` : "";
    $$(".lb-nav", lb).forEach((b) => (b.hidden = lbItems.length < 2));
    $("[data-a=open]", lb).href = it.src;
    const u = it.closest(".u");
    $("[data-a=attach]", lb).classList.toggle("on", !!(u && att.has(u.dataset.key)));
    drawOpen(it);
  }
  function lbOpen(img) {
    lbOpener = img;
    lbItems = $$(`img[data-lb="${CSS.escape(img.dataset.lb || "page")}"]`).filter((x) => !x.closest(".lb"));
    if (!lbItems.includes(img)) lbItems = [img];
    lb.classList.add("open");
    document.body.style.overflow = "hidden";
    lbShow(lbItems.indexOf(img));
    [["prev", "lbPrev"], ["next", "lbNext"], ["in", "lbIn"], ["out", "lbOut"], ["fit", "lbFit"], ["attach", "lbAttach"], ["ask", "lbAsk"], ["open", "lbOpen"], ["close", "lbClose"]]
      .forEach(([a, k]) => { $(`[data-a=${a}]`, lb).title = t(k); });
    $("[data-a=close]", lb).focus();
  }
  function lbClose() { drawCancelText(); lb.classList.remove("open"); document.body.style.overflow = ""; if (lbOpener && document.contains(lbOpener)) lbOpener.focus?.(); }
  function lbAct(a) {
    const it = lbItems[lbIdx], u = it && it.closest(".u");
    if (a === "close") lbClose(); else if (a === "prev") lbShow(lbIdx - 1); else if (a === "next") lbShow(lbIdx + 1);
    else if (a === "in") lbZoom(1.25); else if (a === "out") lbZoom(0.8); else if (a === "fit") (sc === 1 ? lbZoom(2) : lbReset());
    else if (a === "attach" && u) { toggleAttach(attachmentOf(u, "unit")); $("[data-a=attach]", lb).classList.toggle("on", att.has(u.dataset.key)); }
    else if (a === "ask" && u) { lbClose(); openAsk(u, plain(u), "unit"); }
  }
  document.addEventListener("click", (e) => {
    const img = e.target.closest("img[data-lb]");
    if (!img || lb.contains(img)) return;
    e.preventDefault();
    lbOpen(img);
  });
  lb.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]");
    if (a && a.dataset.a !== "open") { e.preventDefault(); lbAct(a.dataset.a); }
    else if (e.target === lbStage) lbClose();
  });
  document.addEventListener("keydown", (e) => {
    if (!lb.classList.contains("open")) return;
    if (e.target.closest && e.target.closest(".lb input")) return;  // typing a text mark
    if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "я")) { e.preventDefault(); e.stopPropagation(); drawUndo(); return; }
    const k = e.key;
    const map = { Escape: "close", ArrowLeft: "prev", ArrowRight: "next", "+": "in", "=": "in", "-": "out", "0": "fit", z: "fit", "я": "fit", a: "attach", "ф": "attach", q: "ask", "й": "ask" };
    if (k === "Tab") { e.preventDefault(); const f = $$("button:not([hidden]), a", lb); const i = f.indexOf(document.activeElement); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); return; }
    if (!map[k]) return;
    e.preventDefault(); e.stopPropagation();
    lbAct(map[k]);
  }, true);
  lbStage.addEventListener("wheel", (e) => { e.preventDefault(); lbZoom(e.deltaY < 0 ? 1.1 : 0.9); }, { passive: false });
  let drag = null;
  lbImg.addEventListener("pointerdown", (e) => { drag = { sx: e.clientX - px, sy: e.clientY - py }; lbStage.classList.add("drag"); lbImg.setPointerCapture(e.pointerId); });
  lbImg.addEventListener("pointermove", (e) => { if (drag) { px = e.clientX - drag.sx; py = e.clientY - drag.sy; lbTf(); } });
  lbImg.addEventListener("pointerup", () => { drag = null; lbStage.classList.remove("drag"); });
  lbImg.addEventListener("dblclick", () => lbAct("fit"));

  // ---------- marks on images: pen, arrow, box, text ----------
  // A separate layer per image, kept by the service (overlays.json) so it survives reloads and can be cleared.
  // Drawing alone tells the session nothing; "attach with marks" merges image + layer into a PNG for the message.
  const OVL = new Map();        // image src (as in page.json) -> shapes in the image's own pixels
  const ovlDirty = new Map();   // src -> timer of a pending save
  const COLORS = ["#e5322d", "#f2b705", "#1f7ae0", "#16a34a", "#ffffff", "#111111"];
  let tool = null, color = COLORS[0], cur = null, lbSrc = "", lbW = 0, lbH = 0, textBox = null;
  const srcOf = (img) => img.dataset.src || img.getAttribute("src") || "";
  const sw = (W, H) => Math.max(2, Math.round(Math.max(W, H) / 320));
  const fs = (W, H) => Math.max(14, Math.round(Math.max(W, H) / 42));
  function shapeSvg(s, W, H) {
    const w = sw(W, H), c = esc(s.c || COLORS[0]);
    const line = `stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    if (s.t === "pen") return `<polyline points="${s.p.map((q) => q.join(",")).join(" ")}" ${line}/>`;
    if (s.t === "rect") return `<rect x="${Math.min(s.x1, s.x2)}" y="${Math.min(s.y1, s.y2)}" width="${Math.abs(s.x2 - s.x1)}" height="${Math.abs(s.y2 - s.y1)}" ${line}/>`;
    if (s.t === "arrow") {
      const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1), L = w * 5;
      const p1 = [s.x2 - L * Math.cos(a - 0.45), s.y2 - L * Math.sin(a - 0.45)], p2 = [s.x2 - L * Math.cos(a + 0.45), s.y2 - L * Math.sin(a + 0.45)];
      return `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2 - (L * 0.6) * Math.cos(a)}" y2="${s.y2 - (L * 0.6) * Math.sin(a)}" ${line}/><polygon points="${s.x2},${s.y2} ${p1.join(",")} ${p2.join(",")}" fill="${c}"/>`;
    }
    if (s.t === "text") {
      const f = fs(W, H);
      return `<text x="${s.x}" y="${s.y}" font-family="system-ui, sans-serif" font-weight="700" font-size="${f}" fill="${c}" stroke="${c === "#111111" ? "#fff" : "#000"}" stroke-opacity=".55" stroke-width="${Math.max(1, f / 9)}" paint-order="stroke" dominant-baseline="hanging">${esc(s.text)}</text>`;
    }
    return "";
  }
  const layerSvg = (shapes, W, H) => (shapes || []).map((s) => shapeSvg(s, W, H)).join("");
  function paintLb() {
    if (!lbW) return;
    lbOvl.setAttribute("viewBox", `0 0 ${lbW} ${lbH}`);
    lbOvl.innerHTML = layerSvg(OVL.get(lbSrc), lbW, lbH) + (cur ? shapeSvg(cur, lbW, lbH) : "");
    const n = (OVL.get(lbSrc) || []).length;
    $$("[data-d=undo], [data-d=clear]", lb).forEach((b) => (b.disabled = !n));
  }
  function drawBar() {
    const bar = $(".lb-draw", lb);
    const tb = (d, label, tip) => `<button type="button" data-d="${d}" title="${esc(tip)}">${label}</button>`;
    bar.innerHTML = tb("pan", "✋", t("dPan")) + tb("pen", "✎", t("dPen")) + tb("arrow", "↗", t("dArrow")) + tb("rect", "▭", t("dRect")) + tb("text", "T", t("dText")) +
      `<span class="d-sep"></span>` + COLORS.map((c) => `<button type="button" class="d-col" data-col="${c}" style="--c:${c}" title="${esc(c)}"></button>`).join("") +
      `<span class="d-sep"></span>` + tb("undo", "↶", t("dUndo")) + tb("clear", "🗑", t("dClear"));
    syncBar();
  }
  function syncBar() {
    $$("[data-d]", lb).forEach((b) => b.classList.toggle("on", b.dataset.d === (tool || "pan")));
    $$("[data-col]", lb).forEach((b) => b.classList.toggle("on", b.dataset.col === color));
    lb.classList.toggle("drawing", !!tool);
  }
  function drawOpen(img) {
    drawCancelText();
    lbSrc = srcOf(img);
    lbW = lbH = 0;
    lbOvl.innerHTML = "";
    if (!$(".lb-draw button", lb)) drawBar();
    const ready = () => { lbW = lbImg.naturalWidth; lbH = lbImg.naturalHeight; paintLb(); };
    if (lbImg.complete && lbImg.naturalWidth) ready(); else lbImg.addEventListener("load", ready, { once: true });
    syncBar();
  }
  function ovlSave(src) {
    clearTimeout(ovlDirty.get(src));
    ovlDirty.set(src, setTimeout(async () => {
      try { await post({ kind: "overlay", src, shapes: OVL.get(src) || [] }); } catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
      ovlDirty.delete(src);
      // already attached: the message should carry the marks as they are now
      for (const a of [...att.values()].filter((x) => x.src === src && x.scope === "unit")) {
        const el = UNITS.get(a.unit);
        const img = src === lbSrc && lb.classList.contains("open") ? lbImg : el && (el.matches("img") ? el : $$("img[data-lb]", el).find((x) => srcOf(x) === src));
        if (img) attachWithMarks(a, img, img.dataset.cap, true);
      }
    }, 500));
  }
  function commit(s) {
    if (!OVL.has(lbSrc)) OVL.set(lbSrc, []);
    OVL.get(lbSrc).push(s);
    ovlSave(lbSrc); paintLb(); renderOverlays();
  }
  function drawUndo() { const a = OVL.get(lbSrc); if (a && a.length) { a.pop(); ovlSave(lbSrc); paintLb(); renderOverlays(); } }
  function at(e) { const r = lbOvl.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * lbW), Math.round((e.clientY - r.top) / r.height * lbH)]; }
  function drawCancelText() { const b = textBox; textBox = null; if (b) b.remove(); }  // remove() fires blur: clear first
  function startText(e, p) {
    drawCancelText();
    const inp = h("input", "d-text");
    inp.placeholder = t("dTextPh");
    inp.style.left = `${e.clientX}px`; inp.style.top = `${e.clientY}px`; inp.style.color = color;
    lb.appendChild(inp);
    textBox = inp;
    setTimeout(() => inp.focus(), 0);
    inp.addEventListener("keydown", (k) => {
      if (k.key === "Enter") { k.preventDefault(); const v = inp.value.trim(); drawCancelText(); if (v) commit({ t: "text", x: p[0], y: p[1], text: v.slice(0, 300), c: color }); }
      else if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); drawCancelText(); }
    });
    inp.addEventListener("blur", () => { const v = inp.value.trim(); if (textBox === inp) { drawCancelText(); if (v) commit({ t: "text", x: p[0], y: p[1], text: v.slice(0, 300), c: color }); } });
  }
  lbOvl.addEventListener("pointerdown", (e) => {
    if (!tool || !lbW) return;
    e.preventDefault(); e.stopPropagation();
    const p = at(e);
    if (tool === "text") { startText(e, p); return; }
    lbOvl.setPointerCapture(e.pointerId);
    cur = tool === "pen" ? { t: "pen", p: [p], c: color } : { t: tool, x1: p[0], y1: p[1], x2: p[0], y2: p[1], c: color };
    paintLb();
  });
  lbOvl.addEventListener("pointermove", (e) => {
    if (!cur) return;
    const p = at(e);
    if (cur.t === "pen") { const l = cur.p[cur.p.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) >= 2) cur.p.push(p); }
    else { cur.x2 = p[0]; cur.y2 = p[1]; }
    paintLb();
  });
  const endShape = () => {
    if (!cur) return;
    const s = cur; cur = null;
    const big = s.t === "pen" ? s.p.length > 1 : Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 4;
    if (big) commit(s); else paintLb();
  };
  lbOvl.addEventListener("pointerup", endShape);
  lbOvl.addEventListener("pointercancel", endShape);
  lb.addEventListener("click", async (e) => {
    const col = e.target.closest("[data-col]");
    if (col) { color = col.dataset.col; syncBar(); return; }
    const b = e.target.closest("[data-d]");
    if (!b) return;
    e.stopPropagation();
    const d = b.dataset.d;
    if (["pan", "pen", "arrow", "rect", "text"].includes(d)) { tool = d === "pan" ? null : d; drawCancelText(); syncBar(); }
    else if (d === "undo") drawUndo();
    else if (d === "clear") { if ((OVL.get(lbSrc) || []).length && confirm(t("dClearAsk"))) { OVL.set(lbSrc, []); ovlSave(lbSrc); paintLb(); renderOverlays(); } }
  }, true);

  // The usual 📎 (on the page or in the popup) sends a marked image as one PNG: the image with its layer merged in,
  // saved to the page's assets. Attaching is the user's choice to send what they drew; unattached marks stay here.
  // Drawing more on an image that is already attached refreshes the attached copy.
  async function attachWithMarks(a, imgEl, cap, quiet = false) {
    const shapes = OVL.get(a.src) || [];
    a = { ...a, kind: a.baseKind || a.kind, baseKind: a.baseKind || a.kind };
    for (const k of ["annotated", "preview", "marks"]) delete a[k];
    if (a.plainText) a.text = a.plainText;
    if (!shapes.length) { att.set(a.key, a); saveDraft(); renderChips(); syncAttach(); sendLabel(); return; }
    a.plainText = a.text;
    try {
      const W = imgEl.naturalWidth, H = imgEl.naturalHeight;
      if (!W) throw new Error("image not loaded");
      const k = Math.min(1, 4000 / Math.max(W, H));
      const cv = document.createElement("canvas");
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(imgEl, 0, 0, cv.width, cv.height);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${layerSvg(shapes, W, H)}</svg>`;
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const ov = new Image();
      await new Promise((ok, bad) => { ov.onload = ok; ov.onerror = () => bad(new Error("overlay")); ov.src = url; });
      ctx.drawImage(ov, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      let data;
      try { data = cv.toDataURL("image/png"); } catch (_) { throw new Error(t("dTainted")); }
      const res = await post({ kind: "upload", src: a.src, data });
      att.set(a.key, { ...a, kind: "marked", text: `${t("dMarked")}: ${cap || a.text || a.src}`,
        annotated: res.path, preview: fileUrl(res.rel), marks: shapes.length });
      if (!quiet) toast(t("dAttached"));
    } catch (e) {
      att.set(a.key, a);  // still attach the image itself, and say why the marks are missing
      toast(t("error", { e: e.message }), null, null, "warn");
    }
    saveDraft(); renderChips(); syncAttach(); sendLabel();
    if (lb.classList.contains("open")) { const u = lbItems[lbIdx] && lbItems[lbIdx].closest(".u"); $("[data-a=attach]", lb).classList.toggle("on", !!(u && att.has(u.dataset.key))); }
  }

  // the same layer over the image on the page, so marks stay visible after the popup closes
  function renderOverlays() {
    $$("img[data-lb]").forEach((img) => {
      if (img.closest(".lb, .cmp")) return;  // compare views move and blend images: marks show in the popup only
      const shapes = OVL.get(srcOf(img)) || [];
      const thumb = !!img.closest(".gal");  // thumbnails are cropped like object-fit: cover, top
      let wrap = img.parentElement.classList.contains("ovl-wrap") ? img.parentElement : null;
      if (!shapes.length) { if (wrap) $("svg.ovl", wrap)?.remove(); return; }
      if (!wrap) { wrap = h("span", `ovl-wrap${thumb ? " ovl-block" : ""}`); img.replaceWith(wrap); wrap.appendChild(img); }
      let svg = $("svg.ovl", wrap);
      if (!svg) { svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("class", "ovl"); wrap.appendChild(svg); }
      const paint = () => { const W = img.naturalWidth, H = img.naturalHeight; if (!W) return; svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", thumb ? "xMidYMin slice" : "none"); svg.innerHTML = layerSvg(shapes, W, H); };
      if (img.complete && img.naturalWidth) paint(); else img.addEventListener("load", paint, { once: true });
    });
  }
  function syncOverlays() {
    // the service's copy wins, except for images with a save still pending here
    const srv = (S && S.overlays) || {};
    for (const [src, shapes] of Object.entries(srv)) if (!ovlDirty.has(src)) OVL.set(src, shapes);
    for (const src of [...OVL.keys()]) if (!(src in srv) && !ovlDirty.has(src)) OVL.delete(src);
    renderOverlays();
    if (lb.classList.contains("open")) paintLb();
  }

  // ---------- data ----------
  function busy() {
    if (pointerDown && Date.now() - pointerDown < 8000) return true;
    const sel = getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount) { const n = sel.getRangeAt(0).commonAncestorContainer; if ((n.nodeType === 1 ? n : n.parentElement)?.closest("#layout")) return true; }
    return false;
  }
  function snapshot() {
    for (const el of $$("#main .u, #main h2, #main h3")) { const r = el.getBoundingClientRect(); if (r.bottom > 60) return { key: el.dataset.key, top: r.top }; }
    return null;
  }
  // is the session still working on it, or is what I see final?
  let actKey = "";
  function renderActivity(a) {
    const el = $("#st-activity");
    if (!a) return;
    const k = JSON.stringify(a.status) + JSON.stringify(a.background);
    if (k === actKey) return;
    actKey = k;
    const s = String(a.status || "");
    let cls = "", label = "";
    if (s === "busy") { cls = "act-busy"; label = t("actBusy"); }
    else if (s === "idle") { cls = "act-idle"; label = t("actIdle"); }
    else if (s === "gone") { cls = "act-gone"; label = t("actGone"); }
    else if (/permission|approv|input|action|waiting/i.test(s)) { cls = "act-ask"; label = t("actAsk"); }
    else if (s && s !== "unknown") label = s;
    const bg = a.background || {};
    const parts = [];
    if (bg.agent) parts.push(t("actAgents", { n: bg.agent }));
    if (bg.script) parts.push(t("actScripts", { n: bg.script }));
    el.className = `st act ${cls}`;
    el.innerHTML = `${label ? `<span class="act-dot"></span>${esc(label)}` : ""}${parts.length ? `<span class="act-bg">${esc(t("actBg"))}: ${esc(parts.join(", "))}</span>` : ""}`;
    el.title = t("actTip");
  }
  let loading = false, pending = false;
  async function refresh(force = false) {
    if (loading) { pending = true; return; }
    loading = true;
    if (STATIC) { S = STATIC; version = 1; render(); loading = false; return; }
    try {
      if (!force && S) {
        const v = await (await fetch(`/api/version?${QS()}&to=${encodeURIComponent(TO)}`, { cache: "no-store" })).json();
        renderActivity(v.activity);
        if (v.version === version) return;
        if (busy()) return;
      }
      const next = await (await fetch(`/api/state?${QS()}`, { cache: "no-store" })).json();
      // page.json caught mid-write or broken: keep showing the last good version, say so in the status bar
      if (!next.page && S && S.page) { next.page = S.page; next.soft_error = next.page_error; next.page_error = null; }
      // keep what the reader is doing: scroll position by unit, half-typed questions, focus
      const snap = rendered ? snapshot() : null;
      const drafts = $$(".anno textarea").filter((x) => x.value || document.activeElement === x)
        .map((x) => ({ anchor: x.dataset.anchor, value: x.value, focus: document.activeElement === x, s: x.selectionStart, quote: x.dataset.quote, scope: x.dataset.scope }));
      const y = window.scrollY;
      S = next;
      version = S.version;
      render();
      for (const d of drafts) {
        let ta = $$(".anno textarea").find((x) => x.dataset.anchor === d.anchor);
        if (!ta && UNITS.get(d.anchor)) { openAsk(UNITS.get(d.anchor), d.quote, d.scope); ta = $$(".anno textarea").find((x) => x.dataset.anchor === d.anchor); }
        if (!ta) continue;
        ta.value = d.value; if (d.quote) ta.dataset.quote = d.quote; if (d.scope) ta.dataset.scope = d.scope;
        grow(ta, 200);
        if (d.focus) { ta.focus(); ta.setSelectionRange(d.s, d.s); }
      }
      const el = snap && snap.key && UNITS.get(snap.key);
      if (el) window.scrollBy(0, el.getBoundingClientRect().top - snap.top); else window.scrollTo(0, y);
    } catch (e) {
      if (S) renderStatus(true);
      else $("#main").innerHTML = `<div class="empty">${esc(t("down"))}</div>`;
    } finally {
      loading = false;
      if (pending) { pending = false; setTimeout(() => refresh(true), 50); }
    }
  }

  // ---------- wire ----------
  setLang(navigator.language);
  loadDraft();
  renderChips();
  const msg = $("#msg");
  grow(msg);
  msg.addEventListener("input", () => { saveDraft(); grow(msg); sendLabel(); });
  msg.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    if (e.shiftKey) return;                         // Shift+Enter: new line
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) send(); else enqueue();  // Ctrl+Enter: send all; Enter: into the queue
  });
  renderQueue();
  $("#send").addEventListener("click", send);
  $("#toggle-thread").addEventListener("click", () => {
    const th = $("#thread");
    th.hidden = !th.hidden;
    store.set("thread", !th.hidden);
    $("#toggle-thread").classList.remove("unread");
    footH();
    if (!th.hidden) th.scrollTop = th.scrollHeight;
  });
  if (store.get("thread", false)) $("#thread").hidden = false;
  let spyQueued = false;
  window.addEventListener("scroll", () => { if (spyQueued) return; spyQueued = true; requestAnimationFrame(() => { spyQueued = false; spy(); }); }, { passive: true });
  window.addEventListener("resize", footH);
  refresh(true).then(footH);
  if (!STATIC) setInterval(refresh, 1500);
  $("#publish").addEventListener("click", async () => {
    try { deliveredToast(await post({ kind: "comment", text: t("publishMsg"), attachments: [] })); await refresh(true); }
    catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
  });
  // the page is temporary: "question settled" schedules its deletion; the session is not interrupted
  const toggleDone = async () => {
    try { await post({ kind: S.meta && S.meta.done ? "reopen" : "done" }); await refresh(true); }
    catch (e) { toast(t("error", { e: e.message }), null, null, "warn"); }
  };
  $("#done").addEventListener("click", toggleDone);
  $("#donebar").addEventListener("click", (e) => { if (e.target.closest("button")) toggleDone(); });
})();
