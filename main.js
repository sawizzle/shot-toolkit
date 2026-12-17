// Shot Toolkit: a Premiere Pro UXP panel for VFX shot codes, markers and shot ID overlays.
// A shot = a SPANNER marker over it (Name = shot code only, Comments = hashtags + notes; Purple, Yellow if #inhouse),
// a LOCATOR marker (no length, Name "CODE  notes", White) and a PNG overlay on a video track. Four tabs, each with its own row of pages:
//   ADD    New shots (code + markers + PNG in one go) · Overlays (where they land, make, move)
//   SHOTS  Scan (every shot, checked) · Captions (.srt)
//   BATCH  Colours · Clean names · Edit text (find and replace, add to start or end, capitals, overwrite) ·
//          Match a list · Plate names. Each shows a change list with a tick box per marker.
//   SETUP  Shot codes (layout, numbering, folders) · Rules · Log · About (text size)
// Pure logic lives in core.js (codes, numbering, captions, overlay planning), actions.js (bulk marker edits) and
// png.js (the PNG renderer); all unit-tested.

const VERSION = "0.7.0";
const ppro = require("premierepro");
const uxp = require("uxp");
const fsStore = uxp.storage.localFileSystem;
const Core = window.ShotCore;
const Act = window.ShotActions;

const $ = (id) => document.getElementById(id);
const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
const STORE_KEY = "shotcode_overlay_cfg_v1";   // kept under the old name on purpose: renaming it would lose everyone's saved settings
const TRACK_CLIP = () => ((ppro.Constants && ppro.Constants.TrackItemType && ppro.Constants.TrackItemType.CLIP !== undefined) ? ppro.Constants.TrackItemType.CLIP : 1);

// Defaults: PROJECT_SCENE_NUMBER codes (SHOW_023_0010), each scene counting on its own. Everything here can be
// changed on the Setup tab and saved to / loaded from a settings file.
const cfg = Object.assign({
  source: "markers", target: 0, rangeOnly: false,
  fmtPrefix: "SHOW", fmtEp: false, fmtTag: true, fmtTagLabel: "scene", tagNeighbour: true,
  ep: "", numStart: 10, numStep: 10, numPad: 4, numCont: true, numScope: "camera", defTag: "", rules: Core.DEFAULT_TAG_RULES,
  page: "newcodes", zoom: 100, style: "daddy", editMode: "findreplace", usedFile: null,
  numMode: "slot", mkSpan: true, mkLoc: true, mkPng: true, colSpan: "2", colInh: "4", colLoc: "5",
  pngTrackSeq: {}, pngX: 72, pngY: 59, pngBase: "", pngBin: "Shot ID Images", outDir: "", driveDir: "",
}, (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch (e) { return {}; } })());
const applyFormat = () => Core.setFormat({ prefix: cfg.fmtPrefix, ep: cfg.fmtEp, tag: cfg.fmtTag });
applyFormat();
// a stand-in middle part for example codes: a number for a scene / sequence / reel, else the label's first letters
const sampleTag = () => (/^(scene|sequence|seq|reel)$/.test(tagLabel()) ? "010" : tagLabel().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "010");
// what the middle part of a code is called here (scene, sequence, camera…)
const tagLabel = () => String(cfg.fmtTagLabel || "").trim().toLowerCase() || "scene";
const Png = window.ShotPng || null;
function saveCfg() { try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (e) { /* storage blocked */ } }

let ctxCache = null;      // { fps, offsetSec } of the last read
let plan = null;          // last scan: { jobs, skipped }
let seqMarkers = [];      // last read of the sequence markers (plain objects), for the change list
let busy = false;
let lastUndo = null;      // { label, changes, added:[{name,start}] } of the last write from this panel
let lastResult = null;    // text of the last results block (for the drive state)

// ------------------------------------------------------------------ small helpers
// where the log and the caption files go: the folder set on Setup › Shot codes › Folders, else the Desktop
function outDir() {
  const fs = require("fs"), os = require("os");
  const d = String(cfg.outDir || "").trim().replace(/\/+$/, "");
  if (d) { try { fs.readdirSync(d); return d; } catch (e) { /* not there: the Desktop */ } }
  return os.homedir() + "/Desktop";
}
let diskBuf = null;
function diskLog(line) {
  try {
    const fs = require("fs"), os = require("os");
    const path = outDir() + "/ShotToolkit_log.txt";
    if (diskBuf === null) { try { diskBuf = String(fs.readFileSync(path, "utf-8") || ""); } catch (e) { diskBuf = ""; } }
    diskBuf += line + "\n";
    fs.writeFileSync(path, diskBuf);
  } catch (e) { /* no disk access: Save log still works */ }
}
function log(msg) {
  const el = $("log");
  const line = new Date().toLocaleTimeString() + "  " + msg;
  el.value = (el.value || "") + line + "\n";
  el.scrollTop = el.scrollHeight;
  diskLog(line);
}
// The footer line. With nothing to say it shows the idle line (name, version, maker) in the dim colour instead of an empty bar.
// statusMsg is the real message ("" when idle): read that, not the element's text.
const IDLE_STATUS = "Shot Toolkit v" + VERSION + " \u00B7 Purple Daddy";
let statusMsg = "";
function showStatus(msg) {
  statusMsg = String(msg === undefined || msg === null ? "" : msg);
  const el = $("status");
  el.textContent = statusMsg || IDLE_STATUS;
  el.setAttribute("title", statusMsg || IDLE_STATUS);
  cls(el, "idle", !statusMsg);
}
function setStatus(msg) { showStatus(msg); if (statusMsg) log(statusMsg); }
// "3 markers", "1 marker"; plw gives the word alone
const plw = (n, word, many) => (Math.abs(Number(n)) === 1 ? word : (many || word + "s"));
const plural = (n, word, many) => n + " " + plw(n, word, many);
// anything that throws outside a handled path still reaches the log file
try {
  window.addEventListener("error", (e) => { try { log("Panel error: " + (e && (e.message || (e.error && e.error.message)) || e)); } catch (x) { /* */ } });
  window.addEventListener("unhandledrejection", (e) => { try { log("Panel error (async): " + (e && e.reason && e.reason.message || (e && e.reason) || e)); } catch (x) { /* */ } });
} catch (e) { /* host without window events */ }
const errMsg = (e) => (e && e.message ? e.message : String(e));
const safe = async (fn) => { try { return await fn(); } catch (e) { return null; } };
const secs = (t) => (t && typeof t.seconds === "number") ? t.seconds : null;
const ticksOf = (t) => (t && t.ticks !== undefined && t.ticks !== null) ? String(t.ticks) : null;
function mkTick(ticks, sec) {
  if (ticks !== null && ticks !== undefined && ppro.TickTime && typeof ppro.TickTime.createWithTicks === "function") {
    try { return ppro.TickTime.createWithTicks(String(ticks)); } catch (e) { /* fall through to seconds */ }
  }
  return ppro.TickTime.createWithSeconds(sec);
}
function addTicks(a, b) { try { return (BigInt(a) + BigInt(b)).toString(); } catch (e) { return null; } }
function diffTicks(a, b) { try { return (BigInt(b) - BigInt(a)).toString(); } catch (e) { return null; } }
function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

async function withBusy(label, fn) {
  if (busy) { setStatus("Busy, wait for the current job"); return; }
  busy = true;
  try { return await fn(); }
  catch (e) { setStatus(label + " failed: " + errMsg(e)); showResult([{ kind: "err", text: errMsg(e) }], null); }
  finally { busy = false; }
}

// Premiere only lets sequence-level actions be created inside lockedAccess + the transaction callback.
function transact(project, build, label) {
  let ok = null;
  const run = () => {
    ok = project.executeTransaction((ca) => {
      const made = build();
      for (const a of (Array.isArray(made) ? made : [made])) if (a) ca.addAction(a);
    }, "Shot Code: " + label);
  };
  if (typeof project.lockedAccess === "function") project.lockedAccess(run); else run();
  if (!ok) throw new Error("Premiere rejected the edit: " + label);
}

// a sequence's identity: its id when Premiere gives one, else its name
function seqId(seq) {
  try {
    const g = seq.guid !== undefined ? seq.guid : seq.sequenceID;
    if (g !== undefined && g !== null) return String(g.toString ? g.toString() : g);
  } catch (e) { /* fall back to the name */ }
  return String(seq.name);
}
// The panel's header, queue, tracks and codes belong to the sequence it last read. An action that finds another
// sequence active refreshes the panel and stops: nothing is written to a sequence the user is not looking at.
let seqKey = "";
async function ctxChecked() {
  const ctx = await getCtx();
  if (seqKey && seqId(ctx.seq) !== seqKey) {
    const old = $("seqName").textContent;
    await refreshSeq();
    throw new Error('The active sequence is now "' + ctx.seq.name + '" (the panel was showing "' + old + '"). Nothing was changed. Check the panel and press the button again.');
  }
  return ctx;
}
async function getCtx() {
  const project = await ppro.Project.getActiveProject();
  if (!project) throw new Error("No project is open");
  const seq = await project.getActiveSequence();
  if (!seq) throw new Error("No active sequence (click the timeline first)");
  const tb = await safe(() => seq.getTimebase());
  const zero = await safe(() => seq.getZeroPoint());
  const fps = Core.fpsFromTimebase(tb);
  const vdf = await displayFormat(seq);
  return { project, seq, fps, offsetSec: secs(zero) || 0, vdf, df: isDropFrame(vdf, fps) };
}
// the sequence's timecode display setting, as Premiere reports it (a number), or undefined when it cannot be read
async function displayFormat(seq) {
  try {
    const st = await seq.getSettings(); const v = st ? await st.getVideoDisplayFormat() : undefined;
    // Premiere hands back a TimeDisplay object whose `type` is the number
    return (v && typeof v === "object") ? (v.type !== undefined ? v.type : v.value) : v;
  } catch (e) { return undefined; }
}
// does the sequence show drop-frame timecode? (only 29.97, 59.94 and 119.88 can)
// Premiere 26 reports 102 for 29.97 drop-frame (103 non-drop) and 106 for 59.94 drop-frame (107 non-drop).
// Anything else, or a setting that cannot be read, is shown as non-drop.
function isDropFrame(v, fps) {
  if (!Core.dropPerMinute(fps) || v === undefined || v === null) return false;
  const S = ppro.SequenceSettings || {};
  const drop = [S.VIDEO_DISPLAY_FORMAT_2997 !== undefined ? Number(S.VIDEO_DISPLAY_FORMAT_2997) : 102, 106];
  return drop.includes(Number(v));
}
const tc = (ctx, sec) => { const c = ctx || ctxCache || {}; return Core.formatTC(sec, c.fps || 23.976, c.offsetSec || 0, !!c.df); };

async function inOut(seq) {
  const i0 = secs(await safe(() => seq.getInPoint())), o0 = secs(await safe(() => seq.getOutPoint()));
  return (i0 !== null && o0 !== null && o0 > i0) ? { in: i0, out: o0 } : null;
}

// ------------------------------------------------------------------ reading the sequence
async function readClips(seq, trackIdx) {
  const track = await seq.getVideoTrack(trackIdx);
  const items = await track.getTrackItems(TRACK_CLIP(), false);
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const ti = items[i];
    const st = await safe(() => ti.getStartTime());
    const en = await safe(() => ti.getEndTime());
    const pi = await safe(() => ti.getProjectItem());
    out.push({
      index: i, ti,
      name: (await safe(() => ti.getName())) || "",
      source: (pi && pi.name) || "",
      start: secs(st), end: secs(en), startTicks: ticksOf(st), endTicks: ticksOf(en),
    });
  }
  return out.filter((c) => c.start !== null && c.end !== null);
}

// markers as plain objects; `mk` keeps the live Marker for writing
async function readMarkers(seq) {
  const m = await ppro.Markers.getMarkers(seq);
  const list = m.getMarkers();
  const out = list.map((mk) => {
    const st = mk.getStart(), du = mk.getDuration();
    let color = 0;
    try { color = typeof mk.getColorIndex === "function" ? Number(mk.getColorIndex()) || 0 : 0; } catch (e) { /* older build */ }
    return {
      mk, name: mk.getName() || "", comments: mk.getComments() || "", color,
      start: secs(st), duration: secs(du) || 0,
      startTicks: ticksOf(st), endTicks: (ticksOf(st) !== null && ticksOf(du) !== null) ? addTicks(ticksOf(st), ticksOf(du)) : null,
    };
  }).filter((x) => x.start !== null);
  out.sort((a, b) => a.start - b.start);
  out.markersObj = m;
  return out;
}

async function fillTrackSelect(seq) {
  const n = await seq.getVideoTrackCount();
  const a = [];
  for (let i = 0; i < n; i++) a.push('<option value="' + i + '">V' + (i + 1) + "</option>");
  $("selTarget").innerHTML = a.join("");
  if (cfg.target >= n) cfg.target = 0;
  $("selTarget").value = String(cfg.target);
  trackCount = n;
  for (const sel of $$(".tracksel")) { const keep = sel.value; sel.innerHTML = a.join(""); if (keep !== "" && Number(keep) < n) sel.value = keep; }
}
let trackCount = 0;
// The cut is the video track with the most clips.
async function autoPickTrack(seq) {
  const n = await seq.getVideoTrackCount();
  let cut = 0, best = -1;
  for (let i = 0; i < n; i++) {
    const tr = await safe(() => seq.getVideoTrack(i));
    const items = tr ? await safe(() => tr.getTrackItems(TRACK_CLIP(), false)) : null;
    const c = items ? items.length : 0;
    if (c <= best) continue;
    // the shot ID overlay track can hold hundreds of clips too: it is never the cut
    if (c && Core.overlayCode(await safe(() => items[Math.floor(c / 2)].getName()))) continue;
    best = c; cut = i;
  }
  setCutTrack(cut, seq.name);
  log("Cut = V" + (cut + 1) + " (" + plural(best, "clip") + ")");
}
// the cut track is remembered per sequence
function setCutTrack(t, seqName) {
  cfg.target = Number(t) || 0;
  cfg.targetSeq = cfg.targetSeq || {};
  cfg.targetSeq[seqName || $("seqName").textContent] = cfg.target; saveCfg();
  $("selTarget").value = String(cfg.target);
  $("cutInfo").textContent = "Shots are read from the cut on V" + (cfg.target + 1) + ".";
}

// the target box: active sequence + what is in it
async function refreshSeq() {
  try {
    const project = await ppro.Project.getActiveProject();
    const seq = project ? await project.getActiveSequence() : null;
    $("seqName").textContent = seq ? seq.name : (project ? "No active sequence" : "No project open");
    if (!seq) { $("seqMeta").textContent = "Open a sequence, then ↻"; seqMarkers = []; updateViewAll(); return null; }
    const ctx = await getCtx(); ctxCache = ctx;
    seqKey = seqId(seq);
    await fillTrackSelect(seq);
    const knownCut = cfg.targetSeq ? cfg.targetSeq[seq.name] : undefined;
    if (knownCut === undefined || knownCut === null || knownCut >= trackCount) { try { await autoPickTrack(seq); } catch (e) { log("auto-pick track failed: " + errMsg(e)); } }
    else setCutTrack(knownCut, seq.name);
    seqMarkers = await readMarkers(seq);
    const shots = seqMarkers.filter((m) => Act.fields(m).shot).length;
    const io = await inOut(seq);
    probeAt = secs(await safe(() => seq.getPlayerPosition()));
    $("seqMeta").textContent = plural(seqMarkers.length, "marker") + " · " + shots + " with a shot code" + (io ? " · In " + tc(ctx, io.in) + " Out " + tc(ctx, io.out) : "");
    seqRange = io;
    await refreshUsed(ctx, seqMarkers);
    try { await pickPngTrack(ctx, false); } catch (e) { log("overlay track: " + errMsg(e)); }
    updateViewAll(); updateSample(); numberProposal(); renderProposal(); updatePngUi();
    return seq;
  } catch (e) { $("seqName").textContent = "Unavailable"; $("seqMeta").textContent = errMsg(e); return null; }
}
let seqRange = null;

// ------------------------------------------------------------------ pages, tabs, text size
// the page a first run lands on (Add \u203A New shots); a saved page wins
const PAGE_DEFAULT = "newcodes";
function pageEl(name) { return document.getElementById("pg-" + name); }
// add/remove a class without classList.toggle's second argument (kept simple for UXP)
function cls(el, name, on) { if (!el) return; if (on) el.classList.add(name); else el.classList.remove(name); }
function currentPage() { return cfg.page || PAGE_DEFAULT; }
function showPage(name) {
  name = canonPage(name);
  if (!pageEl(name)) name = PAGE_DEFAULT;
  const same = cfg.page === name; cfg.page = name; saveCfg();
  for (const p of $$(".page")) cls(p, "hidden", p.getAttribute("data-page") !== name);
  const el = pageEl(name);
  $("pgTitle").textContent = el.getAttribute("data-title");
  $("pgSub").textContent = el.getAttribute("data-sub");
  const sec = el.getAttribute("data-sec");
  cls($("target"), "hidden", sec === "SETUP");
  const verb = el.getAttribute("data-verb");
  cls($("actShared"), "hidden", !verb);
  if (verb) {
    cls($("rowSetColor"), "hidden", name === "matchlist" || name === "colours");
    if (name === "colours") { const el2 = pageEl(name), v = (c) => el2.querySelector(".f-" + c).value; if (!v("locColor") && !v("spanColor") && !v("inhColor")) colourDefaults(); }
  }
  if (name === "overlays") updatePngUi();
  renderNav(name);
  if (!same) {
    $("results").classList.add("hidden");
    showStatus("");
    try { $("body").scrollTop = 0; } catch (e) { /* not scrollable yet */ }
  }
  if (name === "edittext") showEditMode();
  updateViewAll(); updateSample();
  if (verb && !busy) rereadMarkers();
}
// quick re-read of the markers (a colour or name may have been changed in Premiere since)
async function rereadMarkers() {
  try {
    const ctx = await getCtx(); ctxCache = ctx;
    seqMarkers = await readMarkers(ctx.seq);
    seqRange = await inOut(ctx.seq);
    updateViewAll(); updateSample();
  } catch (e) { /* no sequence: the target box already says so */ }
}
// four tabs, each with its own row of sub-pages
const NAV = [
  { key: "ADD", label: "Add", pages: ["newcodes", "overlays"] },
  { key: "SHOTS", label: "Shots", pages: ["shots", "captions"] },
  { key: "BATCH", label: "Batch", pages: ["colours", "cleannames", "edittext", "matchlist", "platenames"] },
  { key: "SETUP", label: "Setup", pages: ["shotid", "rules", "log", "about"] }
];
const lastInTab = {};
function renderNav(name) {
  if (!pageEl(name)) name = PAGE_DEFAULT;
  const tab = NAV.find((t) => t.pages.includes(name)) || NAV[0];
  lastInTab[tab.key] = name;
  const tabs = $("tabs"), subs = $("subs");
  // the nav already shows this page: keep the elements (a rebuild on blur swallows the first click) and only refresh the chip titles
  if (tabs.firstChild && subs.getAttribute("data-for") === name) {
    const chips = Array.from(subs.children);
    tab.pages.filter((pg) => pageEl(pg)).forEach((pg, k) => { const t = pageEl(pg).getAttribute("data-title"); if (chips[k] && chips[k].textContent !== t) chips[k].textContent = t; });
    return;
  }
  subs.setAttribute("data-for", name);
  tabs.innerHTML = ""; subs.innerHTML = "";
  tabs.setAttribute("role", "tablist"); subs.setAttribute("role", "tablist");
  for (const t of NAV) {
    const d = document.createElement("div");
    d.className = "tab" + (t === tab ? " on" : ""); d.textContent = t.label; d.setAttribute("role", "tab"); d.setAttribute("aria-selected", String(t === tab));
    d.addEventListener("click", () => showPage(pageEl(lastInTab[t.key]) ? lastInTab[t.key] : t.pages[0]));
    tabs.appendChild(d);
  }
  for (const pg of tab.pages) {
    const pe = pageEl(pg); if (!pe) continue;
    const d = document.createElement("div");
    d.className = "navchip" + (pg === name ? " on" : ""); d.textContent = pe.getAttribute("data-title"); d.setAttribute("role", "tab"); d.setAttribute("aria-selected", String(pg === name));
    d.addEventListener("click", () => showPage(pg));
    subs.appendChild(d);
  }
  cls(subs, "hidden", tab.pages.length < 2);
  // a tall chip row scrolls: keep the active chip in view
  const on = subs.querySelector(".on"); if (on) subs.scrollTop = Math.max(0, on.offsetTop - subs.offsetTop - 4);
}
const REM_PX = 16;       // one rem at 100 %
let cssSrc = null;       // the style sheet as written, in rem
const SIZES = [85, 100, 120, 140];   // Small, Normal, Large, Extra large (Setup › About)
function setZoom(z) {
  // any other saved value snaps to the nearest of the four sizes
  const want = Number(z) || 100;
  cfg.zoom = SIZES.reduce((best, s) => Math.abs(s - want) < Math.abs(best - want) ? s : best, 100); saveCfg();
  // Premiere's rem is always 16 px, whatever the root font size: the style sheet (and the few inline styles in
  // rem) are rewritten in px for the zoom
  const k = REM_PX * cfg.zoom / 100;
  const toPx = (t) => String(t).replace(/(-?\d*\.?\d+)rem/g, (m, n) => (Math.round(Number(n) * k * 100) / 100) + "px");
  const old = $("css");
  if (cssSrc === null) cssSrc = old.textContent;
  // a fresh style element, and the panel taken out of the page for a moment: Premiere otherwise leaves some
  // elements at their old size
  const st = document.createElement("style");
  st.id = "css"; st.textContent = toPx(cssSrc);
  old.parentNode.replaceChild(st, old);
  // the panel is taken out of the page and put straight back, so every element is measured again (in one go:
  // nothing else may run while it is out)
  const app = $("app"), home = app.parentNode, after = app.nextSibling, top = $("body").scrollTop;
  try { home.removeChild(app); home.insertBefore(app, after); } catch (e) { if (!app.parentNode) home.appendChild(app); }
  try { $("body").scrollTop = top; } catch (e) { /* not scrollable yet */ }
  fitKey = "";
  for (const e of $$("[style]")) {
    const src = e.getAttribute("data-rem") || e.getAttribute("style") || "";
    if (!/rem/.test(src)) continue;
    e.setAttribute("data-rem", src); e.setAttribute("style", toPx(src));
  }
  for (const b of $$("#sizeBtns [data-zoom]")) cls(b, "on", Number(b.getAttribute("data-zoom")) === cfg.zoom);
  fitWidth();
}
// The look (Setup › About › Style): "daddy" is the ornate one (crest band, filigree frame, chrome buttons), "plain" the
// flat one. It is a class on #app; every ornate rule in the style sheet sits under #app.style-daddy and the ornament
// pictures are hidden without it. Anything else that was saved counts as "daddy".
const STYLES = ["daddy", "plain"];
function setStyle(s) {
  cfg.style = s === "plain" ? "plain" : "daddy"; saveCfg();
  for (const k of STYLES) cls($("app"), "style-" + k, k === cfg.style);
  for (const b of $$("#styleBtns [data-style]")) cls(b, "on", b.getAttribute("data-style") === cfg.style);
}
// A narrow panel, or a big zoom on a small one, gets a stacked layout. The width is measured in rem, so the zoom
// counts too; it is checked on resize and on a slow timer, for hosts that do not send resize events.
let fitKey = "";
function fitWidth() {
  const fs = REM_PX * (cfg.zoom || 100) / 100;
  const px = $("app").clientWidth || window.innerWidth || 400;
  const k = px + "/" + fs;
  if (k === fitKey) return;
  fitKey = k;
  cls($("app"), "snug", px / fs < 40); cls($("app"), "mid", px / fs < 36); cls($("app"), "narrow", px / fs < 30); cls($("app"), "tiny", px / fs < 21);
  // the Daddy style's crest band is sized in px (it does not grow with the text), so it steps back by the width in px
  cls($("app"), "cw-mid", px < 580); cls($("app"), "cw-narrow", px < 480); cls($("app"), "cw-tiny", px < 290);
  try { if (currentPage() === "overlays") updatePngUi(); } catch (e) { /* not ready yet */ }
}
try { window.addEventListener("resize", fitWidth); } catch (e) { /* no resize events here */ }
setInterval(fitWidth, 800);

function fillColorSelects() {
  for (const s of $$(".colorsel")) {
    const first = s.getAttribute("data-all") ? '<option value="all">' + esc(s.getAttribute("data-all")) + "</option>"
      : '<option value="">' + esc(s.getAttribute("data-nochange") || "no change") + "</option>";
    s.innerHTML = first + Act.COLORS.map((c) => '<option value="' + c.i + '">' + c.name + "</option>").join("");
  }
  buildSwatches();
  for (const s of $$(".fieldsel")) {
    s.innerHTML = '<option value="">Choose…</option>' + Object.keys(Act.FIELDS).map((k) => '<option value="' + k + '">' + Act.FIELDS[k] + "</option>").join("");
  }
}

// Every colour dropdown is shown as a row of swatches; the (hidden) select still holds the value.
function buildSwatches() {
  for (const s of $$(".colorsel")) {
    if (s.nextSibling && s.nextSibling.className === "swatches") continue;
    const box = document.createElement("div");
    box.className = "swatches";
    const first = s.options && s.options[0] ? s.options[0] : null;
    const mk = (value, title, hex) => {
      const d = document.createElement("span");
      d.className = "sw" + (hex ? "" : " none");
      d.setAttribute("data-v", value); d.setAttribute("title", title);
      if (hex) d.style.background = hex; else d.textContent = "–";
      d.addEventListener("click", () => { s.value = value; afterColorPick(); });
      box.appendChild(d);
    };
    mk(first ? first.value : "", first ? first.textContent : "No change", null);
    for (const c of Act.COLORS) mk(String(c.i), c.name, c.hex);
    const nm = document.createElement("span"); nm.className = "swname"; box.appendChild(nm);
    s.parentNode.insertBefore(box, s.nextSibling);
    s.classList.add("hidden");
  }
  syncSwatches();
}
function syncSwatches() {
  for (const s of $$(".colorsel")) {
    const box = s.nextSibling;
    if (!box || box.className !== "swatches") continue;
    let label = "";
    for (const d of $$(".sw", box)) { const on = d.getAttribute("data-v") === String(s.value); cls(d, "on", on); if (on) label = d.getAttribute("title"); }
    const nm = box.querySelector(".swname"); if (nm) nm.textContent = label;
  }
}
function afterColorPick() { syncSwatches(); readNumInputs(); renderProposal(); updateSample(); }
function colourDefaults() {
  const el = pageEl("colours");
  el.querySelector(".f-locColor").value = cfg.colLoc; el.querySelector(".f-spanColor").value = cfg.colSpan; el.querySelector(".f-inhColor").value = cfg.colInh;
  syncSwatches();
}

// ------------------------------------------------------------------ results block (every page)
// lines: [{ kind: ok|err|warn|"", text }]; links: [{ label, fn }]
// the undo link in the sequence strip: there whenever this panel has something it can put back
function syncUndo() {
  const l = $("undoLink");
  cls(l, "hidden", !lastUndo);
  l.textContent = lastUndo ? "Undo " + String(lastUndo.label).replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase()) : "";
}
function showResult(lines, links) {
  syncUndo();
  $("results").classList.remove("hidden");
  $("resBody").innerHTML = "<ul>" + lines.map((l) => '<li class="' + (l.kind || "") + '">' + esc(l.text) + "</li>").join("") + "</ul>";
  const a = $("resAfter");
  a.innerHTML = "";
  for (const l of links || []) {
    const s = document.createElement("span");
    s.className = "link"; s.textContent = l.label;
    s.addEventListener("click", l.fn);
    a.appendChild(s);
  }
  lastResult = lines.map((l) => (l.kind ? l.kind + ": " : "") + l.text);
  // the results sit right after the button that was pressed: bring them into view
  placeResults();
  try { $("results").scrollIntoView({ block: "nearest" }); } catch (e) { /* no scrolling here */ }
}
// the button pressed last (a run started by the remote control has no click: its page's own action button is used)
let lastBtn = null;
document.addEventListener("click", (e) => { const b = e.target && e.target.closest ? e.target.closest(".pill:not(.seg)") : null; if (b) lastBtn = b; }, true);
function placeResults() {
  try {
    const shown = (x) => x && x.isConnected !== false && !x.closest(".hidden") && x.getClientRects().length > 0;
    let btn = shown(lastBtn) ? lastBtn : null;
    if (!btn) { const pg = pageEl(currentPage()); btn = pg && pg.getAttribute("data-verb") ? $("btnAct") : (pg ? $$(".pill.primary", pg).pop() : null); }
    const anchor = btn ? (btn.closest(".go, .frow") || btn) : null;
    if (anchor && anchor.parentNode && anchor.nextSibling !== $("results")) anchor.parentNode.insertBefore($("results"), anchor.nextSibling);
  } catch (e) { /* leave the results where they are */ }
}

// ------------------------------------------------------------------ change list
// Kept only because many call sites still call it: the change list under the form replaced the old marker pop-up.
function updateViewAll() {}

// ------------------------------------------------------------------ bulk marker actions
// read the form of an action page into an actions.js spec
// Edit text is one page with four modes (findreplace, add, case, replace); each mode name still opens that page in that mode.
// Names used by earlier builds (in saved settings and old command files) are read as their new names.
const EDIT_MODES = ["findreplace", "add", "case", "replace"];
const LEGACY_NAMES = { substitute: "findreplace", multifind: "matchlist", turnover: "platenames", tidy: "cleannames" };
function editMode() { const m = LEGACY_NAMES[cfg.editMode] || cfg.editMode; return EDIT_MODES.includes(m) ? m : "findreplace"; }
function canonPage(name) {
  name = LEGACY_NAMES[name] || name;
  if (EDIT_MODES.includes(name)) { cfg.editMode = name; return "edittext"; }
  return name;
}
function showEditMode() {
  for (const m of $$("#pg-edittext .mode")) cls(m, "hidden", m.getAttribute("data-mode") !== editMode());
  for (const b of $$("#editModes .seg")) cls(b, "on", b.getAttribute("data-mode") === editMode());
}
// a field of a batch page: on Edit text, fields inside the active mode win, fields inside other modes are ignored
function pickField(name, key) {
  const el = pageEl(name);
  const inMode = (x) => { for (let p = x.parentNode; p && p !== el; p = p.parentNode) if (p.classList && p.classList.contains("mode")) return p; return null; };
  for (const x of el.querySelectorAll(".f-" + key)) { const m = inMode(x); if (!m || m.getAttribute("data-mode") === editMode()) return x; }
  return null;
}
// what a batch action is called on screen and in the log: its page title, or on Edit text the active mode button
function actionTitle(name) {
  name = canonPage(name);
  if (name === "edittext") { const b = document.querySelector('#editModes .seg[data-mode="' + editMode() + '"]'); if (b) return b.textContent; }
  const p = pageEl(name);
  return p ? p.getAttribute("data-title") : name;
}
function readSpec(name) {
  name = canonPage(name);
  const el = pageEl(name);
  const val = (k) => { const x = pickField(name, k); return x ? (x.type === "checkbox" ? x.checked : x.value) : undefined; };
  const spec = { action: name === "edittext" ? editMode() : name };
  for (const k of ["field", "prefix", "suffix", "to", "value", "find", "list", "addTag", "keepNotes", "locColor", "spanColor", "inhColor"]) { const v = val(k); if (v !== undefined) spec[k] = v; }
  const c = val("color"); spec.color = c === undefined ? "all" : c;
  spec.setColor = name === "matchlist" ? val("setColor") : name === "colours" ? "" : $("actSetColor").value;
  spec.range = $("actRange").checked ? seqRange : null;
  if ($("actRange").checked && !seqRange) spec.rangeMissing = true;
  return spec;
}
// the action button is a div (Premiere repaints real buttons): "disabled" is a flag + a class
function setActOff(off) { const b = $("btnAct"); b.disabled = !!off; cls(b, "dis", !!off); }
// The change list: every marker the action would change, one row each, with a tick box to leave a marker out.
let chgSkip = new Set(), chgKey = "", chgLast = null;
function chgId(c) { const m = seqMarkers[c.i]; return (m ? m.start.toFixed(3) : "") + "|" + (Act.isLocator(m || {}) ? "L" : "S") + "|" + c.before.name; }
function chgText(c) {
  const b = c.before, a = c.after, one = (t) => String(t || "").split("\n")[0];
  if (a.name !== b.name) return [b.name || "(no name)", a.name || "(no name)"];
  if (a.comments !== b.comments) return [one(b.comments) || "(no comments)", one(a.comments) || "(empty)"];
  return [Act.colorName(b.color), Act.colorName(a.color)];
}
function chgCount(r) { return r.changes.filter((c) => !chgSkip.has(chgId(c))).length; }
function chgButton(r) { const n = r.errors.length ? 0 : chgCount(r); $("btnAct").textContent = "Change " + n + " marker" + (n === 1 ? "" : "s"); setActOff(n === 0); }
const chgKeyOf = (name, spec) => name + "|" + JSON.stringify(spec);
function updateSample() {
  const name = currentPage();
  const el = pageEl(name);
  if (!el || !el.getAttribute("data-verb")) return;
  const spec = readSpec(name);
  const r = Act.plan(seqMarkers, spec);
  if (name === "matchlist") $("mfCount").textContent = "Codes listed: " + Act.parseList(el.querySelector(".f-list").value).length + (r.ignored.length ? " · " + plural(r.ignored.length, "line") + " with no shot code" : "");
  chgLast = r;
  const key = chgKeyOf(name, spec);
  if (key !== chgKey) { chgKey = key; chgSkip = new Set(); }
  // the hidden first-change spans feed the remote-control state
  const b = $("sampBefore"), a = $("sampAfter");
  if (r.errors.length) { b.textContent = "–"; a.textContent = r.errors[0]; }
  else if (!r.sample) { b.textContent = "–"; a.textContent = "Nothing would change"; }
  else { b.textContent = '"' + r.sample.before + '"'; a.textContent = '"' + r.sample.after + '"'; }
  const list = $("chgList");
  list.innerHTML = "";
  const hintRow = (t) => { const d = document.createElement("div"); d.className = "hint pad"; d.textContent = t; list.appendChild(d); };
  if (r.errors.length) hintRow(r.errors[0]);
  else if (!r.changes.length) hintRow("Nothing would change.");
  else {
    for (const c of r.changes.slice(0, 300)) {
      const id = chgId(c), t = chgText(c);
      const row = document.createElement("div");
      row.className = "row" + (chgSkip.has(id) ? " off" : "");
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = !chgSkip.has(id); cb.setAttribute("data-id", id);
      cb.addEventListener("change", () => {
        if (cb.checked) chgSkip.delete(id); else chgSkip.add(id);
        cls(row, "off", !cb.checked);
        chgButton(r);
      });
      const dot = document.createElement("span");
      dot.className = "dot"; dot.style.background = (Act.COLORS[c.before.color] || Act.COLORS[0]).hex;
      const txt = document.createElement("span");
      txt.className = "code"; txt.textContent = t[0] + " → " + t[1]; txt.setAttribute("title", t[0] + " → " + t[1]);
      row.appendChild(cb); row.appendChild(dot); row.appendChild(txt);
      list.appendChild(row);
    }
    if (r.changes.length > 300) hintRow("… and " + (r.changes.length - 300) + " more, all included");
  }
  $("sampCount").textContent = [r.errors.length || !r.notFound.length ? "" : r.notFound.length + " not found", r.errors.length || !r.dupes.length ? "" : plural(r.dupes.length, "code") + " on more than one marker"].filter(Boolean).join(" · ");
  if (spec.rangeMissing) $("sampCount").textContent = "No In and Out on the sequence: set them, then ↻";
  chgButton(r);
  syncSwatches();
}
for (const [id, all] of [["chgAll", true], ["chgNone", false]]) {
  $(id).addEventListener("click", () => { chgSkip = new Set(all || !chgLast ? [] : chgLast.changes.map(chgId)); updateSample(); });
}

// write planned changes; returns how many were applied. Markers are matched again right now by time + text,
// so a marker edited by hand since the read is left alone (reported as skipped).
async function applyChanges(ctx, changes, label) {
  const live = await readMarkers(ctx.seq);
  const used = new Set();
  const todo = [], missed = [];
  for (const c of changes) {
    const at = seqMarkers[c.i];
    const want = c.before;
    // same start, same kind (a spanner and its locator can share name and comments), same text
    const hit = live.find((m) => !used.has(m) && Math.abs(m.start - (at ? at.start : m.start)) < 1e-3 && (!at || Act.isLocator(m) === Act.isLocator(at)) && m.name === want.name && m.comments === want.comments);
    if (!hit) { missed.push(c); continue; }
    used.add(hit); todo.push({ c, m: hit });
  }
  if (!todo.length) return { applied: 0, missed };
  transact(ctx.project, () => {
    const acts = [];
    for (const { c, m } of todo) {
      if (c.after.name !== c.before.name) acts.push(m.mk.createSetNameAction(c.after.name));
      if (c.after.comments !== c.before.comments) acts.push(m.mk.createSetCommentsAction(c.after.comments));
      if (c.after.color !== c.before.color && typeof m.mk.createSetColorByIndexAction === "function") acts.push(m.mk.createSetColorByIndexAction(Number(c.after.color)));
    }
    return acts;
  }, label + " (" + plural(todo.length, "marker") + ")");
  return { applied: todo.length, missed };
}

async function runAction(nameArg) {
  const name = canonPage(nameArg || currentPage());
  const title = actionTitle(name);
  return withBusy(title, async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    seqMarkers = await readMarkers(ctx.seq);
    seqRange = await inOut(ctx.seq);
    const spec = readSpec(name);
    if (spec.rangeMissing) throw new Error("Set an In and an Out point on the sequence first");
    const r = Act.plan(seqMarkers, spec);
    if (r.errors.length) throw new Error(r.errors.join("; "));
    // markers the user unticked in the change list stay as they are (only when the form still says what the list was built from)
    if (chgKey === chgKeyOf(name, spec)) r.changes = r.changes.filter((c) => !chgSkip.has(chgId(c)));
    if (!r.changes.length) {
      showResult([{ kind: "warn", text: "Nothing to change." }].concat(r.notFound.length ? [{ kind: "warn", text: "Not found (" + r.notFound.length + "): " + r.notFound.join(", ") }] : []).concat(r.ignored.length ? [{ kind: "warn", text: "No shot code on these lines: " + r.ignored.join(", ") }] : []),
        []);
      setStatus(title + ": nothing to change");
      return;
    }
    const { applied, missed } = await applyChanges(ctx, r.changes, title);
    // each change remembers where its marker was and what kind it was: the undo finds it again by that
    const done = r.changes.filter((c) => !missed.includes(c)).map((c) => Object.assign({}, c, { start: seqMarkers[c.i].start, loc: Act.isLocator(seqMarkers[c.i]) }));
    lastUndo = { label: title, changes: done, page: name, seqKey: seqId(ctx.seq), seqName: ctx.seq.name };
    const lines = [{ kind: "ok", text: "Done: " + plural(applied, "marker") + " updated." }];
    for (const c of done.slice(0, 4)) lines.push({ kind: "", text: (c.before.name || "(no name)").replace(/\s+/g, " ").slice(0, 48) + "  →  " + (c.after.name !== c.before.name ? (c.after.name || "").replace(/\s+/g, " ").slice(0, 48) : c.after.color !== c.before.color ? Act.colorName(c.after.color) : "comments changed") });
    if (done.length > 4) lines.push({ kind: "", text: "… and " + (done.length - 4) + " more (see the log)" });
    if (missed.length) lines.push({ kind: "warn", text: plural(missed.length, "marker") + " changed since the read and " + (missed.length === 1 ? "was" : "were") + " left alone: ↻ and run again" });
    if (r.notFound.length) lines.push({ kind: "warn", text: "Not found (" + r.notFound.length + "): " + r.notFound.join(", ") });
    if (r.dupes.length) lines.push({ kind: "warn", text: "On more than one marker: " + r.dupes.join(", ") });
    if (r.ignored.length) lines.push({ kind: "warn", text: "No shot code on these lines: " + r.ignored.join(", ") });
    showResult(lines, [{ label: "Undo this", fn: () => undoLast() }]);
    for (const c of done) log("  " + (c.before.name || "(no name)").replace(/\s+/g, " ").slice(0, 70) + "  ->  " + c.after.name.replace(/\s+/g, " ").slice(0, 70) + (c.after.color !== c.before.color ? " [" + Act.colorName(c.after.color) + "]" : ""));
    setStatus(title + ": " + plural(applied, "marker") + " updated. Edit › Undo in Premiere or the undo link puts them back.");
    seqMarkers = await readMarkers(ctx.seq);
    updateSample();
  });
}

async function undoLast() {
  if (!lastUndo) { setStatus("Nothing to undo from this panel"); return; }
  return withBusy("undo", async () => {
    const ctx = await getCtx(); ctxCache = ctx;
    const u = lastUndo;
    // the undo belongs to the sequence the action ran on: on another one it would edit the wrong markers
    if (u.seqKey && u.seqKey !== seqId(ctx.seq)) { setStatus('The last action was on "' + u.seqName + '". Make that sequence active to undo it.'); return; }
    seqMarkers = await readMarkers(ctx.seq);
    let undone = 0, missed = 0, removed = 0;
    if (u.changes && u.changes.length) {
      // find each marker again by start time, kind and the text the action left on it; a marker is never used twice
      const inv = Act.undoMatches(seqMarkers, u.changes);
      missed += u.changes.length - inv.length;
      const r = await applyChanges(ctx, inv, "undo " + u.label);
      undone += r.applied; missed += r.missed.length;
    }
    if (u.added && u.added.length) {
      const live = await readMarkers(ctx.seq);
      const claimed = new Set();
      const kill = [];
      for (const a of u.added) {
        const m = live.find((x) => !claimed.has(x) && x.name === a.name && Math.abs(a.start - x.start) < 1e-3 && (a.loc === undefined || Act.isLocator(x) === !!a.loc));
        if (m) { claimed.add(m); kill.push(m); }
      }
      if (kill.length) {
        transact(ctx.project, () => kill.map((m) => live.markersObj.createRemoveMarkerAction(m.mk)), "undo " + u.label + " (remove " + kill.length + ")");
        removed = kill.length;
      }
      missed += u.added.length - kill.length;
    }
    let pngOff = 0, pngWhy = "";
    if (u.overlays && u.overlays.placed && u.overlays.placed.length) {
      // the markers are already back: a failure here must say so, not stop half way
      try {
        const on = await readClips(ctx.seq, u.overlays.track);
        const kill = on.filter((c) => u.overlays.placed.some((p) => p.name === c.name && Math.abs(p.start - c.start) < 1e-3));
        if (kill.length) pngOff = await removeTrackClips(ctx, kill.map((c) => c.ti), "undo " + u.label + " (remove " + kill.length + " PNG overlays)");
        missed += u.overlays.placed.length - kill.length;
      } catch (e) { pngWhy = errMsg(e); log("Undo: PNG overlays not removed: " + pngWhy); }
    }
    lastUndo = null;
    const parts = [];
    if (undone) parts.push(plural(undone, "marker") + " put back");
    if (removed) parts.push(removed + " new " + plw(removed, "marker") + " removed");
    if (pngOff) parts.push(plural(pngOff, "PNG overlay") + " taken off V" + (u.overlays.track + 1));
    showResult([{ kind: "ok", text: "Undone: " + (parts.join(", ") || "nothing to put back") + "." }]
      .concat(pngOff ? [{ kind: "", text: "The PNG files and their bin items were left where they are." }] : [])
      .concat(pngWhy ? [{ kind: "warn", text: "Markers are back, but the PNG overlays could not be removed: " + pngWhy }] : [])
      .concat(missed ? [{ kind: "warn", text: missed + " could not be matched and were left as they are" }] : []),
      []);
    setStatus("Undo " + u.label + ": " + (parts.join(", ") || "nothing") + (missed ? ", " + missed + " not matched" : ""));
    await refreshSeq();
  });
}

function clearOptions(name) {
  name = canonPage(name);
  const el = pageEl(name);
  for (const x of el.querySelectorAll("input[type=text], textarea")) x.value = "";
  for (const x of el.querySelectorAll("input[type=checkbox]")) x.checked = false;
  for (const x of el.querySelectorAll("select")) x.selectedIndex = 0;
  $("actSetColor").selectedIndex = 0; $("actRange").checked = false;
  if (name === "colours") colourDefaults();
  updateSample();
}

// ------------------------------------------------------------------ shot list (scan) + captions
async function computeJobs(ctx) {
  const clips = await readClips(ctx.seq, cfg.target);
  const markers = await readMarkers(ctx.seq);
  const p = Core.planJobs({ clips, markers, overlays: [], source: cfg.source });
  if (cfg.rangeOnly) { const io = await inOut(ctx.seq); if (io) p.jobs = p.jobs.filter((j) => Core.overlaps(j.start, j.end, io.in, io.out)); }
  return { p, clips, markers };
}
// flags worth a look: a locator-only shot is normal, so that note is not one of them
const realFlags = (j) => (j.flags || []).filter((f) => !/^zero-length marker/.test(f));
function renderPlan() {
  const el = $("plan");
  cls(el, "hidden", !plan);
  if (!plan) return;
  const rows = plan.jobs.map((j) => {
    const real = realFlags(j), loc = j.origin === "marker";
    return '<div class="row"><span class="tag ' + (real.length ? "flag" : loc ? "loc" : j.state) + '">' + (real.length ? "check" : j.state === "dup" ? "same span" : loc ? "locator" : "ok") + '</span><div style="flex:1;min-width:0"><div class="code">' + esc(j.code) +
      '</div>' + (real.length ? '<div class="note" style="color:#F2C062">' + esc(real.join("; ")) + "</div>" : "") + '</div><span class="tc">' + esc(tc(null, j.start)) + "</span></div>";
  });
  for (const s of plan.skipped.filter((x) => Core.findShotCode(x.what))) rows.push('<div class="row"><span class="tag skip">skip</span><span class="code">' + esc(s.what) + '</span><span class="tc">' + esc(s.why) + "</span></div>");
  el.innerHTML = rows.join("") || '<div class="hint" style="padding:0.5rem">No shot codes found. Check "cut is on" and "read codes from".</div>';
}
async function scan() {
  return withBusy("Scan", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    await fillTrackSelect(ctx.seq);
    const { p, clips, markers } = await computeJobs(ctx);
    plan = p; renderPlan();
    const flagged = p.jobs.filter((j) => realFlags(j).length).length;
    const locOnly = p.jobs.filter((j) => j.origin === "marker").length;
    const lost = p.skipped.filter((s) => Core.findShotCode(s.what));
    const lines = [{ kind: "ok", text: plural(p.jobs.length, "shot code") + " on " + plural(clips.length, "clip") + " + " + plural(markers.length, "marker") + "." }];
    if (flagged) lines.push({ kind: "warn", text: flagged + " to check (marked in the list)." });
    if (locOnly) lines.push({ kind: "", text: locOnly + " have a locator but no spanner: their length is the clip under the locator." });
    if (lost.length) lines.push({ kind: "warn", text: lost.length + " coded " + plw(lost.length, "marker") + " left out of the captions: " + lost.map((s) => s.what.replace(/^marker /, "")).join(", ") });
    showResult(lines, [{ label: "Export captions", fn: () => { showPage("captions"); } }]);
    setStatus("Found " + plural(p.jobs.length, "shot code") + " on " + plural(clips.length, "clip") + " + " + plural(markers.length, "marker") + ": " + plural(p.jobs.filter((j) => j.state === "dup").length, "duplicate span") + ", " + p.skipped.length + " skipped.");
    if (lost.length) log("Not in the captions (" + lost.length + "): " + lost.map((s) => s.what.replace(/^marker /, "") + " (" + s.why + ")").join("; "));
  });
}
async function writeFileSmart(filename, text, types) {
  try {
    const file = await fsStore.getFileForSaving(filename, { types });
    if (!file) return { cancelled: true };
    await file.write(text);
    return { where: file.nativePath || file.name };
  } catch (e) { log("File picker failed: " + errMsg(e) + ", trying the plugin data folder"); }
  const folder = await fsStore.getDataFolder();
  const file = await folder.createFile(filename, { overwrite: true });
  await file.write(text);
  return { where: file.nativePath || ("plugin data folder/" + filename) };
}
// Writes a new file: a name that is already taken gets " 2", " 3"… before the extension, so an earlier export is never replaced.
async function writeToDesktop(filename, text) {
  const fs = require("fs"), os = require("os");
  const taken = (path) => { try { fs.readFileSync(path); return true; } catch (e) { return false; } };
  const dot = filename.lastIndexOf("."), stem = dot > 0 ? filename.slice(0, dot) : filename, ext = dot > 0 ? filename.slice(dot) : "";
  for (const d of [outDir(), os.homedir() + "/Desktop"]) {
    try {
      let name = filename;
      for (let n = 2; taken(d + "/" + name) && n < 100; n++) name = stem + " " + n + ext;
      fs.writeFileSync(d + "/" + name, text); return d + "/" + name;
    } catch (e) { /* next folder */ }
  }
  const res = await writeFileSmart(filename, text, ["srt"]);
  if (res.cancelled) throw new Error("Save cancelled");
  return res.where;
}
async function exportSrt() {
  return withBusy("Export captions", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    const { p } = await computeJobs(ctx);
    plan = p; renderPlan();
    if (!p.jobs.length) throw new Error("No shot codes found to export");
    const r = Core.toSRT(p.jobs, ctx.fps, ctx.df);
    // named after the sequence that was just read, keeping letters of any script (only characters a file name cannot hold go)
    const seqName = Core.safeName(ctx.seq.name || "sequence").slice(0, 60) || "sequence";
    const where = await writeToDesktop("ShotCodes_" + seqName + ".srt", r.text);
    const lines = [{ kind: "ok", text: "Wrote " + plural(r.count, "caption") + " to " + where }];
    if (r.trimmed.length) lines.push({ kind: "warn", text: r.trimmed.length + " shortened so they do not overlap the next shot" });
    if (r.merged.length) lines.push({ kind: "warn", text: plural(r.merged.length, "span") + (r.merged.length === 1 ? " carries" : " carry") + " two codes (both shown): " + r.merged.join(", ") });
    if (r.dropped.length) lines.push({ kind: "", text: plural(r.dropped.length, "repeat") + " of the same marker kept once" });
    showResult(lines, []);
    setStatus("Wrote " + plural(r.count, "caption") + " to " + where + (r.trimmed.length ? " · " + r.trimmed.length + " shortened" : "") + (r.merged.length ? " · " + plural(r.merged.length, "two-code span") : "") + (r.dropped.length ? " · " + plural(r.dropped.length, "repeat") + " dropped" : ""));
    if (r.merged.length) log("Two codes on one span: " + r.merged.join(", "));
    if (r.trimmed.length) log("Shortened (ran into the next shot): " + r.trimmed.join(", "));
  });
}

// ------------------------------------------------------------------ new shot codes
let proposal = [];          // rows waiting to become markers
let usedExtra = [];         // codes from a loaded Flow / ShotGrid export
let usedBase = new Set();   // everything known to be taken
let seqTimeline = [];       // [{ code, start }] of the coded markers, in the sequence
let seqEpisode = "";        // main episode of the active sequence's codes
let epOverride = "";        // "<ep>|<sequence>" once Create was clicked twice on a mismatch

function readNumInputs() {
  cfg.fmtPrefix = $("fmtPrefix").value.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "").replace(/^_+|_+$/g, "") || "SHOW";
  cfg.fmtEp = $("fmtEp").checked; cfg.fmtTag = $("fmtTag").checked;
  cfg.fmtTagLabel = $("fmtTagLabel").value.trim().toLowerCase() || "scene";
  cfg.tagNeighbour = $("tagNeighbour").checked;
  cfg.outDir = $("outDir").value.trim().replace(/\/+$/, "");
  applyFormat();
  // whole numbers, inside what a shot code can hold (2 to 8 digits); the boxes then show what is really used
  const whole = (id, dflt, lo, hi) => { const t = String($(id).value).trim(), n = Math.round(Number(t)); return t !== "" && isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
  cfg.ep = $("numEp").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  cfg.numStart = whole("numStart", 10, 0, 9999990);
  cfg.numStep = whole("numStep", 10, 1, 100000);
  cfg.numPad = whole("numPad", 4, 2, 8);
  cfg.numCont = $("chkCont").checked;
  cfg.numScope = $("chkScope").checked ? "episode" : "camera";
  cfg.defTag = Core.cleanTag($("defTag").value);
  cfg.rules = $("rules").value;
  cfg.numMode = $("numMode").value === "append" ? "append" : "slot";
  cfg.mkSpan = $("mkSpan").checked; cfg.mkLoc = $("mkLoc").checked; cfg.mkPng = $("mkPng").checked;
  cfg.colSpan = $("colSpan").value; cfg.colInh = $("colInh").value; cfg.colLoc = $("colLoc").value;
  cls($("appendOpts"), "hidden", cfg.numMode === "slot");
  for (const [id, v] of [["numEp", cfg.ep], ["numStart", cfg.numStart], ["numStep", cfg.numStep], ["numPad", cfg.numPad], ["defTag", cfg.defTag]]) if ($(id).value !== String(v)) $(id).value = String(v);
  updateFormatUi();
  saveCfg();
}
// what a row that cannot get a code is missing
const missingWhat = () => (cfg.fmtEp && !cfg.ep ? "episode" : tagLabel());
// the words next to a tick box: a plain text node after the box (Premiere dims text in a span inside a label)
function chkText(inputId, text) {
  const lab = $(inputId).parentNode;
  for (let n = lab.lastChild; n; n = n.previousSibling) if (n.nodeType === 3) { if (n.nodeValue !== text) n.nodeValue = text; return; }
  lab.appendChild(document.createTextNode(text));
}
// everything on screen that names the code format: the parts line, the labels, which rows show
function updateFormatUi() {
  const f = Core.getFormat(), L = tagLabel();
  const parts = [f.prefix];
  if (f.ep) parts.push("episode");
  if (f.tag) parts.push(L);
  parts.push("number");
  $("fmtChips").textContent = "Parts: " + parts.join(" · ");
  cls($("rowEp"), "hidden", !f.ep);
  for (const id of ["rowTagLabel", "rowDefTag", "rowNeighbour", "rowScope"]) cls($(id), "hidden", !f.tag);
  $("lblDefTag").textContent = L.charAt(0).toUpperCase() + L.slice(1) + " when nothing else gives one";
  chkText("tagNeighbour", "Use the " + L + " of the shot before it");
  chkText("chkScope", "One count for all shots (not one per " + L + ")");
  const pr = pageEl("rules");
  pr.setAttribute("data-title", L.charAt(0).toUpperCase() + L.slice(1) + " rules"); pr.setAttribute("data-sub", "The " + L + ", read from the clip name");
  // every link to the rules page carries the words on that page's chip
  for (const l of $$('.goto[data-goto="rules"]')) l.textContent = pr.getAttribute("data-title");
  if (currentPage() === "rules") { $("pgTitle").textContent = pr.getAttribute("data-title"); $("pgSub").textContent = pr.getAttribute("data-sub"); }
  $("pngFolderHint").textContent = "PNGs are written to <folder>/" + (f.ep ? "<episode>/" : "") + "Shot ID Images/<sequence> <date>/ and imported from there into the bin (the bin the track's PNGs already live in, if there is one).";
}
function detectEpisode(markers, seqName) {
  if (!cfg.fmtEp) return "";
  const count = {};
  for (const m of markers) {
    const pc = Core.parseCode(Core.findShotCode(m.name, m.comments));
    if (pc && pc.ep) count[pc.ep] = (count[pc.ep] || 0) + 1;
  }
  let best = "";
  for (const ep in count) if (!best || count[ep] > count[best]) best = ep;
  if (best) return best;
  // no codes yet: the number after the project code in the sequence name, when it is there (SHOW_101_…)
  const m = String(seqName || "").toUpperCase().match(new RegExp(Core.getFormat().prefix.replace(/[^A-Z0-9_]/g, "") + "[_ ]?(\\d{1,4})(?!\\d)"));
  return m ? m[1] : "";
}
// the middle part (scene…) of the coded shot just before a time in the cut, else of the first one after it
function neighbourTag(t) {
  if (!cfg.fmtTag || !cfg.tagNeighbour) return "";
  let before = null, after = null;
  for (const x of seqTimeline) {
    const pc = Core.parseCode(x.code);
    if (!pc || !pc.tag) continue;
    if (x.start <= t + 1e-3) { if (!before || x.start >= before.start) before = { start: x.start, tag: pc.tag }; }
    else if (!after || x.start < after.start) after = { start: x.start, tag: pc.tag };
  }
  return (before || after || { tag: "" }).tag;
}
async function refreshUsed(ctx, markersArg) {
  const markers = markersArg || await readMarkers(ctx.seq);
  const texts = [];
  for (const m of markers) texts.push(m.name, m.comments);
  rebuildUsed();   // the kept list, read with the code layout in force now
  usedBase = Core.usedCodeSet(texts, usedExtra);
  // cut order of the codes already in the sequence (for slot-in numbering)
  seqTimeline = [];
  for (const m of markers) { const c = Core.findShotCode(m.name, m.comments); if (c) seqTimeline.push({ code: c, start: m.start }); }
  // the Episode box follows the sequence, so a number left over from another cut is never used by mistake
  const seqName = ctx.seq.name;
  const ep = detectEpisode(markers, seqName);
  seqEpisode = ep;
  if (ep && (cfg.epSeq !== seqName || !$("numEp").value.trim())) {
    if ($("numEp").value.trim() !== ep) log("Episode set to " + ep + " from the codes in " + seqName);
    $("numEp").value = ep; cfg.ep = ep;
  }
  cfg.epSeq = seqName; saveCfg();
  return markers;
}
function numberProposal() {
  readNumInputs();
  const f = Core.getFormat(), L = tagLabel();
  const active = proposal.filter((r) => r.include).sort((a, b) => a.start - b.start);
  const items = active.map((r) => ({ tag: r.tag || cfg.defTag, code: r.preset || "", start: r.start }));
  const opts = { used: usedBase, ep: cfg.ep, start: cfg.numStart, step: cfg.numStep, pad: cfg.numPad, continueAfterMax: cfg.numCont, scope: cfg.numScope, timeline: seqTimeline };
  const slot = cfg.numMode !== "append";
  if (slot) Core.allocateSlots(items, opts); else Core.allocate(items, opts);
  active.forEach((r, i) => { r.finalCode = items[i].finalCode || ""; r.state = items[i].state || ""; });
  for (const r of proposal) if (!r.include) { r.finalCode = ""; r.state = ""; }
  // the sample: first queued code, or what the next shot would get
  const at = probeAt === null ? 1e12 : probeAt;
  const probeTag = cfg.defTag || neighbourTag(at) || sampleTag();
  const probe = slot ? Core.allocateSlots([{ tag: probeTag, start: at }], opts) : Core.allocate([{ tag: probeTag }], opts);
  const first = active.find((r) => r.finalCode);
  const ready = !f.ep || !!cfg.ep;
  $("numSample").textContent = first ? first.finalCode : (ready ? (probe[0].finalCode || "No free number here") + (slot ? "  · for a shot at the playhead" : "") : "Type the episode");
  $("idSample").textContent = Core.formatCode(cfg.ep || "101", cfg.defTag || sampleTag(), cfg.numStart || 10, cfg.numPad);
  const info = (active.length ? items.info : probe.info) || {};
  const epKey = f.ep ? cfg.ep : "";
  const digits = info.series && info.series[epKey];
  const perTag = f.tag && cfg.numScope === "camera";
  let txt = "";
  if (slot) {
    const who = perTag && info.key ? L + " " + info.key : (f.ep ? "episode " + cfg.ep : "this sequence");
    txt = !ready ? "" : info.run ? "Numbers go between the neighbours in cut order (" + (perTag && info.key ? who : "main run") + ": " + (info.run === 1 ? "one shot so far, " + info.first : info.first + " … " + info.last + ", " + info.run + " shots") + ")."
      : "No codes for " + who + " yet: starting at " + cfg.numStart + ".";
  } else if (ready && digits) {
    txt = "Codes here use " + digits + "-digit numbers. ";
    if (cfg.numCont && info.scope === "episode" && info.after[epKey] !== undefined) txt += "One count for all shots: next after " + info.after[epKey] + ".";
    else if (cfg.numCont && info.scope === "camera") txt += "Each " + L + " continues after its own highest number.";
    else txt += "Starting at " + cfg.numStart + ", skipping taken numbers.";
  } else if (ready) txt = "No codes found yet: starting at " + cfg.numStart + ".";
  // the digits setting against the codes already in the cut: new codes in another width read as different numbers downstream
  const seen = slot ? info.width : digits, pad = Number(cfg.numPad);
  const clash = !!(ready && seen && pad && (slot ? pad > seen : pad !== seen));
  if (clash) txt += " Check: the codes in this sequence have " + seen + " digits, but Setup › Shot codes is set to " + pad + ".";
  cls($("numInfo"), "warnc", clash);
  $("numInfo").textContent = txt;
}
const STATE_TEXT = { ok: "new", "needs-tag": "no tag", dup: "taken", "num-taken": "number taken", "bad-code": "bad code", "no-room": "no room" };
let probeAt = null;         // playhead time at the last read (the "next shot id" sample is for a shot there)
const rowNotes = (r) => Core.markerNotes("", r.note || "");
// the colour a new marker of this row gets (null = Premiere's default)
const rowColor = (r, kind) => { const v = kind === "locator" ? cfg.colLoc : (Act.isInHouse({ name: "", comments: r.note || "" }) ? cfg.colInh : cfg.colSpan); return v === "" || v === undefined || v === null ? null : Number(v); };
const hexOf = (i) => (i === null || !Act.COLORS[i]) ? "#3fcf6b" : Act.COLORS[i].hex;
const rowTagText = (r) => r.state === "needs-tag" ? "no " + missingWhat() : (STATE_TEXT[r.state] || (r.already ? "has " + r.already : ""));
// after a field edit only the cells that depend on it change: the box being typed in is never replaced, so it keeps focus
function updateProposalCells() {
  const rows = $$("#prop .qrow");
  if (rows.length !== proposal.length) { renderProposal(); return; }
  proposal.forEach((r, i) => {
    const row = rows[i];
    cls(row, "off", !r.include);
    const tag = row.querySelector(".tag"); if (tag) { tag.className = "tag " + (r.state || ""); tag.textContent = rowTagText(r); }
    const code = row.querySelector(".code"); if (code) code.textContent = r.finalCode || "";
    const dots = $$(".kdot", row); let k = 0;
    if (cfg.mkSpan && dots[k]) dots[k++].style.background = hexOf(rowColor(r, "spanner"));
    if (cfg.mkLoc && dots[k]) dots[k++].style.background = hexOf(rowColor(r, "locator"));
    const tg = row.querySelector(".tagin"); if (tg && document.activeElement !== tg && tg.value !== (r.tag || "")) tg.value = r.tag || "";
  });
}
function renderProposal() {
  const el = $("prop");
  if (!proposal.length) { el.innerHTML = '<div class="hint" style="padding:0.5rem">Nothing queued. Park on a shot and press "Clip at playhead".</div>'; return; }
  el.innerHTML = proposal.map((r, i) =>
    '<div class="qrow' + (r.include ? "" : " off") + '"><div class="l1"><input type="checkbox" data-i="' + i + '" data-k="inc"' + (r.include ? " checked" : "") + '>' +
    (cfg.fmtTag ? '<input class="tagin" type="text" data-i="' + i + '" data-k="tag" value="' + esc(r.tag || "") + '" placeholder="' + esc(cfg.defTag || tagLabel()) + '">' : "") +
    '<span class="tag ' + (r.state || "") + '">' + esc(rowTagText(r)) + '</span>' +
    '<div class="code">' + esc(r.finalCode || "") + '</div>' +
    (cfg.mkSpan ? '<span class="kdot" title="Spanner" style="background:' + hexOf(rowColor(r, "spanner")) + '"></span>' : "") +
    (cfg.mkLoc ? '<span class="kdot" title="Locator" style="background:' + hexOf(rowColor(r, "locator")) + '"></span>' : "") +
    '<span class="tc">' + esc(tc(null, r.start)) + '</span></div>' +
    '<input class="notein" type="text" data-i="' + i + '" data-k="note" value="' + esc(String(r.note || "").replace(/\s*\n\s*/g, "  ")) + '" placeholder="Notes and #hashtags (' + esc(r.origin) + ')"></div>').join("");
  for (const inp of el.querySelectorAll("input")) {
    inp.addEventListener("change", () => {
      const r = proposal[Number(inp.getAttribute("data-i"))];
      if (!r) return;
      const k = inp.getAttribute("data-k");
      if (k === "inc") r.include = inp.checked; else if (k === "note") r.note = inp.value.trim(); else r.tag = Core.cleanTag(inp.value);
      numberProposal(); updateProposalCells();
    });
  }
}
// rows: [{ start, end, startTicks, endTicks, sourceName, clipName, tag, preset, note, origin, rename }]
async function queueRows(ctx, rows) {
  ctxCache = ctx;
  const marks = await refreshUsed(ctx);
  const rules = Core.parseRules(cfg.rules);
  let added = 0, skipped = 0;
  const coded = [];
  for (const r of rows) {
    if (proposal.some((q) => Math.abs(q.start - r.start) < 1e-3 && Math.abs(q.end - r.end) < 1e-3)) { skipped++; continue; }
    // a clip whose span already carries a coded marker is queued unticked: a second code on one shot is rarely wanted
    const has = r.rename ? null : marks.find((m) => {
      if (!(m.duration > 0) || !Core.findShotCode(m.name, m.comments)) return false;
      const ov = Math.min(m.start + m.duration, r.end) - Math.max(m.start, r.start);
      return ov >= 0.5 * Math.min(m.duration, r.end - r.start);
    });
    const already = has ? Core.findShotCode(has.name, has.comments) : "";
    if (has) coded.push(already);
    proposal.push({
      seqKey, already,
      start: r.start, end: r.end, startTicks: r.startTicks || null, endTicks: r.endTicks || null,
      sourceName: r.sourceName || "", tag: Core.cleanTag(r.tag || Core.tagFromName(rules, r.sourceName, r.clipName) || neighbourTag(r.start)),
      preset: r.preset || "", note: r.note || "", origin: r.origin, rename: r.rename || null, include: !has, finalCode: "", state: "",
      locAt: (typeof r.locAt === "number" && r.locAt >= r.start && r.locAt < r.end) ? r.locAt : null, locAtTicks: r.locAtTicks || null, clipName: r.clipName || "",
    });
    added++;
  }
  proposal.sort((a, b) => a.start - b.start);
  numberProposal(); renderProposal();
  const noTag = proposal.filter((r) => r.include && r.state === "needs-tag").length;
  const bad = proposal.filter((r) => r.include && ["dup", "num-taken", "bad-code", "no-room"].includes(r.state)).length;
  setStatus("Queued " + plural(added, "shot") + (skipped ? ", " + skipped + " already in the list" : "") + (coded.length ? ". " + coded.length + " already have a shot code (" + coded.slice(0, 3).join(", ") + (coded.length > 3 ? ", …" : "") + "): left unticked, tick a row to add another" : "") + (noTag ? ". " + noTag + " need " + (missingWhat() === "episode" ? "the episode: type it on Add › New shots" : "a " + tagLabel() + ": type it in the row") : "") + (bad ? ". " + bad + " in red need a look" : "") + ".");
}
async function clipAtPlayhead(ctx) {
  const at = await ctx.seq.getPlayerPosition();
  const pos = secs(at);
  if (pos === null) throw new Error("Cannot read the playhead position");
  const c = Core.clipAt(await readClips(ctx.seq, cfg.target), pos);
  if (!c) throw new Error("No clip on V" + (cfg.target + 1) + " under the playhead");
  return { c, pos, posTicks: ticksOf(at) };
}
async function fromSelection() {
  return withBusy("Selected clips", async () => {
    const ctx = await ctxChecked();
    const sel = await ctx.seq.getSelection();
    const items = (sel && typeof sel.getTrackItems === "function") ? await sel.getTrackItems() : [];
    if (!items.length) throw new Error("Select one or more clips on the timeline first");
    const rows = [];
    for (const ti of items) {
      const st = await safe(() => ti.getStartTime()), en = await safe(() => ti.getEndTime());
      if (!st || !en) continue;
      const pi = await safe(() => ti.getProjectItem());
      const clipName = (await safe(() => ti.getName())) || "";
      if (Core.overlayCode(clipName)) continue;   // a shot ID PNG is not a shot to give a code to
      rows.push({ start: secs(st), end: secs(en), startTicks: ticksOf(st), endTicks: ticksOf(en),
        sourceName: (pi && pi.name) || "", clipName, origin: "selected clip" });
    }
    await queueRows(ctx, rows);
  });
}
async function fromHere() {
  return withBusy("Clip at playhead", async () => {
    const ctx = await ctxChecked();
    const { c, pos, posTicks } = await clipAtPlayhead(ctx);
    await queueRows(ctx, [{ start: c.start, end: c.end, startTicks: c.startTicks, endTicks: c.endTicks, sourceName: c.source, clipName: c.name, origin: "playhead clip", locAt: pos, locAtTicks: posTicks }]);
  });
}
async function fromRange() {
  return withBusy("In–Out", async () => {
    const ctx = await ctxChecked();
    const iT = await ctx.seq.getInPoint(), oT = await ctx.seq.getOutPoint();
    const i0 = secs(iT), o0 = secs(oT);
    if (i0 === null || o0 === null || o0 <= i0) throw new Error("Set an In and an Out point on the sequence first");
    const c = Core.clipAt(await readClips(ctx.seq, cfg.target), i0);
    await queueRows(ctx, [{ start: i0, end: o0, startTicks: ticksOf(iT), endTicks: ticksOf(oT), sourceName: c ? c.source : "", clipName: c ? c.name : "", origin: "In–Out" }]);
  });
}
async function fromUncodedMarkers() {
  return withBusy("Markers with no code", async () => {
    const ctx = await ctxChecked();
    const markers = await readMarkers(ctx.seq);
    const clips = await readClips(ctx.seq, cfg.target);
    const rows = [];
    for (const m of markers) {
      if (m.duration <= 0 || Core.findShotCode(m.name, m.comments)) continue;
      if (Act.isFrameIo(m)) continue;
      // a blank/uncoded marker that already shares its span with a coded one is left alone
      if (markers.some((o) => o !== m && Math.abs(o.start - m.start) < 1e-3 && Math.abs(o.duration - m.duration) < 1e-3 && Core.findShotCode(o.name, o.comments))) continue;
      const c = Core.clipAt(clips, m.start);
      rows.push({ start: m.start, end: m.start + m.duration, startTicks: m.startTicks, endTicks: m.endTicks,
        sourceName: c ? c.source : "", clipName: c ? c.name : "", note: Core.markerNotes(m.name, m.comments), origin: "marker",
        rename: { name: m.name, comments: m.comments, startTicks: m.startTicks, start: m.start, duration: m.duration } });
    }
    if (!rows.length) throw new Error("No spanning markers without a shot code");
    await queueRows(ctx, rows);
  });
}
async function fromCsv(pathArg) {
  return withBusy("Import CSV", async () => {
    const ctx = await ctxChecked();
    let f, text;
    if (typeof pathArg === "string") { text = require("fs").readFileSync(pathArg, "utf-8"); f = { name: pathArg.split("/").pop() }; }
    else {
      f = await fsStore.getFileForOpening({ types: ["csv", "tsv", "txt"] });
      if (!f) return;
      text = await f.read();
    }
    const r = Core.parseBreakdown(String(text), ctx.fps, ctx.offsetSec);
    for (const e of r.errors.slice(0, 8)) log("CSV: " + e);
    for (const e of (r.warnings || []).slice(0, 8)) log("CSV: " + e);
    if (!r.rows.length) throw new Error("No usable rows in " + f.name + (r.errors.length ? " (" + r.errors[0] + ")" : ""));
    const clips = await readClips(ctx.seq, cfg.target);
    const rows = r.rows.map((x) => {
      // half a frame in, so a time typed a hair before the cut still finds the clip the row is about
      const c = Core.clipAt(clips, x.start + Math.min(0.5 / (ctx.fps || 24), (x.end - x.start) / 2));
      return { start: x.start, end: x.end, sourceName: c ? c.source : "", clipName: c ? c.name : "", tag: x.tag, preset: x.code, note: x.note, origin: "file" };
    });
    await queueRows(ctx, rows);
    if (r.errors.length) log("CSV: " + plural(r.errors.length, "row") + " skipped, see above");
    const said = [];
    if (r.errors.length) said.push(plural(r.errors.length, "row") + " could not be read");
    if ((r.warnings || []).length) said.push(plural(r.warnings.length, "code") + " in the file " + (r.warnings.length === 1 ? "is" : "are") + " not in this project's form and " + (r.warnings.length === 1 ? "gets" : "get") + " a new code");
    if (said.length) setStatus((statusMsg ? statusMsg + " " : "") + said.join("; ") + " (see the log).");
  });
}
// The taken-codes file is kept (name, time and text) in the panel's stored settings, so it survives a reload, and the
// codes are read from it again with the code layout in force now. A very long file is stored as its codes only.
const USED_TEXT_CAP = 400000;
const USED_HINT = "Optional: a .txt/.csv/.tsv export from your tracking database (Flow, ShotGrid, ftrack, a spreadsheet) so codes used elsewhere are never reused.";
let usedKey = null;
function rebuildUsed() {
  const f = cfg.usedFile;
  const key = f ? JSON.stringify(Core.getFormat()) + "|" + f.at : "";
  if (key !== usedKey) { usedKey = key; usedExtra = f ? Core.findAllShotCodes(String(f.text || "")) : []; }
  const day = f ? new Date(f.at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
  const line = f ? plural(usedExtra.length, "code") + " from " + f.name + " (loaded " + day + ")" + (usedExtra.length === 1 ? " is" : " are") + " kept free" + (f.capped ? ", from the codes in a long file" : "") + (f.session ? ". This list is for this session only: it was too large to store" : "") : "";
  $("usedLine").textContent = line;
  cls($("usedForget"), "hidden", !f);
  $("usedInfo").textContent = f ? line + "." : USED_HINT;
}
async function loadUsed() {
  return withBusy("Load taken codes", async () => {
    const f = await fsStore.getFileForOpening({ types: ["txt", "csv", "tsv"] });
    if (!f) return;
    const raw = String(await f.read());
    const capped = raw.length > USED_TEXT_CAP;
    const text = capped ? Core.findAllShotCodes(raw).join("\n").slice(0, USED_TEXT_CAP) : raw;
    cfg.usedFile = { name: f.name, text, at: Date.now(), capped };
    saveCfg();
    // saveCfg is silent when storage is full: say so, the list still works until the panel reloads
    let kept = false;
    try { const back = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); kept = !!(back.usedFile && back.usedFile.at === cfg.usedFile.at); } catch (e) { kept = false; }
    cfg.usedFile.session = !kept;
    usedKey = null;
    rebuildUsed();
    const ctx = await ctxChecked();
    await refreshUsed(ctx);
    numberProposal(); renderProposal();
    setStatus(usedExtra.length + " taken codes loaded from " + f.name + (kept ? "" : " (for this session only: too large to store)"));
  });
}
function forgetUsed() {
  cfg.usedFile = null; saveCfg(); usedKey = null; rebuildUsed();
  if (ctxCache) refreshUsed(ctxCache).then(() => { numberProposal(); renderProposal(); }).catch(() => { /* the next read will rebuild */ });
  setStatus("The taken-codes list was forgotten");
}
// ------------------------------------------------------------------ PNG overlays (shot ID images on a video track)
// Shot ID PNG: 1920x1080, Russo One, shot code + source file name, top left by default. The file is rendered here
// (png.js), written under the shot ID folder, imported from there into the shot ID bin and overwritten onto the
// overlay track over the shot. Nothing else on that track is ever overwritten.
const PNG_W = 1920, PNG_H = 1080;
let pngTrack = 0, pngTrackNote = "";
let mvTrackPicked = false;   // until the user picks a "move to" track, it follows the PNG track (one above, or below)
const fsx = () => require("fs");
const pause = () => new Promise((r) => setTimeout(r, 0));
function pathExists(p) { try { fsx().readdirSync(p); return true; } catch (e) { return false; } }
// make every folder of `dir` below `base` (base itself must be there).
// Premiere's UXP has no fs.mkdirSync: fs.mkdir is tried next, then the UXP storage API.
async function makeDir(parent, name) {
  const fs = fsx(), full = parent + "/" + name;
  const tries = [
    () => { if (typeof fs.mkdirSync !== "function") throw new Error("no mkdirSync"); fs.mkdirSync(full); },
    async () => {
      if (typeof fs.mkdir !== "function") throw new Error("no mkdir");
      await new Promise((res, rej) => { let done = false; const cb = (err) => { if (done) return; done = true; if (err) rej(err); else res(); };
        const r = fs.mkdir(full, cb); if (r && typeof r.then === "function") r.then(() => cb(), cb); });
    },
    async () => { const f = await fsStore.getEntryWithUrl("file:" + parent); await f.createFolder(name); },
  ];
  let last = null;
  for (const t of tries) { try { await t(); } catch (e) { last = e; } if (pathExists(full)) return; }
  throw new Error("Cannot make the folder " + full + " (" + errMsg(last) + ")");
}
async function mkdirUnder(base, dir) {
  let cur = base;
  for (const part of dir.slice(base.length).split("/").filter(Boolean)) {
    if (!pathExists(cur + "/" + part)) await makeDir(cur, part);
    cur += "/" + part;
  }
}
const castAs = (klass, it) => {
  if (!klass || !it) return null;
  try {
    if (typeof klass.queryCast === "function") return klass.queryCast(it) || null;
    if (typeof klass.cast === "function") return klass.cast(it) || null;
  } catch (e) { /* not that type */ }
  return null;
};
const idOf = (it) => { try { return typeof it.getId === "function" ? String(it.getId()) : ""; } catch (e) { return ""; } };

// The overlay track is the one that already holds shot ID PNGs (most of them); with none, the top track.
async function overlayTrackGuess(seq) {
  const n = await seq.getVideoTrackCount();
  let best = -1, bestN = 0;
  for (let i = n - 1; i >= 0; i--) {
    const tr = await safe(() => seq.getVideoTrack(i));
    const items = tr ? await safe(() => tr.getTrackItems(TRACK_CLIP(), false)) : null;
    if (!items || !items.length || items.length <= bestN) continue;
    let hits = 0;   // a look at three clips is enough to know the track
    for (const ti of [items[0], items[Math.floor(items.length / 2)], items[items.length - 1]]) if (Core.overlayCode(await safe(() => ti.getName()))) hits++;
    if (hits >= 2) { best = i; bestN = items.length; }
  }
  return { track: best, clips: bestN, top: Math.max(0, n - 1) };
}
async function pickPngTrack(ctx, force) {
  const key = ctx.seq.name;
  let t = cfg.pngTrackSeq ? cfg.pngTrackSeq[key] : undefined;
  if (force || t === undefined || t === null || t >= trackCount) {
    const g = await overlayTrackGuess(ctx.seq);
    t = g.track >= 0 ? g.track : g.top;
    pngTrackNote = g.track >= 0 ? "it already holds " + g.clips + " shot ID PNGs" : "no shot ID PNGs in this sequence yet, so the top track";
    setPngTrack(t, key);
    if (force) setStatus("PNG track: V" + (t + 1) + " (" + pngTrackNote + ")");
  } else {
    // the remembered track is kept, but the page says so when the shot ID PNGs are somewhere else
    try {
      const here = (await readClips(ctx.seq, t)).some((c) => Core.overlayCode(c.name));
      if (!here) { const g = await overlayTrackGuess(ctx.seq); if (g.track >= 0 && g.track !== t) pngTrackNote = "the shot ID PNGs in this sequence are on V" + (g.track + 1); }
    } catch (e) { /* the note is optional */ }
  }
  pngTrack = t;
  for (const id of ["pngTrack", "pngTrackA"]) $(id).value = String(t);
  // "move to" starts on the track above, or the one below when the PNGs are already on the top track
  const mv = $("mvTrack").value;   // Premiere's select has no value until one is set: undefined, not ""
  if (!mvTrackPicked || mv === undefined || mv === null || mv === "" || String(mv) === String(t)) $("mvTrack").value = String(t + 1 < trackCount ? t + 1 : Math.max(0, t - 1));
}
function setPngTrack(t, seqName) {
  pngTrack = Number(t) || 0;
  cfg.pngTrackSeq = cfg.pngTrackSeq || {};
  cfg.pngTrackSeq[seqName || $("seqName").textContent] = pngTrack; saveCfg();
  for (const id of ["pngTrack", "pngTrackA"]) $(id).value = String(pngTrack);
}

// position: a corner (anchor) and how far in from that corner.
function pngMargins() { return { mx: Math.round(Number(cfg.pngX)) || 0, my: Math.round(Number(cfg.pngY)) || 0, a: /^(tl|tr|bl|br)$/.test(cfg.pngAnchor || "") ? cfg.pngAnchor : "tl" }; }
function pngBox(code, sub) {
  if (Png && typeof Png.layout === "function") { try { const l = Png.layout({ code, sub: sub || "", x: 0, y: 0 }); if (l && l.w > 0) return l; } catch (e) { /* estimate below */ } }
  return { x: 0, y: 0, w: Math.max(30 * String(code).length, 11.5 * String(sub || "").length), h: sub ? 84 : 40 };
}
// top-left x/y to hand the renderer for this text
function pngPos(code, sub, cw, ch) {
  const { mx, my, a } = pngMargins();
  if (a === "tl") return { x: mx, y: my };
  const b = pngBox(code, sub);
  return { x: a[1] === "r" ? (cw || PNG_W) - mx - (b.x + b.w) : mx, y: a[0] === "b" ? (ch || PNG_H) - my - (b.y + b.h) : my };
}
// The text is drawn at one size, made for a 1920x1080 frame. For any other frame the picture is drawn on a canvas
// of the frame's shape and the same area as 1920x1080, and the clip is then scaled up (or down) to fill the frame:
// a UHD sequence gets a 1920x1080 picture at 200 %, a 1080x1920 one a 1080x1920 picture at 100 %.
function pngCanvas(fsz) {
  const w = (fsz && fsz.width) || PNG_W, h = (fsz && fsz.height) || PNG_H;
  const k = Math.sqrt((w * h) / (PNG_W * PNG_H));
  if (Math.abs(k - 1) < 0.005 && w === PNG_W && h === PNG_H) return { w: PNG_W, h: PNG_H, scale: 100, same: true };
  return { w: Math.round(w / k), h: Math.round(h / k), scale: Math.round(k * 10000) / 100, same: Math.abs(k - 1) < 0.005 };
}
async function motionParam(ti, name) {
  const chain = await ti.getComponentChain();
  const n = chain.getComponentCount();
  for (let i = 0; i < n; i++) {
    const comp = chain.getComponentAtIndex(i);
    const mn = String((await safe(() => comp.getMatchName())) || ""), dn = String((await safe(() => comp.getDisplayName())) || "");
    if (!(/ADBE Motion/i.test(mn) || /^motion$/i.test(dn))) continue;
    const pc = comp.getParamCount();
    for (let j = 0; j < pc; j++) { const prm = comp.getParam(j); if (String(prm.displayName || "").toLowerCase() === name) return prm; }
  }
  return null;
}
const CORNER_NAME = { tl: "Top left", tr: "Top right", bl: "Bottom left", br: "Bottom right" };
function updatePngUi() {
  const { mx, my, a } = pngMargins();
  $("pngX").value = String(mx); $("pngY").value = String(my);
  $("pngBase").value = cfg.pngBase || ""; $("pngBin").value = cfg.pngBin || "";
  const ep = cfg.ep || seqEpisode || "101";
  const code = (proposal.find((r) => r.finalCode) || {}).finalCode || Core.formatCode(ep, cfg.defTag || sampleTag(), cfg.numStart || 10, cfg.numPad);
  const sub = "A001C003_240131_R1AB.MOV";
  const pv = $("pngPrev");
  const wpx = Math.min(pv.clientWidth || 300, 420);
  pv.style.height = Math.round(wpx * PNG_H / PNG_W) + "px";
  const pos = pngPos(code, sub), b1 = pngBox(code, ""), b2 = pngBox(code, sub);
  const place = (el, x, y, w, h) => { el.style.left = (100 * x / PNG_W) + "%"; el.style.top = (100 * y / PNG_H) + "%"; el.style.width = (100 * w / PNG_W) + "%"; el.style.height = (100 * h / PNG_H) + "%"; };
  place($("pngBlk1"), pos.x, pos.y, b1.w, 36);
  place($("pngBlk2"), pos.x, pos.y + 60, b2.w, 20);
  const off = pos.x < 0 || pos.y < 0 || pos.x + b2.w > PNG_W || pos.y + b2.h > PNG_H;
  for (const l of $$("[data-corner]")) cls(l, "on", l.getAttribute("data-corner") === a);
  $("pngPrevInfo").textContent = CORNER_NAME[a] + ", " + mx + " in and " + my + (a[0] === "b" ? " up" : " down") + " (1920×1080 frame)." + (off ? " Part of the text is off the frame." : "");
  $("pngAt").textContent = CORNER_NAME[a] + " " + mx + ", " + my + " · Change";
  $("pngWhere").textContent = "Track V" + (pngTrack + 1) + (pngTrackNote ? " (" + pngTrackNote + ")" : "") + ". " + (cfg.pngBase ? "Files go to " + Core.overlayFolder(cfg.pngBase, ep, $("seqName").textContent) + "/" : "Choose the shot ID folder under Folders below before making PNGs.");
}
function readPngInputs() {
  cfg.pngX = Math.round(Number($("pngX").value)) || 0; cfg.pngY = Math.round(Number($("pngY").value)) || 0;
  cfg.pngBase = $("pngBase").value.trim().replace(/\/+$/, ""); cfg.pngBin = $("pngBin").value.trim() || "Shot ID Images";
  saveCfg(); updatePngUi();
}
function nudgePng(dx, dy) {
  const big = $("pngBig").checked ? 10 : 1, { a } = pngMargins();
  // the arrows move the text the way they point, whichever corner it hangs from
  cfg.pngX = (Math.round(Number(cfg.pngX)) || 0) + dx * big * (a[1] === "r" ? -1 : 1);
  cfg.pngY = (Math.round(Number(cfg.pngY)) || 0) + dy * big * (a[0] === "b" ? -1 : 1);
  saveCfg(); updatePngUi();
}

// second line of the PNG: the file name of the cut clip under the shot, upper case
async function subFor(clips, start) {
  const c = Core.clipAt(clips, start + 1e-3);
  if (!c) return "";
  let name = c.source || c.name || "";
  try {
    const pi = await c.ti.getProjectItem();
    const cl = castAs(ppro.ClipProjectItem, pi);
    const mp = cl ? await cl.getMediaFilePath() : "";
    if (mp) name = String(mp).split(/[\/\\]/).pop();
  } catch (e) { /* the project item name will do */ }
  return String(name).toUpperCase();
}

async function walkBins(folder, path, out, depth) {
  const items = await folder.getItems();
  const rec = { bin: folder, path, ids: new Set(), count: items.length };
  out.push(rec);
  for (const it of items) {
    rec.ids.add(idOf(it));
    const f = castAs(ppro.FolderItem, it);
    if (f && depth < 12) await walkBins(f, path + "/" + it.name, out, depth + 1);
  }
  return out;
}
// the bin the PNGs go in: where this track's PNGs already live, else a bin with the set name, else a new one
async function overlayBin(ctx, onTrack) {
  const root = await ctx.project.getRootItem();
  const bins = await walkBins(root, "", [], 0);
  for (const c of onTrack.filter((x) => Core.overlayCode(x.name)).slice(-3)) {
    const pi = await safe(() => c.ti.getProjectItem());
    const id = pi ? idOf(pi) : "";
    const hit = id ? bins.find((b) => b.path !== "" && b.ids.has(id)) : null;
    if (hit) return { bin: hit.bin, path: hit.path, how: "the bin this track's PNGs are in" };
  }
  const want = String(cfg.pngBin || "Shot ID Images").trim();
  const named = bins.filter((b) => b.path !== "" && b.path.split("/").pop().toLowerCase() === want.toLowerCase());
  if (named.length) return { bin: named[0].bin, path: named[0].path, how: named.length > 1 ? named.length + " bins are called " + want + ": the first one was used" : "" };
  transact(ctx.project, () => root.createBinAction(want, true), "bin " + want);
  const made = (await walkBins(root, "", [], 0)).find((b) => b.path === "/" + want);
  if (!made) throw new Error("Could not make the bin " + want);
  return { bin: made.bin, path: made.path, how: "new bin" };
}
// project items of the PNGs just imported: { code: { raw, clip } }
async function findPngItems(ctx, binInfo, byCode, binOnly) {
  const cand = {};
  const scan = async (folder, where) => {
    for (const it of await folder.getItems()) {
      const code = Core.overlayCode(it.name);
      if (!code || !byCode[code]) continue;
      const clip = castAs(ppro.ClipProjectItem, it);
      if (!clip) continue;
      const mp = await safe(() => clip.getMediaFilePath());
      (cand[code] = cand[code] || []).push({ raw: it, clip, exact: String(mp || "") === byCode[code], where });
    }
  };
  await scan(binInfo.bin, "bin");
  const lacking = () => Object.keys(byCode).filter((c) => !(cand[c] || []).some((x) => x.exact));
  // some builds drop an import at the project root whatever bin is asked for
  if (!binOnly && lacking().length) await scan(await ctx.project.getRootItem(), "root");
  const out = {}, loose = [];
  for (const code of Object.keys(byCode)) {
    const list = cand[code] || [];
    const pick = list.find((x) => x.exact) || (binOnly ? null : list[list.length - 1]);
    if (!pick) continue;
    if (!pick.exact) log("PNG item for " + code + " matched by name only");
    out[code] = pick;
    if (pick.where === "root") loose.push(pick);
  }
  if (loose.length) transact(ctx.project, () => loose.map((x) => binInfo.bin.createMoveItemAction(x.raw, binInfo.bin)), "move " + plural(loose.length, "PNG") + " into the bin");
  return out;
}

/**
 * Render, import and place PNG overlays.  shots: [{ code, start, end, startTicks, endTicks, sub }]
 * Returns { track, planned, placed:[{ name, start }], folder, binPath, warnings:[text] }.
 */
// "Already has a PNG" also looks at the other track that holds this sequence's shot ID PNGs: a stored track that is
// not where the PNGs are would otherwise get every one of them again. It never switches or blocks the chosen track
// (new shot IDs may go on a different track from the older ones on purpose).
async function markOnOtherTrack(ctx, planned, track) {
  try {
    const g = await overlayTrackGuess(ctx.seq);
    if (g.track < 0 || g.track === track) return;
    const other = await readClips(ctx.seq, g.track);
    for (const p of planned) {
      if (p.state !== "new") continue;
      if (other.some((c) => Core.overlayCode(c.name) === p.code && c.start < p.end - 1e-3 && c.end > p.start + 1e-3)) { p.state = "exists"; p.why = "already on V" + (g.track + 1); }
    }
  } catch (e) { log("Could not look at the other overlay track: " + errMsg(e)); }
}
async function makeOverlays(ctx, shots) {
  const track = pngTrack;
  const onTrack = await readClips(ctx.seq, track);
  const planned = Core.planOverlays(shots, onTrack);
  await markOnOtherTrack(ctx, planned, track);
  const todo = planned.filter((p) => p.state === "new");
  // clips sit on whole frames; a marker can sit between two, or a hair off one.
  // Every overlay is put on exact frame ticks.
  const fpsNow = ctx.fps || 23.976, tpf = Math.round(Core.TICKS_PER_SECOND / fpsNow);
  const frameTicks = (n) => { try { return (BigInt(n) * BigInt(tpf)).toString(); } catch (e) { return null; } };
  for (const j of todo) {
    const f0 = Math.round(j.start * fpsNow), f1 = Math.max(f0 + 1, Math.round(j.end * fpsNow));
    j.start = f0 / fpsNow; j.end = f1 / fpsNow; j.startTicks = frameTicks(f0); j.endTicks = frameTicks(f1);
  }
  const out = { track, planned, placed: [], folder: "", binPath: "", warnings: [] };
  if (!todo.length) return out;
  if (!Png || typeof Png.render !== "function") throw new Error("The PNG renderer did not load (png.js)");
  const base = String(cfg.pngBase || "").replace(/\/+$/, "");
  if (!base) throw new Error("No shot ID folder is set: choose one on Add › Overlays, under Folders. No PNG was made.");
  if (!pathExists(base)) throw new Error("Shot ID folder not reachable: " + base + ". Is the drive connected? No PNG was made.");
  const ep = cfg.fmtEp ? ((Core.parseCode(todo[0].code) || {}).ep || cfg.ep) : "";
  const folder = Core.overlayFolder(base, ep, ctx.seq.name);
  await mkdirUnder(base, folder);
  out.folder = folder;
  const canvas = pngCanvas(await safe(() => ctx.seq.getFrameSize()));

  const byCode = {}, paths = [];
  for (let i = 0; i < todo.length; i++) {
    const j = todo[i];
    if (byCode[j.code]) continue;
    showStatus("PNG " + (i + 1) + " of " + todo.length + ": " + j.code);
    await pause();
    const pos = pngPos(j.code, j.sub, canvas.w, canvas.h);
    const bytes = Png.render({ code: j.code, sub: j.sub || "", x: pos.x, y: pos.y, width: canvas.w, height: canvas.h });
    const path = folder + "/" + j.code + ".png";
    fsx().writeFileSync(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    byCode[j.code] = path; paths.push(path);
  }
  log("Wrote " + plural(paths.length, "PNG") + " to " + folder);

  const binInfo = await overlayBin(ctx, onTrack);
  out.binPath = binInfo.path.replace(/^\//, ""); if (binInfo.how) log("Bin " + out.binPath + ": " + binInfo.how);
  showStatus("Importing " + plural(paths.length, "PNG") + "…");
  // a PNG already imported from this very path (made again within the minute) is used as it is
  const have = await findPngItems(ctx, binInfo, byCode, true);
  const fresh = paths.filter((pth) => !Object.keys(have).some((c) => byCode[c] === pth));
  if (fresh.length) await ctx.project.importFiles(fresh, true, binInfo.bin, false);
  const items = await findPngItems(ctx, binInfo, byCode, false);
  const lost = Object.keys(byCode).filter((c) => !items[c]);
  if (lost.length) throw new Error("Premiere did not show the imported " + plw(lost.length, "PNG") + " in the project: " + lost.join(", ") + ". The files are in " + folder);

  // a still takes its length from the item's In/Out: set it, then overwrite onto the track. A code that is on two
  // shots uses one file twice, so the work goes in rounds where every item appears once.
  const ed = ppro.SequenceEditor.getEditor(ctx.seq);
  const rounds = [];
  for (const j of todo) { let r = rounds.find((x) => !x.some((y) => y.code === j.code)); if (!r) { r = []; rounds.push(r); } r.push(j); }
  for (const r of rounds) {
    transact(ctx.project, () => r.map((j) => items[j.code].clip.createSetInOutPointsAction(ppro.TickTime.createWithSeconds(0), ppro.TickTime.createWithSeconds(j.end - j.start + Math.min(0.01, 0.25 / fpsNow)))), "PNG lengths (" + r.length + ")");
    transact(ctx.project, () => r.map((j) => ed.createOverwriteItemAction(items[j.code].raw, mkTick(j.startTicks, j.start), track, 0)), "PNG overlays on V" + (track + 1) + " (" + r.length + ")");
  }

  // check every one to the frame; a clip that came out a frame long or short is trimmed to the shot
  const frame = 1 / (ctx.fps || 23.976);
  const find = (list, j) => list.find((c) => Math.abs(c.start - j.start) < frame * 0.5 && Core.overlayCode(c.name) === j.code);
  let after = await readClips(ctx.seq, track);
  const fixes = todo.map((j) => ({ j, c: find(after, j) })).filter((x) => x.c && Math.abs(x.c.end - x.j.end) > frame * 0.4);
  if (fixes.length) {
    try { transact(ctx.project, () => fixes.map(({ j, c }) => c.ti.createSetEndAction(mkTick(j.endTicks, j.end))), "trim " + plural(fixes.length, "PNG overlay") + " to the shot"); }
    catch (e) { log("Could not trim: " + errMsg(e)); }
    after = await readClips(ctx.seq, track);
  }
  // a frame that is not 1920x1080: scale the new overlays so the text fills the frame the way it does in HD
  if (!canvas.same) {
    const scaled = [];
    for (const j of todo) { const c = find(after, j); const prm = c ? await safe(() => motionParam(c.ti, "scale")) : null; if (prm) scaled.push(prm); }
    try {
      if (scaled.length !== todo.length) throw new Error("no Scale on " + plural(todo.length - scaled.length, "clip"));
      transact(ctx.project, () => scaled.map((prm) => prm.createSetValueAction(prm.createKeyframe(canvas.scale), true)), "scale " + plural(scaled.length, "PNG overlay") + " to " + canvas.scale + " %");
      log("Scaled " + plural(scaled.length, "PNG overlay") + " to " + canvas.scale + " % for the sequence's frame size");
    } catch (e) { out.warnings.push("This sequence is not 1920×1080: set Scale to " + canvas.scale + " % on the new overlays (it could not be set here: " + errMsg(e) + ")"); }
  }
  for (const j of todo) {
    const c = find(after, j);
    if (!c) { out.warnings.push(j.code + " did not land on V" + (track + 1)); continue; }
    out.placed.push({ name: c.name, start: c.start });
    if (Math.abs(c.end - j.end) > frame * 0.4) out.warnings.push(j.code + " ends " + plural(Math.round((c.end - j.end) / frame), "frame") + " off the shot: trim it by hand");
  }
  return out;
}
function overlayLines(res) {
  const lines = [];
  const n = (st) => res.planned.filter((p) => p.state === st);
  if (res.placed.length) lines.push({ kind: "ok", text: plural(res.placed.length, "PNG overlay") + " on V" + (res.track + 1) + ", checked to the frame." });
  if (res.folder) lines.push({ kind: "", text: "Files: " + res.folder });
  if (res.binPath) lines.push({ kind: "", text: "Bin: " + res.binPath });
  if (n("exists").length) lines.push({ kind: "", text: n("exists").length + " already had a PNG (on the track, or on the other overlay track)." });
  if (n("blocked").length) lines.push({ kind: "warn", text: n("blocked").length + " skipped, the track is not free there: " + n("blocked").slice(0, 6).map((p) => p.code + " (" + p.why + ")").join("; ") });
  for (const w of res.warnings) lines.push({ kind: "warn", text: w });
  return lines;
}

// timeline clips are removed through a selection; refuse if anything else could be in it
async function removeTrackClips(ctx, tis, label) {
  if (!tis.length) return 0;
  if (typeof ctx.seq.clearSelection === "function") await ctx.seq.clearSelection();
  const sel = await ctx.seq.getSelection();
  const had = (sel && typeof sel.getTrackItems === "function") ? await sel.getTrackItems() : [];
  if (had && had.length) throw new Error("Deselect everything on the timeline first, then try again (nothing was removed)");
  for (const ti of tis) await sel.addItem(ti, true);
  const ed = ppro.SequenceEditor.getEditor(ctx.seq);
  const C = ppro.Constants || {};
  const mt = (C.MediaType && C.MediaType.ANY !== undefined) ? C.MediaType.ANY : undefined;
  transact(ctx.project, () => ed.createRemoveItemsAction(sel, false, mt, false), label);
  return tis.length;
}

// every coded shot once: the spanner where there is one, else the clip under a locator
async function overlayShots(ctx) {
  const clips = await readClips(ctx.seq, cfg.target);
  const markers = await readMarkers(ctx.seq);
  const p = Core.planJobs({ clips, markers, overlays: [], source: "markers" });
  const ranged = p.jobs.filter((j) => j.origin === "marker (range)");
  const jobs = ranged.concat(p.jobs.filter((j) => j.origin !== "marker (range)" && !ranged.some((r) => r.code === j.code)));
  jobs.sort((a, b) => a.start - b.start);
  let list = jobs;
  if ($("pngScope").value === "range") {
    const io = await inOut(ctx.seq);
    if (!io) throw new Error("Set an In and an Out point on the sequence first");
    list = jobs.filter((j) => Core.overlaps(j.start, j.end, io.in, io.out));
  }
  const shots = [];
  for (const j of list) shots.push({ code: j.code, start: j.start, end: j.end, startTicks: j.startTicks, endTicks: j.endTicks, sub: await subFor(clips, j.start) });
  return shots;
}
let pngPlan = null;
function renderPngPlan() {
  const el = $("pngPlan");
  cls(el, "hidden", !pngPlan);
  if (!pngPlan) return;
  const TXT = { "new": "make", exists: "has one", blocked: "blocked" }, KIND = { "new": "ok", exists: "", blocked: "dup" };
  el.innerHTML = pngPlan.map((p) => '<div class="row"><span class="tag ' + KIND[p.state] + '">' + TXT[p.state] + '</span><div style="flex:1;min-width:0"><div class="code">' + esc(p.code) +
    '</div><div class="note">' + esc(p.state === "blocked" ? p.why : p.sub || "") + '</div></div><span class="tc">' + esc(tc(null, p.start)) + "</span></div>").join("") || '<div class="hint" style="padding:0.5rem">No shot markers found.</div>';
}
async function checkOverlays() {
  return withBusy("Check overlays", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    const shots = await overlayShots(ctx);
    pngPlan = Core.planOverlays(shots, await readClips(ctx.seq, pngTrack));
    await markOnOtherTrack(ctx, pngPlan, pngTrack); renderPngPlan();
    const n = (st) => pngPlan.filter((p) => p.state === st).length;
    showResult([{ kind: n("new") ? "ok" : "warn", text: plural(n("new"), "shot") + " would get a PNG on V" + (pngTrack + 1) + "." }, { kind: "", text: n("exists") + " already have one (on this track or the other overlay track)." }]
      .concat(n("blocked") ? [{ kind: "warn", text: n("blocked") + " cannot: the track is not free there (see the list)." }] : []), []);
    setStatus("PNG check on V" + (pngTrack + 1) + ": " + n("new") + " to make, " + n("exists") + " there, " + n("blocked") + " blocked");
  });
}
async function makeOverlaysForMarkers() {
  return withBusy("Make overlays", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    readPngInputs();
    const shots = await overlayShots(ctx);
    if (!shots.length) throw new Error("No shot markers found to make overlays for");
    const res = await makeOverlays(ctx, shots);
    pngPlan = res.planned; renderPngPlan();
    if (res.placed.length) lastUndo = { label: "PNG overlays", overlays: { track: res.track, placed: res.placed }, page: "overlays", seqKey: seqId(ctx.seq), seqName: ctx.seq.name };
    const lines = overlayLines(res);
    if (!res.placed.length && !res.warnings.length) lines.unshift({ kind: "warn", text: "Nothing to make: every shot already has a PNG on V" + (res.track + 1) + "." });
    showResult(lines, res.placed.length ? [{ label: "Undo this", fn: () => undoLast() }] : []);
    setStatus("PNG overlays: " + res.placed.length + " placed on V" + (res.track + 1) + (res.warnings.length ? ", " + res.warnings.length + " to check" : ""));
  });
}

// ---- move overlays that are already in
async function overlayTargets(ctx) {
  const all = (await readClips(ctx.seq, pngTrack)).filter((c) => Core.overlayCode(c.name));
  const scope = $("mvScope").value;
  let list = all;
  if (scope === "range") {
    const io = await inOut(ctx.seq);
    if (!io) throw new Error("Set an In and an Out point on the sequence first");
    list = all.filter((c) => Core.overlaps(c.start, c.end, io.in, io.out));
  } else if (scope !== "all") {
    const sel = await ctx.seq.getSelection();
    const items = (sel && typeof sel.getTrackItems === "function") ? await sel.getTrackItems() : [];
    const picked = [];
    for (const ti of items) picked.push({ st: secs(await safe(() => ti.getStartTime())), nm: (await safe(() => ti.getName())) || "" });
    list = all.filter((c) => picked.some((p) => p.nm === c.name && p.st !== null && Math.abs(p.st - c.start) < 1e-3));
  }
  if (!list.length) throw new Error(scope === "selected" ? "Select the PNG clips on V" + (pngTrack + 1) + " first" : "No shot ID PNGs on V" + (pngTrack + 1) + (scope === "range" ? " between In and Out" : ""));
  return { list, all };
}
async function motionPosition(ti) {
  const chain = await ti.getComponentChain();
  const n = chain.getComponentCount();
  for (let i = 0; i < n; i++) {
    const comp = chain.getComponentAtIndex(i);
    const mn = String((await safe(() => comp.getMatchName())) || ""), dn = String((await safe(() => comp.getDisplayName())) || "");
    if (!(/ADBE Motion/i.test(mn) || /^motion$/i.test(dn))) continue;
    const pc = comp.getParamCount();
    for (let j = 0; j < pc; j++) { const prm = comp.getParam(j); if (/^position$/i.test(String(prm.displayName || ""))) return prm; }
  }
  return null;
}
async function moveOnScreen() {
  return withBusy("Move on screen", async () => {
    const dx = Math.round(Number($("mvDx").value)) || 0, dy = Math.round(Number($("mvDy").value)) || 0;
    if (!dx && !dy) throw new Error("Type how far to move: x and/or y in pixels");
    const ctx = await ctxChecked(); ctxCache = ctx;
    const { list } = await overlayTargets(ctx);
    const fsz = await safe(() => ctx.seq.getFrameSize());
    const W = (fsz && fsz.width) || PNG_W, H = (fsz && fsz.height) || PNG_H;
    const jobs = [];
    for (const c of list) {
      const prm = await motionPosition(c.ti);
      const kf = prm ? await safe(() => prm.getValueAtTime(ppro.TickTime.createWithSeconds(0))) : null;
      // Premiere 26 hands the value back as [x, y]; other builds may give { x, y }
      let raw = kf && kf.value;
      if (raw && !Array.isArray(raw) && typeof raw.x !== "number") { try { raw = JSON.parse(JSON.stringify(raw)); } catch (e) { raw = null; } }
      const v = Array.isArray(raw) && raw.length === 2 ? { x: Number(raw[0]), y: Number(raw[1]) } : raw;
      if (!prm || !v || typeof v.x !== "number" || isNaN(v.x) || isNaN(v.y)) continue;
      // Position is a fraction of the frame (0.5, 0.5 = centre); some builds use pixels
      const frac = Math.abs(v.x) <= 4 && Math.abs(v.y) <= 4;
      jobs.push({ prm, x: v.x + (frac ? dx / W : dx), y: v.y + (frac ? dy / H : dy) });
    }
    if (!jobs.length) throw new Error("Could not read the Motion position of those clips");
    transact(ctx.project, () => jobs.map((j) => j.prm.createSetValueAction(j.prm.createKeyframe(new ppro.PointF(j.x, j.y)), true)), "move " + plural(jobs.length, "PNG overlay") + " on screen");
    showResult([{ kind: "ok", text: plural(jobs.length, "PNG overlay") + " moved " + dx + " across, " + dy + " down on screen." }].concat(jobs.length < list.length ? [{ kind: "warn", text: (list.length - jobs.length) + " had no readable position and were left." }] : [])
      .concat([{ kind: "", text: "Edit › Undo in Premiere puts them back." }]), []);
    setStatus("Moved " + plural(jobs.length, "PNG overlay") + " on screen by " + dx + ", " + dy);
  });
}
async function moveToTrack() {
  return withBusy("Move to track", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    // an empty box must never read as track 0
    const pickedTrack = String($("mvTrack").value || "");
    const target = /^\d+$/.test(pickedTrack) ? Number(pickedTrack) : -1;
    if (target < 0 || target >= trackCount || target === pngTrack) throw new Error("Pick a different video track to move them to");
    const { list } = await overlayTargets(ctx);
    const there = await readClips(ctx.seq, target);
    const clash = list.filter((c) => there.some((t) => Core.overlaps(t.start, t.end, c.start, c.end)));
    if (clash.length) throw new Error("V" + (target + 1) + " is not free under " + clash.length + " of them (first: " + clash[0].name + " at " + tc(ctx, clash[0].start) + "). Nothing was moved.");
    const ed = ppro.SequenceEditor.getEditor(ctx.seq);
    transact(ctx.project, () => list.map((c) => ed.createCloneTrackItemAction(c.ti, ppro.TickTime.createWithSeconds(0), target - pngTrack, 0, true, false)), "copy " + plural(list.length, "PNG overlay") + " to V" + (target + 1));
    const now = await readClips(ctx.seq, target);
    const landed = list.filter((c) => now.some((t) => t.name === c.name && Math.abs(t.start - c.start) < 1e-3 && Math.abs(t.end - c.end) < 1e-3));
    if (landed.length !== list.length) throw new Error("Only " + landed.length + " of " + list.length + " copies landed on V" + (target + 1) + ", so the originals were left on V" + (pngTrack + 1) + ". Edit › Undo removes the copies.");
    const from = pngTrack;
    const fresh = (await readClips(ctx.seq, from)).filter((c) => list.some((l) => l.name === c.name && Math.abs(l.start - c.start) < 1e-3));
    await removeTrackClips(ctx, fresh.map((c) => c.ti), "remove " + plural(fresh.length, "PNG overlay") + " from V" + (from + 1));
    if ($("mvScope").value === "all") { setPngTrack(target); pngTrackNote = ""; }
    showResult([{ kind: "ok", text: plural(list.length, "PNG overlay") + " moved from V" + (from + 1) + " to V" + (target + 1) + "." }, { kind: "", text: "Two steps in Premiere's Edit › Undo (copy, then remove)." }], []);
    setStatus("Moved " + plural(list.length, "PNG overlay") + " from V" + (from + 1) + " to V" + (target + 1));
    updatePngUi();
  });
}
async function moveInTime() {
  return withBusy("Move in time", async () => {
    const frames = Math.round(Number($("mvFrames").value)) || 0;
    if (!frames) throw new Error("Type how many frames to move (+ later, − earlier)");
    const ctx = await ctxChecked(); ctxCache = ctx;
    const { list, all } = await overlayTargets(ctx);
    const by = frames / (ctx.fps || 23.976);
    const rest = (await readClips(ctx.seq, pngTrack)).filter((c) => !list.some((l) => l.name === c.name && Math.abs(l.start - c.start) < 1e-3));
    const clash = list.filter((c) => rest.some((t) => Core.overlaps(t.start, t.end, c.start + by, c.end + by)));
    if (clash.length) throw new Error(clash.length + " would run into another clip on V" + (pngTrack + 1) + " (first: " + clash[0].name + "). Nothing was moved.");
    if (list.some((c) => c.start + by < -1e-6)) throw new Error("That would move a clip before the start of the sequence");
    // later: move the last one first, so no clip ever lands on its neighbour mid-way
    const order = list.slice().sort((a, b) => (by > 0 ? b.start - a.start : a.start - b.start));
    transact(ctx.project, () => order.map((c) => c.ti.createMoveAction(ppro.TickTime.createWithSeconds(by))), "move " + plural(list.length, "PNG overlay") + " by " + plural(frames, "frame"));
    showResult([{ kind: "ok", text: plural(list.length, "PNG overlay") + " moved " + plural(Math.abs(frames), "frame") + " " + (frames > 0 ? "later" : "earlier") + "." }, { kind: "", text: "Edit › Undo in Premiere puts them back." }], []);
    setStatus("Moved " + plural(list.length, "PNG overlay") + " by " + plural(frames, "frame") + (all.length !== list.length ? " (" + (all.length - list.length) + " others left)" : ""));
  });
}

// ------------------------------------------------------------------ add shots: spanner + locator + PNG
async function createMarkers() {
  return withBusy("Add shots", async () => {
    const ctx = await ctxChecked(); ctxCache = ctx;
    await refreshUsed(ctx);                 // look again right now: nothing may have been added since
    numberProposal();
    const todo = proposal.filter((r) => r.include);
    if (!todo.length) throw new Error("Nothing queued: pick the shots first (step 1)");
    // rows were picked on one sequence: never write them into another
    if (todo.some((r) => r.seqKey && r.seqKey !== seqKey)) throw new Error("Some queued shots were picked on another sequence. Clear the queue and pick them again here. Nothing was changed.");
    if (!cfg.mkSpan && !cfg.mkLoc && !cfg.mkPng) throw new Error("Tick at least one thing to make (step 2)");
    if (cfg.mkPng && !cfg.mkSpan && !cfg.mkLoc) throw new Error("A PNG alone does not record the code in the sequence: tick spanner or locator too. The Overlays page makes PNGs for shots that already have markers.");
    const bad = todo.filter((r) => r.state !== "ok");
    if (bad.length) { renderProposal(); throw new Error(plural(bad.length, "row") + (bad.length === 1 ? " needs" : " need") + " attention (no " + missingWhat() + ", no room, code already taken, or bad code). Fix them or untick."); }
    const seen = new Set();
    for (const r of todo) { if (seen.has(r.finalCode) || usedBase.has(r.finalCode)) throw new Error("Duplicate code " + r.finalCode + ", nothing was written"); seen.add(r.finalCode); }
    const seqName = ctx.seq.name;
    const otherEp = todo.filter((r) => { const p = Core.parseCode(r.finalCode); return cfg.fmtEp && p && seqEpisode && p.ep !== seqEpisode; });
    if (otherEp.length && epOverride !== cfg.ep + "|" + seqName) {
      epOverride = cfg.ep + "|" + seqName;
      renderProposal();
      throw new Error("These codes are episode " + cfg.ep + " but this sequence's codes are " + seqEpisode + ". Fix the episode, or click add shots again to use " + cfg.ep + " anyway");
    }
    const changes = [], added = [], lines = [], lost = [];
    if (cfg.mkSpan || cfg.mkLoc) {
      const live = await readMarkers(ctx.seq);
      const m = live.markersObj;
      const type = (ppro.Marker && ppro.Marker.MARKER_TYPE_COMMENT) || "Comment";
      const findLive = (rn) => live.find((mk) => Math.abs(mk.start - rn.start) < 1e-3 && Math.abs(mk.duration - rn.duration) < 1e-3 && mk.name === (rn.name || "") && !Core.findShotCode(mk.name, mk.comments));
      const used = new Set();
      transact(ctx.project, () => {
        const acts = [];
        for (const r of todo) {
          const notes = rowNotes(r);
          if (cfg.mkSpan) {
            // spanner: Name = shot code only; Comments = hashtags / what needs doing (empty when there is nothing)
            const col = rowColor(r, "spanner");
            const mk = r.rename ? findLive(r.rename) : null;
            if (mk && !used.has(mk)) {
              used.add(mk);
              acts.push(mk.mk.createSetNameAction(r.finalCode));
              acts.push(mk.mk.createSetCommentsAction(notes));
              if (col !== null && typeof mk.mk.createSetColorByIndexAction === "function") acts.push(mk.mk.createSetColorByIndexAction(col));
              changes.push({ i: -1, start: mk.start, loc: false, shot: r.finalCode, before: { name: mk.name, comments: mk.comments, color: mk.color }, after: { name: r.finalCode, comments: notes, color: col === null ? mk.color : col } });
            } else {
              if (r.rename) log("Could not rename the marker at " + tc(ctx, r.start) + " in place; added a new one for " + r.finalCode);
              const dTicks = (r.startTicks && r.endTicks) ? diffTicks(r.startTicks, r.endTicks) : null;
              acts.push(m.createAddMarkerAction(r.finalCode, type, mkTick(r.startTicks, r.start), mkTick(dTicks, r.end - r.start), notes));
              added.push({ name: r.finalCode, start: r.start, loc: false, color: col });
            }
          }
          if (cfg.mkLoc) {
            // locator: no length, Name "CODE  notes", at the playhead frame when the shot was picked there
            const at = (r.locAt !== null && r.locAt !== undefined) ? r.locAt : r.start;
            const nm = Act.locatorName(r.finalCode, notes);
            acts.push(m.createAddMarkerAction(nm, type, at === r.start ? mkTick(r.startTicks, r.start) : mkTick(r.locAtTicks || null, at), ppro.TickTime.createWithSeconds(0), notes));
            added.push({ name: nm, start: at, loc: true, color: rowColor(r, "locator") });
          }
        }
        return acts;
      }, "add " + plural(todo.length, "shot"));
      // colours for the new markers (they only exist after the first transaction), and a check they are all there
      const again = await readMarkers(ctx.seq);
      const usedM = new Set(), paint = [];
      for (const a of added) {
        const hit = again.find((x) => !usedM.has(x) && x.name === a.name && Math.abs(x.start - a.start) < 1e-3 && Act.isLocator(x) === !!a.loc);
        if (!hit) { lost.push((a.loc ? "locator " : "spanner ") + a.name.split("  ")[0]); continue; }
        usedM.add(hit);
        if (a.color !== null && hit.color !== a.color && typeof hit.mk.createSetColorByIndexAction === "function") paint.push({ hit, color: a.color });
      }
      if (paint.length) {
        try { transact(ctx.project, () => paint.map((p) => p.hit.mk.createSetColorByIndexAction(p.color)), "colour " + paint.length + " new " + plw(paint.length, "marker")); }
        catch (e) { log("Could not colour the new markers: " + errMsg(e)); lines.push({ kind: "warn", text: "The markers were made but could not be coloured." }); }
      }
    }
    // PNG overlays; a failure here leaves the markers in (and undo-able) and says why
    let png = null;
    if (cfg.mkPng) {
      try {
        const clips = await readClips(ctx.seq, cfg.target);
        const shots = [];
        for (const r of todo) shots.push({ code: r.finalCode, start: r.start, end: r.end, startTicks: r.startTicks, endTicks: r.endTicks, sub: await subFor(clips, r.start) });
        png = await makeOverlays(ctx, shots);
      } catch (e) { lines.push({ kind: "err", text: "PNG overlays not made: " + errMsg(e) }); log("PNG overlays failed: " + errMsg(e)); }
    }
    lastUndo = { label: "add shots", changes, added, overlays: png && png.placed.length ? { track: png.track, placed: png.placed } : null, page: "newcodes", seqKey: seqId(ctx.seq), seqName: ctx.seq.name };
    const first = todo[0].finalCode, last = todo[todo.length - 1].finalCode;
    const spans = added.filter((a) => !a.loc).length + changes.length, locs = added.filter((a) => a.loc).length;
    proposal = []; renderProposal(); epOverride = "";
    const head = [{ kind: "ok", text: "Done: " + first + (todo.length > 1 ? " … " + last : "") }];
    if (spans) head.push({ kind: "", text: plural(spans, "spanner") + (changes.length ? " (" + changes.length + " existing " + plw(changes.length, "marker") + " named)" : "") + (locs ? ", " + plural(locs, "locator") : "") });
    else if (locs) head.push({ kind: "", text: plural(locs, "locator") });
    if (lost.length) head.push({ kind: "warn", text: "Not found after writing (Premiere drops a marker identical to one already there): " + lost.join(", ") });
    const all = head.concat(png ? overlayLines(png) : []).concat(lines);
    showResult(all, [{ label: "Undo this", fn: () => undoLast() }]);
    setStatus("Added " + first + (todo.length > 1 ? " … " + last : "") + ": " + plural(spans, "spanner") + ", " + plural(locs, "locator") + (png ? ", " + plural(png.placed.length, "PNG") + " on V" + (png.track + 1) : "") + ".");
    await refreshSeq();
  });
}

async function saveLog() {
  try {
    const res = await writeFileSmart("ShotToolkit_log.txt", $("log").value, ["txt"]);
    setStatus(res.cancelled ? "Save cancelled" : "Saved log to " + res.where);
  } catch (e) { setStatus("Save failed: " + errMsg(e)); }
}

// ------------------------------------------------------------------ settings file (share a set-up with the team)
const CFG_KEYS = ["fmtPrefix", "fmtEp", "fmtTag", "fmtTagLabel", "tagNeighbour", "numStart", "numStep", "numPad", "numCont", "numScope", "numMode", "defTag", "rules",
  "mkSpan", "mkLoc", "mkPng", "colSpan", "colInh", "colLoc", "pngX", "pngY", "pngAnchor", "pngBase", "pngBin", "outDir", "source", "style"];   // driveDir is deliberately not here: a settings file must not be able to switch remote control on
function takeSettings(o) {
  if (!o || typeof o !== "object") return 0;
  let n = 0;
  // only values of the right kind are taken from a settings file
  const KIND = {
    bool: ["fmtEp", "fmtTag", "tagNeighbour", "numCont", "mkSpan", "mkLoc", "mkPng"],
    text: ["fmtPrefix", "fmtTagLabel", "defTag", "rules", "pngBase", "pngBin", "outDir"],
    num: ["numStart", "numStep", "numPad", "pngX", "pngY"],
    colour: ["colSpan", "colInh", "colLoc"],
  };
  const ONE_OF = { numScope: ["episode", "camera"], numMode: ["slot", "append"], source: ["markers", "both", "clips"], pngAnchor: ["tl", "tr", "bl", "br"], style: STYLES };
  for (const k of CFG_KEYS) {
    let v = o[k];
    if (v === undefined || v === null) continue;
    if (KIND.bool.includes(k)) v = v === true || v === "true" || v === 1;
    else if (KIND.text.includes(k)) v = String(v);
    else if (KIND.num.includes(k)) { v = Number(v); if (!isFinite(v)) continue; }
    else if (KIND.colour.includes(k)) { v = String(v); if (v !== "" && !/^[0-7]$/.test(v)) continue; }
    else if (ONE_OF[k] && !ONE_OF[k].includes(v)) continue;
    cfg[k] = v; n++;
  }
  saveCfg(); applyFormat(); cfgToInputs(); setStyle(cfg.style); renderNav(currentPage());
  return n;
}
async function saveSettings() {
  return withBusy("Save settings", async () => {
    readNumInputs();
    const o = { shotToolkitSettings: 1 };
    for (const k of CFG_KEYS) if (cfg[k] !== undefined) o[k] = cfg[k];
    const res = await writeFileSmart("ShotToolkit_settings.json", JSON.stringify(o, null, 1), ["json"]);
    setStatus(res.cancelled ? "Save cancelled" : "Settings saved to " + res.where);
  });
}
async function loadSettings(pathArg) {
  return withBusy("Load settings", async () => {
    let text, name;
    if (typeof pathArg === "string") { text = require("fs").readFileSync(pathArg, "utf-8"); name = pathArg.split("/").pop(); }
    else {
      const f = await fsStore.getFileForOpening({ types: ["json"] });
      if (!f) return;
      text = await f.read(); name = f.name;
    }
    let o = null;
    try { o = JSON.parse(String(text)); } catch (e) { /* not JSON */ }
    if (!o || typeof o !== "object" || !(o.shotToolkitSettings || o.shotCodeOverlaySettings)) throw new Error(name + " is not a Shot Toolkit settings file");
    const n = takeSettings(o);
    proposal = []; renderProposal();
    await refreshSeq();
    setStatus("Loaded " + n + " settings from " + name + ". Shot codes now look like " + $("idSample").textContent + ".");
  });
}
async function chooseFolder(inputId, after) {
  try {
    const f = await fsStore.getFolder();
    if (!f || !f.nativePath) return;
    $(inputId).value = f.nativePath;
    after();
  } catch (e) { setStatus("Could not choose a folder: " + errMsg(e) + ". Type the path instead."); }
}

// ------------------------------------------------------------------ wiring
fillColorSelects();
function cfgToInputs() {
  $("selSource").value = cfg.source;
  $("chkRange").checked = cfg.rangeOnly;
  $("fmtPrefix").value = cfg.fmtPrefix; $("fmtEp").checked = !!cfg.fmtEp; $("fmtTag").checked = cfg.fmtTag !== false;
  $("fmtTagLabel").value = tagLabel(); $("tagNeighbour").checked = cfg.tagNeighbour !== false; $("outDir").value = cfg.outDir || "";
  $("numEp").value = cfg.ep; $("numStart").value = String(cfg.numStart); $("numStep").value = String(cfg.numStep);
  $("numPad").value = String(cfg.numPad); $("chkCont").checked = cfg.numCont; $("defTag").value = cfg.defTag; $("rules").value = cfg.rules;
  $("chkScope").checked = cfg.numScope !== "camera";
  $("numMode").value = cfg.numMode === "append" ? "append" : "slot";
  $("mkSpan").checked = cfg.mkSpan !== false; $("mkLoc").checked = cfg.mkLoc !== false; $("mkPng").checked = cfg.mkPng !== false;
  $("colSpan").value = cfg.colSpan; $("colInh").value = cfg.colInh; $("colLoc").value = cfg.colLoc;
  syncSwatches();
  updateFormatUi();
}
cfgToInputs();
rebuildUsed();
$("usedForget").addEventListener("click", forgetUsed);
$("ver").textContent = "v" + VERSION;
showStatus("");

for (const it of $$(".goto")) it.addEventListener("click", () => showPage(it.getAttribute("data-goto")));
for (const b of $$("#sizeBtns [data-zoom]")) b.addEventListener("click", () => setZoom(Number(b.getAttribute("data-zoom"))));
for (const b of $$("#styleBtns [data-style]")) b.addEventListener("click", () => setStyle(b.getAttribute("data-style")));
$("btnRefresh").addEventListener("click", () => refreshSeq().then(() => setStatus("Read " + $("seqName").textContent + ": " + $("seqMeta").textContent)));

$("selSource").addEventListener("change", () => { cfg.source = $("selSource").value; saveCfg(); });
$("chkRange").addEventListener("change", () => { cfg.rangeOnly = $("chkRange").checked; saveCfg(); });
$("selTarget").addEventListener("change", () => setCutTrack(Number($("selTarget").value)));
$("btnAuto").addEventListener("click", () => withBusy("Auto-pick", async () => { const ctx = await ctxChecked(); await autoPickTrack(ctx.seq); }));
$("btnScan").addEventListener("click", scan);
$("btnSrt").addEventListener("click", exportSrt);

// action pages: live sample on every edit
for (const p of $$(".page").filter((x) => x.getAttribute("data-verb"))) for (const x of p.querySelectorAll("input, select, textarea")) { x.addEventListener("input", updateSample); x.addEventListener("change", updateSample); }
for (const x of [$("actSetColor"), $("actRange")]) x.addEventListener("change", updateSample);
for (const b of $$("#editModes .seg")) b.addEventListener("click", () => { cfg.editMode = b.getAttribute("data-mode"); saveCfg(); showEditMode(); updateSample(); });
$("btnAct").addEventListener("click", () => { if (!$("btnAct").disabled) runAction(); });
$("btnClearForm").addEventListener("click", () => { clearOptions(currentPage()); updateSample(); });
$("undoLink").addEventListener("click", () => undoLast());

for (const id of ["numEp", "numStart", "numStep", "numPad", "chkCont", "chkScope", "defTag", "tagNeighbour", "outDir", "rules", "numMode", "mkSpan", "mkLoc", "mkPng", "colSpan", "colInh", "colLoc"]) {
  $(id).addEventListener("change", () => { readNumInputs(); numberProposal(); renderProposal(); });
}
// a change to the code format means the sequence has to be read again: other markers are shot codes now
for (const id of ["fmtPrefix", "fmtEp", "fmtTag", "fmtTagLabel"]) {
  $(id).addEventListener("change", () => { readNumInputs(); cfgToInputs(); renderNav(currentPage()); proposal = []; renderProposal(); refreshSeq(); });
}
$("btnSaveCfg").addEventListener("click", saveSettings);
$("btnLoadCfg").addEventListener("click", () => loadSettings());
$("btnOutDir").addEventListener("click", () => chooseFolder("outDir", () => { readNumInputs(); }));
$("btnPngBase").addEventListener("click", () => chooseFolder("pngBase", readPngInputs));
$("btnFromSel").addEventListener("click", fromSelection);
$("btnFromHere").addEventListener("click", fromHere);
$("btnFromRange").addEventListener("click", fromRange);
$("btnFromMarkers").addEventListener("click", fromUncodedMarkers);
$("btnFromCsv").addEventListener("click", () => fromCsv());
$("btnLoadUsed").addEventListener("click", loadUsed);
$("btnNumber").addEventListener("click", async () => { try { const ctx = await ctxChecked(); ctxCache = ctx; await refreshUsed(ctx); numberProposal(); renderProposal(); setStatus("Renumbered against the markers in this sequence"); } catch (e) { setStatus("Renumber failed: " + errMsg(e)); } });
$("btnCreate").addEventListener("click", createMarkers);
$("btnClear").addEventListener("click", () => { proposal = []; renderProposal(); numberProposal(); setStatus("List cleared"); });
$("btnLog").addEventListener("click", saveLog);

// PNG overlays page
for (const id of ["pngTrack", "pngTrackA"]) $(id).addEventListener("change", () => { setPngTrack(Number($(id).value)); pngTrackNote = ""; updatePngUi(); });
for (const id of ["pngX", "pngY", "pngBase", "pngBin"]) $(id).addEventListener("change", readPngInputs);
for (const b of $$("[data-nudge]")) b.addEventListener("click", () => { const v = b.getAttribute("data-nudge").split(","); nudgePng(Number(v[0]), Number(v[1])); });
for (const l of $$("[data-corner]")) l.addEventListener("click", () => { cfg.pngAnchor = l.getAttribute("data-corner"); saveCfg(); updatePngUi(); });
$("btnPngAuto").addEventListener("click", () => withBusy("Find PNG track", async () => { const ctx = await ctxChecked(); await pickPngTrack(ctx, true); updatePngUi(); }));
$("btnPngCheck").addEventListener("click", checkOverlays);
$("btnPngMake").addEventListener("click", makeOverlaysForMarkers);
$("btnMvScreen").addEventListener("click", moveOnScreen);
$("btnMvTrack").addEventListener("click", moveToTrack);
$("mvTrack").addEventListener("change", () => { mvTrackPicked = true; });
$("btnMvTime").addEventListener("click", moveInTime);

// ------------------------------------------------------------------ remote control (for automated tests)
// Off unless a "drive" folder sits next to the plugin files (or the panel's own stored settings name one: never a
// shared settings file). While switched on, the panel reads cmd.json in that folder every 1.5 s, runs the same code
// a click runs, then writes result.json. Every command that writes anything (markers, overlays, settings, the queue,
// files) only runs on a sequence whose name starts with "ZZ_".
let DRIVE_DIR = String(cfg.driveDir || "").trim().replace(/\/+$/, "");
let driveLast = null, driveRunning = false;
function driveRead(file) { try { return JSON.parse(require("fs").readFileSync(DRIVE_DIR + "/" + file, "utf-8")); } catch (e) { return null; } }
function driveWrite(obj) { try { require("fs").writeFileSync(DRIVE_DIR + "/result.json", JSON.stringify(obj, null, 1)); } catch (e) { log("Drive: cannot write result (" + errMsg(e) + ")"); } }
function driveState() {
  return {
    version: VERSION, page: currentPage(), sequence: $("seqName").textContent, fps: ctxCache ? ctxCache.fps : null, dropFrame: ctxCache ? !!ctxCache.df : null, displayFormat: ctxCache ? String(ctxCache.vdf) : null, displayFormats: (() => { const S = ppro.SequenceSettings || {}, o = {}; for (const k of ["VIDEO_DISPLAY_FORMAT_2997", "VIDEO_DISPLAY_FORMAT_2997_NON_DROP", "VIDEO_DISPLAY_FORMAT_23976", "VIDEO_DISPLAY_FORMAT_25", "VIDEO_DISPLAY_FORMAT_FRAMES"]) o[k.replace("VIDEO_DISPLAY_FORMAT_", "")] = String(S[k]); return o; })(), playheadTc: (ctxCache && probeAt !== null) ? tc(ctxCache, probeAt) : null, meta: $("seqMeta").textContent, status: statusMsg,
    viewAll: "", sample: { before: $("sampBefore").textContent, after: $("sampAfter").textContent, count: $("sampCount").textContent, button: $("btnAct").disabled ? "disabled" : "enabled" },
    results: $("results").classList.contains("hidden") ? null : lastResult, undoReady: !!lastUndo,
    cut: cfg.target,
    format: Object.assign({ label: tagLabel() }, Core.getFormat()),
    inputs: { ep: $("numEp").value, start: $("numStart").value, step: $("numStep").value, pad: $("numPad").value, cont: $("chkCont").checked, scope: $("chkScope").checked, defTag: $("defTag").value, rangeOnly: $("chkRange").checked, source: $("selSource").value, numInfo: $("numInfo").textContent, numSample: $("numSample").textContent },
    make: { span: cfg.mkSpan, loc: cfg.mkLoc, png: cfg.mkPng, colSpan: cfg.colSpan, colInh: cfg.colInh, colLoc: cfg.colLoc, numMode: cfg.numMode },
    png: { track: pngTrack, note: pngTrackNote, x: cfg.pngX, y: cfg.pngY, anchor: cfg.pngAnchor || "tl", where: $("pngWhere").textContent, renderer: !!Png,
      plan: pngPlan ? pngPlan.map((q) => q.code + ":" + q.state) : null },
    proposal: proposal.map((r) => ({ code: r.finalCode, state: r.state, tag: r.tag, include: r.include, origin: r.origin, start: +r.start.toFixed(3), end: +r.end.toFixed(3), note: r.note, preset: r.preset })),
    plan: plan ? { jobs: plan.jobs.length, states: plan.jobs.reduce((a, j) => { a[j.state] = (a[j.state] || 0) + 1; return a; }, {}), flagged: plan.jobs.filter((j) => j.flags && j.flags.length).map((j) => j.code + ": " + j.flags.join("; ")), skipped: plan.skipped.map((s) => s.what + " (" + s.why + ")") } : null,
  };
}
// fill an action page's form like a person would: { field, prefix, suffix, to, value, find, list, addTag, keepNotes, color, setColor, range }
function driveFill(name, a) {
  name = canonPage(name);
  const el = pageEl(name);
  for (const k of Object.keys(a || {})) {
    if (k === "setColor" && name !== "matchlist") { $("actSetColor").value = a[k] === null ? "" : String(a[k]); continue; }
    if (k === "range") { $("actRange").checked = !!a[k]; continue; }
    const x = pickField(name, k);
    if (!x) throw new Error("page " + name + " has no field " + k);
    if (x.type === "checkbox") x.checked = !!a[k]; else x.value = a[k] === null ? "" : String(a[k]);
  }
  updateSample();
}
const DRIVE_WRITES = { create: 1, act: 1, undo: 1 };
let driveExtraOut = null;   // read-only data a drive action hands back (markerColors)
async function driveRun(cmd) {
  const a = cmd.args || {};
  const set = (id, v, prop) => { if (v !== undefined) { $(id)[prop || "value"] = v; } };
  switch (cmd.action) {
    case "state": return;
    case "zoom": setZoom(Number(a.pct) || 100); return;
    case "style": setStyle(a.style); return;
    case "audit": driveExtraOut = layoutAudit(); return;
    case "page": showPage(a.name); return;
    case "fill": showPage(a.page); clearOptions(a.page); driveFill(a.page, a.fields); return;
    case "act": showPage(a.page); clearOptions(a.page); driveFill(a.page, a.fields); return runAction(a.page);
    case "undo": return undoLast();
    case "refresh": await refreshSeq(); return;
    case "set":
      if (a.cfg && typeof a.cfg === "object") takeSettings(a.cfg);
      set("numEp", a.ep); set("numStart", a.start); set("numStep", a.step); set("numPad", a.pad);
      set("chkCont", a.cont, "checked"); set("chkScope", a.scope, "checked"); set("defTag", a.defTag);
      set("chkRange", a.rangeOnly, "checked"); set("selSource", a.source); set("colSpan", a.newColor);
      set("numMode", a.numMode); set("mkSpan", a.mkSpan, "checked"); set("mkLoc", a.mkLoc, "checked"); set("mkPng", a.mkPng, "checked");
      set("colSpan", a.colSpan); set("colInh", a.colInh); set("colLoc", a.colLoc);
      if (a.pngTrack !== undefined) { setPngTrack(Number(a.pngTrack)); pngTrackNote = ""; }
      if (a.pngX !== undefined) cfg.pngX = Number(a.pngX);
      if (a.pngY !== undefined) cfg.pngY = Number(a.pngY);
      if (a.pngAnchor !== undefined) cfg.pngAnchor = String(a.pngAnchor);
      if (a.pngBase !== undefined) cfg.pngBase = String(a.pngBase);
      if (a.pngScope !== undefined) $("pngScope").value = String(a.pngScope);
      if (a.mvScope !== undefined) $("mvScope").value = String(a.mvScope);
      if (a.mvTrack !== undefined) { $("mvTrack").value = String(a.mvTrack); mvTrackPicked = true; }
      set("mvDx", a.mvDx); set("mvDy", a.mvDy); set("mvFrames", a.mvFrames);
      syncSwatches(); updatePngUi();
      if (a.rangeOnly !== undefined) cfg.rangeOnly = !!a.rangeOnly;
      if (a.source !== undefined) cfg.source = a.source;
      readNumInputs(); saveCfg(); numberProposal(); renderProposal(); return;
    case "scan": showPage("shots"); return scan();
    case "srt": showPage("captions"); return exportSrt();
    case "tidy": case "cleannames": showPage("cleannames"); clearOptions("cleannames"); return runAction("cleannames");
    case "fromSel": showPage("newcodes"); return fromSelection();
    case "fromHere": showPage("newcodes"); return fromHere();
    case "fromRange": showPage("newcodes"); return fromRange();
    case "fromMarkers": showPage("newcodes"); return fromUncodedMarkers();
    case "csv": showPage("newcodes"); return fromCsv(String(a.path));
    case "renumber": { const ctx = await getCtx(); ctxCache = ctx; await refreshUsed(ctx); numberProposal(); renderProposal(); return; }
    case "row": {
      const r = proposal[a.index]; if (!r) throw new Error("no row " + a.index);
      if (a.include !== undefined) r.include = !!a.include;
      if (a.tag !== undefined) r.tag = String(a.tag).toUpperCase();
      if (a.note !== undefined) r.note = String(a.note);
      numberProposal(); renderProposal(); return;
    }
    case "create": return createMarkers();
    case "clear": proposal = []; renderProposal(); return;
    // for looking at the real panel: scroll a page
    case "scroll": $("body").scrollTop = Number(a.top) || 0; return;
    case "pngCheck": showPage("overlays"); return checkOverlays();
    case "pngMake": showPage("overlays"); return makeOverlaysForMarkers();
    case "pngFind": { const ctx = await getCtx(); await pickPngTrack(ctx, true); updatePngUi(); return; }
    case "mvScreen": showPage("overlays"); return moveOnScreen();
    case "mvTrack": showPage("overlays"); return moveToTrack();
    case "mvTime": showPage("overlays"); return moveInTime();
    case "overlayClips": { const ctx = await getCtx(); const cs = await readClips(ctx.seq, a.track === undefined ? pngTrack : Number(a.track)); driveExtraOut = cs.map((c) => ({ name: c.name, start: +c.start.toFixed(4), end: +c.end.toFixed(4) })); return; }
    case "markerColors": { const ctx = await getCtx(); const ms = await readMarkers(ctx.seq); driveExtraOut = ms.map((m) => ({ name: m.name, start: +m.start.toFixed(4), dur: +m.duration.toFixed(4), color: m.color })); return; }
    default: throw new Error("unknown action " + cmd.action);
  }
}
DRIVE_WRITES.tidy = 1; DRIVE_WRITES.cleannames = 1; DRIVE_WRITES.pngMake = 1; DRIVE_WRITES.mvScreen = 1; DRIVE_WRITES.mvTrack = 1; DRIVE_WRITES.mvTime = 1;
// everything that changes the user's settings, fills or empties the queue, or writes a file is held to ZZ_ sequences too
for (const k of ["set", "csv", "fromSel", "fromHere", "fromRange", "fromMarkers", "row", "clear", "renumber", "srt", "fill", "pngFind"]) DRIVE_WRITES[k] = 1;
// a tick can reach the panel as change, click or input depending on the host, and none of them at all in some
// builds: every poll also compares the box with what it was, so the panel switches on whichever way it hears it
let driveWasOn = false, beatKey = "";
function driveBeat(extra) {
  // tiny status file that says why the panel is not answering (only rewritten when something changes)
  const b = { version: VERSION, checked: !!$("chkDrive").checked, on: driveWasOn, busy, driveRunning, last: driveLast };
  const k = JSON.stringify(b) + (extra || "");
  if (k === beatKey) return;
  beatKey = k;
  try { require("fs").writeFileSync(DRIVE_DIR + "/heartbeat.json", JSON.stringify(Object.assign(b, { extra: extra || null, at: new Date().toISOString() }), null, 1)); } catch (e) { /* folder not there yet */ }
}
let driveBox = false;   // last state seen on the (hidden) checkbox: the poll only acts when the box itself changes
function driveSwitch(want) {
  if (want === undefined) {
    const box = !!$("chkDrive").checked;
    if (box === driveBox) return;
    driveBox = box; want = box;
  }
  const on = !!want;
  if (on === driveWasOn) return;
  driveWasOn = on;
  try {
    if (on) {
      try { require("fs").mkdirSync(DRIVE_DIR, { recursive: true }); } catch (e) { /* exists */ }
      const prev = driveRead("cmd.json"); driveLast = prev && prev.id;   // do not replay an old command
      let st = {}; try { st = driveState(); } catch (e) { log("Drive: state not readable (" + errMsg(e) + ")"); }
      driveWrite(Object.assign({ id: driveLast || null, ready: true, readyAt: new Date().toISOString() }, st));
      log("Remote control on: panel actions can be run via " + DRIVE_DIR + " (writes only on ZZ_ sequences)");
    } else log("Drive off");
  } catch (e) { log("Drive switch failed: " + errMsg(e)); }
  $("driveInfo").textContent = on ? "Drive: on" : "";
  $("btnDrive").textContent = on ? "Stop remote control" : "Remote control";
  if (on) $("btnDrive").classList.add("primary"); else $("btnDrive").classList.remove("primary");
  driveBeat();
}
// enable.json {"until": ISO time} in that folder turns it on without the button, until it expires
let driveByFile = false, driveCapLogged = false;
function driveEnableFile() {
  const en = driveRead("enable.json");
  // an enable file counts for at most 8 hours ahead: a date further out is ignored (and said so once)
  const until = en && en.until ? Date.parse(en.until) : NaN;
  const tooFar = until > Date.now() + 8 * 3600 * 1000;
  if (tooFar && !driveCapLogged) { driveCapLogged = true; log("Drive: enable.json ignored, its until time is more than 8 hours away"); }
  const ok = !!(until > Date.now() && !tooFar);
  if (ok && !driveWasOn) { driveByFile = true; log("Drive: enable.json found (until " + en.until + ")"); driveSwitch(true); }
  else if (!ok && driveByFile && driveWasOn) { driveByFile = false; log("Drive: enable.json expired or removed"); driveSwitch(false); }
}
async function drivePoll() {
  try { driveSwitch(); driveEnableFile(); driveBeat(); } catch (e) { /* never stop polling */ }
  if (!driveWasOn || driveRunning || busy || !DRIVE_DIR) return;
  const cmd = driveRead("cmd.json");
  if (!cmd || !cmd.id || cmd.id === driveLast) return;
  driveLast = cmd.id; driveRunning = true;
  const logStart = ($("log").value || "").length;
  const out = { id: cmd.id, action: cmd.action, ok: true, error: null, startedAt: new Date().toISOString() };
  try {
    await refreshSeq();
    const seqName = $("seqName").textContent || "";
    if (DRIVE_WRITES[cmd.action] && !/^ZZ_/.test(seqName)) throw new Error("driven writes only run on a ZZ_ test sequence; active is " + seqName);
    log("Drive: " + cmd.action + (cmd.args ? " " + JSON.stringify(cmd.args) : ""));
    await driveRun(cmd);
  } catch (e) { out.ok = false; out.error = errMsg(e); log("Drive error: " + out.error); }
  try {
    out.log = ($("log").value || "").slice(logStart).trim().split("\n");
    if (out.log.some((l) => / failed: /.test(l))) out.ok = false;
    if (driveExtraOut) { out.data = driveExtraOut; driveExtraOut = null; }
    Object.assign(out, driveState());
  } catch (e) { out.ok = false; out.error = (out.error ? out.error + "; " : "") + "state not readable: " + errMsg(e); }
  out.finishedAt = new Date().toISOString();
  driveWrite(out);
  driveRunning = false;
}
$("chkDrive").checked = false;   // never on after a reload: tick it for a test session
for (const ev of ["change", "click", "input"]) $("chkDrive").addEventListener(ev, () => setTimeout(driveSwitch, 0));
// Premiere's UXP does not always report the checkbox as ticked, so a button drives the (hidden) box
$("btnDrive").addEventListener("click", () => driveSwitch(!driveWasOn));
// layout problems on the page that is showing (for the automated checks): anything outside the panel, cut-off
// text, a label on top of its control
function layoutAudit() {
  const W = $("app").clientWidth || window.innerWidth, out = [], bad = new Set();
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.classList.contains("hidden"); };
  const name = (e) => (e.id ? "#" + e.id : e.className ? "." + String(e.className).split(" ")[0] : e.tagName.toLowerCase()) + " \"" + String(e.textContent || e.value || "").trim().replace(/\s+/g, " ").slice(0, 28) + "\"";
  const b = $("body");
  if (b.scrollWidth > b.clientWidth + 1) out.push("body scrolls sideways: " + b.scrollWidth + " > " + b.clientWidth);
  const foot = document.querySelector("#app .foot");
  if (foot && foot.getBoundingClientRect().bottom > window.innerHeight + 1) out.push("footer is below the window: " + Math.round(foot.getBoundingClientRect().bottom) + " > " + window.innerHeight);
  if (b.clientHeight < 0.25 * $("app").clientHeight) out.push("form area is too small: " + b.clientHeight + " of " + $("app").clientHeight);
  for (const e of $$("#app *")) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if ((r.right > W + 1.5 || r.left < -1.5) && !(e.parentElement && bad.has(e.parentElement))) { bad.add(e); out.push("outside the panel (x " + Math.round(r.left) + ".." + Math.round(r.right) + " of " + W + "): " + name(e)); }
    else if (e.parentElement && bad.has(e.parentElement)) bad.add(e);
  }
  for (const e of $$("#app label, #app .pill, #app .code, #app .link, #pgTitle, #pgSub, #seqName, #app .bar")) if (vis(e) && e.scrollWidth > e.clientWidth + 1) out.push("text cut off: " + name(e));
  for (const row of $$("#app .frow")) {
    const l = row.querySelector("label"), c = row.querySelector(".ctl");
    if (!l || !c || !vis(l) || !vis(c) || l.parentElement !== row) continue;
    const p = l.getBoundingClientRect(), q = c.getBoundingClientRect();
    if (p.width > 2 && q.width > 2 && p.right > q.left + 2 && p.bottom > q.top + 2 && q.bottom > p.top + 2) out.push("label on top of its control: " + name(l));
  }
  return { width: W, height: $("app").clientHeight, zoom: cfg.zoom, page: currentPage(), classes: $("app").className, issues: out };
}
// with no such folder there is no remote control: the box stays hidden and nothing is written. A plugin loaded
// from its source folder (UXP Developer Tools) may also keep one next to its files, in "drive".
(async () => {
  if (!DRIVE_DIR) { try { const pf = await fsStore.getPluginFolder(); if (pf && pf.nativePath) DRIVE_DIR = String(pf.nativePath).replace(/\/+$/, "") + "/drive"; } catch (e) { /* not available here */ } }
  let driveHere = false;
  try { require("fs").readdirSync(DRIVE_DIR); driveHere = !!DRIVE_DIR; } catch (e) { driveHere = false; }
  if (driveHere) {
    setInterval(() => { drivePoll().catch((e) => driveBeat("poll error: " + errMsg(e))); }, 1500);
    driveBeat("loaded");
  } else $("driveBox").classList.add("hidden");
})();

// hooks for the browser preview tests (test/preview_flows.js)
window.ShotCodePanel = { fromCsv, runAction, undoLast, refreshSeq, showPage, makeOverlays, checkOverlays, loadSettings, saveSettings, takeSettings };

// Premiere's select shows blank (no value) until a value is set: start each one on its first option.
// Setting .value is what Premiere honours.
for (const sel of $$("select")) {
  const v = sel.value;
  if (v !== undefined && v !== null && v !== "") continue;
  const first = sel.querySelector("option");
  if (first) { try { sel.value = first.getAttribute("value") || ""; } catch (e) { log("select default: " + errMsg(e)); } }
}
syncSwatches();

setStyle(cfg.style);
setZoom(cfg.zoom || 100);
showPage(cfg.page || PAGE_DEFAULT);
log("Shot Toolkit " + VERSION + " on Premiere" + (Png ? "" : " (PNG renderer not loaded)"));
refreshSeq().then((s) => log(s ? "Ready. Active sequence: " + s.name : "Ready. Open a sequence and press ↻."));
