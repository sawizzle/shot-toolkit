"use strict";
const assert = require("assert");
const C = require("../core.js");
// most of this file uses the four-part form SHOW_<episode>_<middle>_<number>; the other forms are at the end
C.setFormat({ prefix: "SHOW", ep: true, tag: true });

// shot code detection (codes taken from real Flow shots)
const cases = {
  "SHOW_026_TA_1010": "SHOW_026_TA_1010",
  "SHOW_026_FX6_BC_1030.mov": "SHOW_026_FX6_BC_1030",
  "SHOW_020_GP_068_1680_V1": "SHOW_020_GP_068_1680",
  "SHOW_027_B2_02702010": "SHOW_027_B2_02702010",
  "SHOW_026_TA_1010_20261101": "SHOW_026_TA_1010",
  "SHOW_021_F1_12210_QT_REF": "SHOW_021_F1_12210",
  "show_305_dji_30507386_v02.mov": "SHOW_305_DJI_30507386",
  "A001C003_240131_R1AB.MXF": null,
  "": null,
};
for (const [input, want] of Object.entries(cases)) assert.strictEqual(C.findShotCode(input), want, "findShotCode(" + input + ")");
assert.strictEqual(C.findShotCode("nope", "x SHOW_026_D_1000 y"), "SHOW_026_D_1000");

// bump
assert.strictEqual(C.bumpCode("SHOW_026_TA_1010", 10), "SHOW_026_TA_1020");
assert.strictEqual(C.bumpCode("SHOW_020_GP_006_2020", 10), "SHOW_020_GP_006_2030");
assert.strictEqual(C.bumpCode("SHOW_026_TA_0990", 10), "SHOW_026_TA_1000");
assert.strictEqual(C.bumpCode("SHOW_026_TA_0090", 10), "SHOW_026_TA_0100");

// timecode
assert.strictEqual(C.formatTC(0, 23.976, (3597 * 24) / 23.976), "00:59:57:00");
assert.strictEqual(C.formatTC(1.5, 24, 0), "00:00:01:12");
assert.strictEqual(C.formatTC(3600, 24, 0), "01:00:00:00");
assert.ok(Math.abs(C.fpsFromTimebase("10594584000") - 23.976) < 0.001);

// text values
const doc = JSON.stringify({ textEditValue: "OLD", fontEditValue: ["x"], fontSizeEditValue: 40 });
const built = JSON.parse(C.buildTextValue(doc, "NEW"));
assert.strictEqual(built.textEditValue, "NEW");
assert.strictEqual(built.fontSizeEditValue, 40);
assert.strictEqual(C.buildTextValue("plain", "NEW"), "NEW");
assert.strictEqual(C.readTextValue(doc), "OLD");
assert.strictEqual(C.readTextValue("plain"), "plain");
assert.ok(C.looksLikeText(doc));
assert.ok(!C.looksLikeText("plain"));

// planning
const clips = [
  { index: 0, name: "SHOW_026_TA_1010.mov", source: "SHOW_026_TA_1010.mov", start: 0, end: 4, startTicks: "0", endTicks: "4" },
  { index: 1, name: "A001_C002.mxf", source: "A001_C002.mxf", start: 4, end: 9, startTicks: "4", endTicks: "9" },
  { index: 2, name: "B001_C003.mxf", source: "B001_C003.mxf", start: 9, end: 12, startTicks: "9", endTicks: "12" },
  { index: 3, name: "SHOW_026_DA_1040.mov", source: "x.mov", start: 12, end: 15, startTicks: "12", endTicks: "15" },
];
const markers = [
  { name: "SHOW_026_TA_1020", comments: "", start: 5, duration: 0, startTicks: "5" },
  { name: "scope note", comments: "SHOW_026_BA_1030 bg crew", start: 9.5, duration: 0, startTicks: "9.5" },
  { name: "just a note", comments: "", start: 1, duration: 0, startTicks: "1" },
  { name: "SHOW_026_ZZ_9999", comments: "", start: 40, duration: 0, startTicks: "40" },
];

let r = C.planJobs({ clips, markers, overlays: [], source: "clips" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_026_TA_1010", "SHOW_026_DA_1040"]);

r = C.planJobs({ clips, markers, overlays: [], source: "markers" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_026_TA_1020", "SHOW_026_BA_1030"]);
assert.strictEqual(r.jobs[0].start, 4); // zero-length marker takes the whole clip under it
assert.strictEqual(r.jobs[0].end, 9);
assert.strictEqual(r.skipped.length, 2);

r = C.planJobs({ clips, markers, overlays: [], source: "both" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_026_TA_1010", "SHOW_026_TA_1020", "SHOW_026_BA_1030", "SHOW_026_DA_1040"]);

// marker beats clip name on the same clip
r = C.planJobs({
  clips, source: "both", overlays: [],
  markers: [{ name: "SHOW_026_TA_1011", comments: "", start: 1, duration: 0, startTicks: "1" }],
});
assert.ok(r.jobs.some((j) => j.code === "SHOW_026_TA_1011"));
assert.ok(!r.jobs.some((j) => j.code === "SHOW_026_TA_1010"));

// range marker
r = C.planJobs({
  clips, source: "markers", overlays: [],
  markers: [{ name: "SHOW_026_NEW_2000", comments: "", start: 6, duration: 2, startTicks: "6", endTicks: "8" }],
});
assert.strictEqual(r.jobs[0].start, 6);
assert.strictEqual(r.jobs[0].end, 8);

// existing overlays
r = C.planJobs({
  clips, markers, source: "both",
  overlays: [
    { index: 0, code: "SHOW_026_TA_1010", text: "SHOW_026_TA_1010", start: 0, end: 4 },
    { index: 1, code: "SHOW_026_WRONG_1", text: "SHOW_026_WRONG_1", start: 4, end: 9 },
  ],
});
const by = Object.fromEntries(r.jobs.map((j) => [j.code, j.state]));
assert.strictEqual(by["SHOW_026_TA_1010"], "exists");
assert.strictEqual(by["SHOW_026_TA_1020"], "differs");
assert.strictEqual(by["SHOW_026_BA_1030"], "new");

// duplicate marker on one clip is flagged
r = C.planJobs({
  clips, source: "markers", overlays: [],
  markers: [
    { name: "SHOW_026_AA_1000", start: 1, duration: 0, startTicks: "1" },
    { name: "SHOW_026_AA_1010", start: 2, duration: 0, startTicks: "2" },
  ],
});
assert.deepStrictEqual(r.jobs.map((j) => j.state), ["new", "dup"]);

// markers the way they turn up in a working cut: code + hashtags, long spans, repeats, other episodes, zero-length
r = C.planJobs({
  clips: [], source: "markers", overlays: [],
  markers: [
    { name: "SHOW_021_CAMA_11580  #vfx  #screenfix  #screenfixwide", comments: "SHOW_021_CAMA_11580  #vfx", start: 43.418375, duration: 3.25325 },
    { name: "SHOW_021_D_13340  #vfx", start: 100, duration: 2 },
    { name: "SHOW_021_D_13340  #vfx", start: 200, duration: 2 },
    { name: "SHOW_020_CAMB_D_8540  #vfx  #screen", start: 52.9, duration: 4.6 },
    { name: "Robin Example", comments: "VFX - sky fill\r\rFrame.io Comment ID: 0a1b2c3d", start: 28.36, duration: 0 },
    { name: "", comments: "", start: 3.003, duration: 18.18 },
    { name: "SHOW_021_DR_25000.png  #vfx", start: 483.3, duration: 0 },
  ],
});
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_021_CAMA_11580", "SHOW_020_CAMB_D_8540", "SHOW_021_D_13340", "SHOW_021_D_13340"]);
assert.strictEqual(r.skipped.length, 3);   // frame.io comment, blank marker, zero-length marker with no clip under it
const flagsOf = (code, i) => r.jobs.filter((j) => j.code === code)[i || 0].flags.join("|");
assert.ok(/episode 020/.test(flagsOf("SHOW_020_CAMB_D_8540")));
assert.ok(/used 2x/.test(flagsOf("SHOW_021_D_13340", 1)));
assert.strictEqual(flagsOf("SHOW_021_CAMA_11580"), "");


// ---- numbering: never duplicates, tens, per camera tag
{
  // the built-in rules text is help only: no rule is switched on until someone removes a "#"
  assert.strictEqual(C.parseRules(C.DEFAULT_TAG_RULES).length, 0, "no rule is on by default");
  const rules = C.parseRules([
    "# pattern => TAG, first match wins",
    "_(CAM_[A-Z])_ => $1",
    "^(\\d+[A-Z]?)-\\d+ => $1",
    "SC_?(\\d+) => SC$1",
    "^([A-Z])\\d{3}C\\d{3} => $1",
    "_DRONE_ => DRONE",
    "this line has no arrow",
    "([unclosed => X",
  ].join("\n"));
  assert.strictEqual(rules.length, 5, "notes, lines with no arrow and broken patterns are skipped");
  const tagCases = {
    "23A-4-B.mov": "23A",
    "sc_023_t02.mov": "SC023",
    "A001C003_240131_R1AB.mov": "A",
    "DAY02_CAM_B_0012.mov": "CAM_B",
    "aerial_DRONE_0003.mov": "DRONE",
    "untitled.mov": "",
  };
  for (const [n, want] of Object.entries(tagCases)) assert.strictEqual(C.tagFromName(rules, n), want, "tagFromName(" + n + ")");
  assert.deepStrictEqual(C.parseCode("show_021_CAMC_D_0010"), { ep: "021", tag: "CAMC_D", num: 10, width: 4 });

  const used = C.usedCodeSet(["SHOW_021_DJI_0010  #vfx", "SHOW_021_DJI_0030"], ["show_021_gp_0010"]);
  // default: one count for the episode, whatever the camera
  const items = [{ tag: "DJI" }, { tag: "DJI" }, { tag: "GP" }, { tag: "" }, { tag: "FPV" }];
  C.allocate(items, { used, ep: "021", start: 10, step: 10, pad: 4, continueAfterMax: true });
  assert.deepStrictEqual(items.map((i) => i.finalCode), ["SHOW_021_DJI_0040", "SHOW_021_DJI_0050", "SHOW_021_GP_0060", "", "SHOW_021_FPV_0070"]);
  assert.strictEqual(items[3].state, "needs-tag");
  // each camera on its own
  const perCam = [{ tag: "DJI" }, { tag: "DJI" }, { tag: "GP" }, { tag: "" }, { tag: "FPV" }];
  C.allocate(perCam, { used, ep: "021", start: 10, step: 10, pad: 4, continueAfterMax: true, scope: "camera" });
  assert.deepStrictEqual(perCam.map((i) => i.finalCode), ["SHOW_021_DJI_0040", "SHOW_021_DJI_0050", "SHOW_021_GP_0020", "", "SHOW_021_FPV_0010"]);
  // episode count: a number another camera has is skipped, and a CSV code reusing it is blocked
  const ep2 = [{ tag: "GP" }, { code: "SHOW_021_TA_14600" }];
  C.allocate(ep2, { used: new Set(["SHOW_021_GP_14590", "SHOW_021_B6_14600", "SHOW_021_HD_02106522", "SHOW_021_SA_14960"]), ep: "021", start: 10, step: 10 });
  assert.strictEqual(ep2[0].finalCode, "SHOW_021_GP_14970");   // the odd 8-digit code is ignored
  assert.strictEqual(ep2[1].state, "num-taken");

  // start from the chosen number when nothing exists, and skip anything taken
  const i2 = [{ tag: "DJI" }, { tag: "DJI" }];
  C.allocate(i2, { used: new Set(["SHOW_021_DJI_0020"]), ep: "021", start: 20, step: 10, pad: 4, continueAfterMax: false });
  assert.deepStrictEqual(i2.map((i) => i.finalCode), ["SHOW_021_DJI_0030", "SHOW_021_DJI_0040"]);

  // preset codes are only checked; a taken or repeated one is a dup, and generated codes avoid the preset ones
  const i3 = [{ tag: "DJI", code: "SHOW_021_DJI_0010" }, { tag: "DJI", code: "SHOW_021_DJI_0010" }, { tag: "DJI" }];
  C.allocate(i3, { used: new Set(), ep: "021", start: 10, step: 10, pad: 4, continueAfterMax: false });
  assert.deepStrictEqual(i3.map((i) => i.state), ["ok", "dup", "ok"]);
  assert.strictEqual(i3[2].finalCode, "SHOW_021_DJI_0020");

  // all codes found in a pasted export
  assert.strictEqual(C.findAllShotCodes("a SHOW_021_DJI_0010 b\nSHOW_021_GP_0020_20261101 c").join(","), "SHOW_021_DJI_0010,SHOW_021_GP_0020");
}

// ---- breakdown import
{
  const fps = 23.976;
  const csv = "TC In,TC Out,Camera,Notes\n01:00:10:00,01:00:12:12,DJI,sky\n01:00:20:00,01:00:21:00,,\nbad,01:00:30:00,GP,\n";
  const r = C.parseBreakdown(csv, fps, 3600 * 24 / 23.976 * 0 + 3600 * 24 / 24 * 0);   // offset 0 for the arithmetic below
  assert.strictEqual(r.rows.length, 2);
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.rows[0].tag, "DJI");
  assert.ok(Math.abs(r.rows[0].end - r.rows[0].start - (2 * 24 + 12) / fps) < 1e-6);
  const t = C.parseBreakdown("01:00:10:00\t01:00:11:00\tDJI\tSHOW_021_DJI_0010\n", fps, 0);   // no header: In, Out, Tag, Code
  assert.strictEqual(t.rows[0].code, "SHOW_021_DJI_0010");
  // Excel: BOM, CRLF, a note cell with a comma and a line break inside quotes
  const x = C.parseBreakdown('﻿TC In,TC Out,Camera,Notes\r\n00:00:10:00,00:00:12:00,GP,"sky fill, wide\r\n1 reply"\r\n00:00:20:00,00:00:21:00,TA,ok\r\n', fps, 0);
  assert.strictEqual(x.errors.length, 0);
  assert.strictEqual(x.rows.length, 2);
  assert.strictEqual(x.rows[0].note, "sky fill, wide\r\n1 reply");
  assert.strictEqual(x.rows[1].tag, "TA");
  // timecodes: impossible values are refused, real ones still read
  for (const bad of ["00:00:10:24", "00:61:10:00", "00:00:75:00", "00:00:10.500", "00:00:10:99"]) assert.strictEqual(C.tcToSeconds(bad, 23.976, 0), null, bad + " is not a timecode at 23.976");
  assert.ok(C.tcToSeconds("00:00:10:23", 23.976, 0) > 10, "frame 23 at 23.976 is fine");
  assert.ok(C.tcToSeconds("00:00:10:119", 120, 0) > 10, "frame 119 at 120 is fine");
  assert.ok(C.tcToSeconds("00:00:10;29", 29.97, 0) > 10, "drop-frame ; form still reads");
  // a list that starts at zero on a sequence that starts at 01:00:00:00 is refused row by row, with the line number
  const early = C.parseBreakdown("TC In,TC Out,Notes\n00:00:10:00,00:00:12:00,a\n\n00:00:20:00,00:00:21:00,b\n", 24, 3600);
  assert.strictEqual(early.rows.length, 0, "rows before the sequence start are not queued");
  assert.deepStrictEqual(early.errors, ["line 2: In is before the start of the sequence", "line 4: In is before the start of the sequence"], "real line numbers, blank lines counted");
  const badRow = C.parseBreakdown("TC In,TC Out,Notes\n00:00:10:00,00:00:12:00,ok\n00:00:10:99,00:00:12:00,bad\n", 24, 0);
  assert.strictEqual(badRow.rows.length, 1);
  assert.deepStrictEqual(badRow.errors, ["line 3: cannot read the timecodes"]);
  // a code is not found inside a longer word (another project's TVSHOW_ code), but after a separator it is
  assert.strictEqual(C.findShotCode("TVSHOW_101_023_0010"), null, "TVSHOW_ is not SHOW_");
  assert.strictEqual(C.findShotCode("A001_SHOW_101_023_0020"), "SHOW_101_023_0020", "after an underscore it is found");
  assert.strictEqual(C.findShotCode("see SHOW_101_023_0030, wider"), "SHOW_101_023_0030");
  assert.strictEqual(C.markerNotes("TVSHOW_101_023_0010 paint", ""), "TVSHOW_101_023_0010 paint", "another project's code stays in the notes");
  assert.deepStrictEqual(C.findAllShotCodes("TVSHOW_101_023_0010 and SHOW_101_023_0011"), ["SHOW_101_023_0011"]);
  // a stray quote mark inside a cell (an inch mark) is an ordinary character: no row is lost
  const inch = C.parseBreakdown('TC In,TC Out,Scene,Notes\n00:00:10:00,00:00:12:00,023,replace 12" monitor\n00:00:20:00,00:00:21:00,024,ok\n00:00:30:00,00:00:31:00,025,ok2\n', fps, 0);
  assert.strictEqual(inch.rows.length, 3, "12\" monitor does not swallow the rows after it");
  assert.strictEqual(inch.rows[0].note, 'replace 12" monitor');
  assert.strictEqual(inch.warnings.length, 0);
  const tsv = C.parseBreakdown('TC In\tTC Out\tScene\tNotes\n00:00:10:00\t00:00:12:00\t023\treplace 12" monitor\n00:00:20:00\t00:00:21:00\t024\tok\n00:00:30:00\t00:00:31:00\t025\tok2\n', fps, 0);
  assert.strictEqual(tsv.rows.length, 3, "same in a tab-separated file");
  assert.strictEqual(tsv.rows[0].note, 'replace 12" monitor');
  // a correctly escaped quote inside a quoted cell still works
  const esc = C.parseBreakdown('TC In,TC Out,Scene,Notes\n00:00:10:00,00:00:12:00,023,"replace 12"" monitor"\n00:00:20:00,00:00:21:00,024,ok\n', fps, 0);
  assert.strictEqual(esc.rows.length, 2);
  assert.strictEqual(esc.rows[0].note, 'replace 12" monitor');
  // a cell that opens a quote and never closes it is reported, not silent
  const open = C.parseBreakdown('TC In,TC Out,Scene,Notes\n00:00:10:00,00:00:12:00,023,"never closed\n00:00:20:00,00:00:21:00,024,ok\n', fps, 0);
  assert.ok(open.warnings.some((w) => /never closed/.test(w)), "unclosed quote warns");
  // drop-frame timecodes (a semicolon before the frames) in a comma-separated first line: the commas are the delimiter
  const df = C.parseBreakdown('00:00:10;00,00:00:12;00,023\n', 29.97, 0);
  assert.strictEqual(df.rows.length, 1);
  // a real semicolon-separated file
  const semi = C.parseBreakdown('TC In;TC Out;Scene;Notes\n00:00:10:00;00:00:12:00;023;replace 12" monitor\n00:00:20:00;00:00:21:00;024;ok\n', fps, 0);
  assert.strictEqual(semi.rows.length, 2);
}

// Basic Title stores its text as a localized string table
const sdb = JSON.stringify({ strDB: [{ localeString: "en_US", str: "Your Title Here" }, { localeString: "de_DE", str: "Ihr Titel" }] });
assert.ok(C.looksLikeText(sdb));
assert.strictEqual(C.readTextValue(sdb), "Your Title Here");
assert.strictEqual(C.readTextValue(C.buildTextValue(sdb, "SHOW_021_DJI_0010")), "SHOW_021_DJI_0010");

// ---- captions export
{
  const r = C.toSRT([
    { code: "B", start: 5, end: 9 },
    { code: "A", start: 1, end: 6 },        // runs 1s into B -> trimmed to end a frame before B
    { code: "B", start: 5, end: 9 },        // exact repeat -> dropped
    { code: "Z", start: 20, end: 20 },      // zero length -> dropped
  ], 24);
  assert.strictEqual(r.count, 2);
  assert.deepStrictEqual(r.trimmed, ["A"]);
  assert.deepStrictEqual(r.dropped, ["B", "Z"]);
  const two = C.toSRT([{ code: "X1", start: 1, end: 2 }, { code: "X2", start: 1, end: 2 }], 24);
  assert.strictEqual(two.count, 1);
  assert.deepStrictEqual(two.merged, ["X2"]);
  assert.strictEqual(two.text.split("\n").slice(2, 4).join("|"), "X1|X2");
  const lines = r.text.split("\n");
  assert.strictEqual(lines[0], "1");
  assert.strictEqual(lines[1], "00:00:01,000 --> 00:00:04,958");
  assert.strictEqual(lines[2], "A");
  assert.strictEqual(C.srtTime(3725.5), "01:02:05,500");
  // a marker between frames is put on the nearest frame
  const s = C.toSRT([{ code: "Q", start: 1.01, end: 2.03 }], 24);
  assert.strictEqual(s.text.split("\n")[1], "00:00:01,000 --> 00:00:02,042");
  // 23.976: times are written as timecode (frames / 24), not wall-clock seconds -- Premiere reads them that way.
  // SHOW_022_BA_02208042 starts at frame 66397 (01:46:06:13 with a 01:00:00:00 start) = 2769.308 real s.
  const f = 24000 / 1001;
  const tc = C.toSRT([{ code: "SHOW_022_BA_02208042", start: 66397 / f, end: 66439 / f }], f);
  assert.strictEqual(tc.text.split("\n")[1], "00:46:06,542 --> 00:46:08,292");
  const early = C.toSRT([{ code: "SHOW_022_Z58_02208015", start: 644 / f, end: 690 / f }], f);
  assert.strictEqual(early.text.split("\n")[1], "00:00:26,833 --> 00:00:28,750");
}

// marker notes: code out of the text, hashtags and description kept once
{
  const N = C.markerNotes;
  assert.strictEqual(N("SHOW_029_B2_10230  Beauty pass  #vfx #beauty", "SHOW_029_B2_10230  Beauty pass  #vfx #beauty"), "Beauty pass #vfx #beauty");
  assert.strictEqual(N("SHOW_021_CAMA_11580  #vfx  #screenfix · SHOW_021_CAMA_11580 #vfx #screenfix", ""), "#vfx #screenfix");
  assert.strictEqual(N("VFX marker", "needs a code"), "VFX marker\nneeds a code");
  assert.strictEqual(N("SHOW_029_FPV_10340", "SHOW_029_FPV_10340"), "");
  assert.strictEqual(N("", ""), "");
  assert.strictEqual(N("SHOW_021_CAMB_D_11565", "#vfx PUSH IN / sky fill\r\rFrame.io Comment ID: 11aa"), "#vfx PUSH IN / sky fill\r\rFrame.io Comment ID: 11aa".replace(/[ \t]+/g, " "));
  assert.strictEqual(N("SHOW_029_B2_10230  Beauty  #vfx\n\n1 reply", ""), "Beauty #vfx", "Frame.io's '1 reply' line dropped");
  assert.strictEqual(N("SHOW_021_CAMC_D_11560  #vfx  #screenfixwide  #fillsky", "SHOW_021_CAMC_D_11560 #vfx #screenf…"), "#vfx #screenfixwide #fillsky");
  // another tool's data block is never touched
  const sw = '— Tracker data (do not edit below) —\n{"v":2,"shot_id":"SHOW_021_CAMA_20140","description":"dead pixel"}';
  assert.strictEqual(N("SHOW_021_CAMA_20140  dead pixel on screen", "SHOW_021_CAMA_20140  dead pixel on screen\n" + sw), "dead pixel on screen\n" + sw);
  // a longer comment that contains the name text wins, no repeat
  assert.strictEqual(N("SHOW_021_B6_14960  chinese taipei flag", "SHOW_021_B6_14960  chinese taipei flag\nPAINT sleeve"), "chinese taipei flag\nPAINT sleeve");
}

// tsv
const tsv = C.overlaysToTSV([{ code: "A", tcIn: "1", tcOut: "2", frames: 3, source: "s\tx", text: "t", origin: "o" }]);
assert.strictEqual(tsv.split("\n")[1], "A\t1\t2\t3\ts x\tt\to");

// ---- slot-in numbering (user rule 11/11): new shots go between their neighbours in cut order
{
  const tl = [], used = new Set();
  const put = (code, start) => { tl.push({ code, start }); used.add(code); };
  // main run 02201060 … 02201100 every 10 s, plus an out-of-order block and a locator repeating a code
  put("SHOW_022_Z58_02201060", 10); put("SHOW_022_V49_02201070", 20); put("SHOW_022_DA_02201080", 30);
  put("SHOW_022_CAMG_R_02208001", 34); put("SHOW_022_F5_02201090", 40); put("SHOW_022_F5_02201100", 50);
  tl.push({ code: "SHOW_022_Z58_02201060", start: 11 });
  const run = C.mainRun(tl, "022");
  assert.deepStrictEqual(run.map((r) => r.num), [2201060, 2201070, 2201080, 2201090, 2201100], "main run leaves the 8001 block out");
  const o = () => ({ used, ep: "022", step: 10, start: 10, pad: 4, timeline: tl });
  // one shot in a gap gets the 5
  let it = C.allocateSlots([{ tag: "Z58", start: 15 }], o());
  assert.strictEqual(it[0].finalCode, "SHOW_022_Z58_02201065");
  // two in one gap split it: 3 and 7
  it = C.allocateSlots([{ tag: "F5", start: 42 }, { tag: "F5", start: 46 }], o());
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_022_F5_02201093", "SHOW_022_F5_02201097"]);
  // the out-of-order block is not a neighbour: a shot right after it still lands between 1080 and 1090
  it = C.allocateSlots([{ tag: "HE", start: 36 }], o());
  assert.strictEqual(it[0].finalCode, "SHOW_022_HE_02201085");
  // after the last shot the run continues by the step; before the first it counts back
  it = C.allocateSlots([{ tag: "TA", start: 60 }, { tag: "BA", start: 70 }, { tag: "X", start: 2 }], o());
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_022_TA_02201110", "SHOW_022_BA_02201120", "SHOW_022_X_02201050"]);
  // a number already used elsewhere in the episode is stepped around
  const used2 = new Set(used); used2.add("SHOW_022_ZZ_02201065");
  it = C.allocateSlots([{ tag: "Z58", start: 15 }], Object.assign(o(), { used: used2 }));
  assert.ok(["SHOW_022_Z58_02201066", "SHOW_022_Z58_02201064"].includes(it[0].finalCode), it[0].finalCode);
  // a full gap is reported, never forced
  const tight = [{ code: "SHOW_022_A_02201060", start: 10 }, { code: "SHOW_022_A_02201061", start: 20 }];
  it = C.allocateSlots([{ tag: "A", start: 15 }], { used: new Set(tight.map((t) => t.code)), ep: "022", step: 10, timeline: tight });
  assert.strictEqual(it[0].state, "no-room");
  // no camera tag: flagged, number still reserved for the next one
  it = C.allocateSlots([{ tag: "", start: 15 }, { tag: "S1", start: 16 }], o());
  assert.strictEqual(it[0].state, "needs-tag");
  assert.strictEqual(it[1].finalCode, "SHOW_022_S1_02201067");
  // handed-in codes are only checked
  it = C.allocateSlots([{ code: "SHOW_022_Z58_02201060", start: 15 }, { code: "SHOW_022_NEW_02201065", start: 15 }, { tag: "Q", start: 16 }], o());
  assert.deepStrictEqual(it.map((x) => x.state), ["dup", "ok", "ok"]);
  assert.ok(it[2].finalCode !== "SHOW_022_Q_02201065", "generated code avoids the handed-in number");
  // an empty sequence starts at `start`
  it = C.allocateSlots([{ tag: "B7", start: 1 }, { tag: "B7", start: 2 }], { used: new Set(), ep: "029", step: 10, start: 10, pad: 4, timeline: [] });
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_029_B7_0010", "SHOW_029_B7_0020"]);
}
// ---- PNG overlay helpers
{
  assert.strictEqual(C.overlayFolder("/Volumes/vfx/shot_ids/", "022", "00_SHOW_022 LC2: VFX", new Date(2026, 10, 12, 3, 7)),
    "/Volumes/vfx/shot_ids/022/Shot ID Images/00_SHOW_022 LC2_ VFX 2026-11-12 03.07");
  assert.strictEqual(C.overlayCode("SHOW_022_BA_02201827.png"), "SHOW_022_BA_02201827");
  assert.strictEqual(C.overlayCode("show_021_ta_90647.PNG"), "SHOW_021_TA_90647");
  assert.strictEqual(C.overlayCode("A001C003_240131.mxf"), "");
  const shots = [{ code: "SHOW_022_A_10", start: 0, end: 2 }, { code: "SHOW_022_B_20", start: 2, end: 4 }, { code: "SHOW_022_C_30", start: 4, end: 6 }, { code: "SHOW_022_D_40", start: 8, end: 8 }];
  const on = [{ name: "SHOW_022_A_10.png", start: 0, end: 2 }, { name: "something.mov", start: 4.5, end: 5 }];
  const pl = C.planOverlays(shots, on);
  assert.deepStrictEqual(pl.map((p) => p.state), ["exists", "new", "blocked"], "zero-length shot dropped, states right");
  const two = C.planOverlays([{ code: "SHOW_022_A_10", start: 10, end: 12 }, { code: "SHOW_022_B_20", start: 10, end: 12 }, { code: "SHOW_022_C_30", start: 12, end: 13 }], []);
  assert.deepStrictEqual(two.map((p) => p.state), ["new", "blocked", "new"], "two codes on one span: only the first gets the PNG");
}

// ---- a locator inside its own spanner is the same shot (listed, captioned and overlaid once)
{
  const clips = [{ index: 0, name: "a.mov", source: "a.mov", start: 0, end: 4 }, { index: 1, name: "b.mov", source: "b.mov", start: 4, end: 8 }, { index: 2, name: "c.mov", source: "c.mov", start: 8, end: 12 }];
  const markers = [
    { name: "SHOW_022_A_10", comments: "", start: 0, duration: 4 },                 // spanner
    { name: "SHOW_022_A_10  paint", comments: "paint", start: 1.5, duration: 0 },   // its locator
    { name: "SHOW_022_B_20  roto", comments: "roto", start: 5, duration: 0 },       // locator only (older cuts)
    { name: "SHOW_022_A_10  again", comments: "", start: 9, duration: 0 },          // same code on another shot: a real duplicate
  ];
  const p = C.planJobs({ clips, markers, overlays: [], source: "markers" });
  assert.deepStrictEqual(p.jobs.map((j) => [j.code, j.start, j.end, j.origin]), [["SHOW_022_A_10", 0, 4, "marker (range)"], ["SHOW_022_B_20", 4, 8, "marker"], ["SHOW_022_A_10", 8, 12, "marker"]]);
  assert.strictEqual(p.locators, 1, "one locator folded into its spanner");
  assert.ok(p.jobs[0].flags.some((f) => /used 2x/.test(f)) && p.jobs[2].flags.some((f) => /used 2x/.test(f)), "the real duplicate is still flagged");
  assert.ok(!p.jobs[1].flags.some((f) => /used/.test(f)));
  assert.strictEqual(C.toSRT(p.jobs, 24).count, 3, "one caption per shot");
}


// ---- the default form: PROJECT_SCENE_NUMBER, each scene counting on its own
{
  C.setFormat({ prefix: "show", ep: false, tag: true });
  assert.deepStrictEqual(C.getFormat(), { prefix: "SHOW", ep: false, tag: true });
  assert.strictEqual(C.findShotCode("note about SHOW_023_0010 here"), "SHOW_023_0010");
  assert.strictEqual(C.findShotCode("show_23a_0020_20240131.mov"), "SHOW_23A_0020", "a delivery date is not part of the code");
  assert.strictEqual(C.findShotCode("SHOW_0010"), null, "the scene is required in this form");
  assert.strictEqual(C.findShotCode("OTHER_023_0010"), null, "another project's code is not ours");
  assert.deepStrictEqual(C.parseCode("SHOW_023_0010"), { ep: "", tag: "023", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("", "23a", 15, 4), "SHOW_23A_0015");
  assert.strictEqual(C.overlayCode("SHOW_023_0010.png"), "SHOW_023_0010");
  assert.strictEqual(C.overlayCode("show_023_0010 2.png"), "SHOW_023_0010");
  assert.strictEqual(C.overlayFolder("/Volumes/vfx/shot_ids/", "", "Reel 1: VFX", new Date(2026, 0, 2, 3, 4)), "/Volumes/vfx/shot_ids/Shot ID Images/Reel 1_ VFX 2026-01-02 03.04");
  assert.strictEqual(C.markerNotes("SHOW_023_0010  Paint out boom  #vfx", "SHOW_023_0010  Paint out boom  #vfx"), "Paint out boom #vfx");
  const tl = [{ code: "SHOW_023_0010", start: 10 }, { code: "SHOW_023_0020", start: 20 }, { code: "SHOW_024_0010", start: 30 }, { code: "SHOW_024_0020", start: 40 }];
  const used = new Set(tl.map((t) => t.code));
  const opts = { used, step: 10, start: 10, pad: 4, scope: "camera", timeline: tl };
  // between two shots of scene 23, after the last shot of scene 24, a first shot for scene 25, and one with no scene
  const it = C.allocateSlots([{ tag: "023", start: 15 }, { tag: "024", start: 45 }, { tag: "025", start: 50 }, { tag: "", start: 55 }], opts);
  assert.deepStrictEqual(it.map((x) => x.finalCode + ":" + x.state), ["SHOW_023_0015:ok", "SHOW_024_0030:ok", "SHOW_025_0010:ok", ":needs-tag"]);
  assert.strictEqual(it.info.key, "023"); assert.strictEqual(it.info.run, 2);
  // two new shots in one gap split it; a taken number is stepped around
  const two = C.allocateSlots([{ tag: "023", start: 12 }, { tag: "023", start: 16 }], opts);
  assert.deepStrictEqual(two.map((x) => x.finalCode), ["SHOW_023_0013", "SHOW_023_0017"]);
  const around = C.allocateSlots([{ tag: "023", start: 15 }], Object.assign({}, opts, { used: new Set([...used, "SHOW_023_0015"]) }));
  assert.ok(["SHOW_023_0014", "SHOW_023_0016"].includes(around[0].finalCode), "steps around 0015: " + around[0].finalCode);
  // the same number may live in two scenes; inside one scene it may not
  const preset = C.allocateSlots([{ code: "SHOW_025_0010", start: 60 }, { code: "SHOW_024_0010", start: 61 }, { code: "nonsense", start: 62 }], opts);
  assert.deepStrictEqual(preset.map((x) => x.state), ["ok", "dup", "bad-code"]);
  // next-after-the-highest, per scene
  const app = C.allocate([{ tag: "023" }, { tag: "030" }, { tag: "" }], { used, step: 10, start: 10, pad: 4, scope: "camera" });
  assert.deepStrictEqual(app.map((x) => x.finalCode + ":" + x.state), ["SHOW_023_0030:ok", "SHOW_030_0010:ok", ":needs-tag"]);
  // one count for every shot, whatever the scene
  const all = C.allocate([{ tag: "030" }], { used, step: 10, start: 10, pad: 4, scope: "episode" });
  assert.strictEqual(all[0].finalCode, "SHOW_030_0030");
  // a breakdown file may call the column Scene
  const bd = C.parseBreakdown("TC In,TC Out,Scene,Shot Code,Notes\n01:00:10:00,01:00:12:00,23A,,Paint out boom\n01:00:20:00,01:00:22:00,,SHOW_024_0050,Given", 24, 3600);
  assert.deepStrictEqual(bd.rows.map((r) => [r.tag, r.code, r.note]), [["23A", "", "Paint out boom"], ["", "SHOW_024_0050", "Given"]]);
}

// ---- other forms: a project code with an underscore, no middle part, an episode and no middle part
{
  C.setFormat({ prefix: "abc_s01", ep: false, tag: true });
  assert.strictEqual(C.findShotCode("ABC_S01_012_0040_20240131"), "ABC_S01_012_0040");
  assert.deepStrictEqual(C.parseCode("ABC_S01_012_0040"), { ep: "", tag: "012", num: 40, width: 4 });
  C.setFormat({ prefix: "ABC", ep: false, tag: false });
  assert.strictEqual(C.findShotCode("see ABC_0010 and ABC_0020"), "ABC_0010");
  assert.deepStrictEqual(C.parseCode("ABC_0010"), { ep: "", tag: "", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("", "", 20, 3), "ABC_020");
  const none = C.allocateSlots([{ start: 15 }, { start: 30 }], { used: new Set(["ABC_0010", "ABC_0020"]), step: 10, start: 10, pad: 4, timeline: [{ code: "ABC_0010", start: 10 }, { code: "ABC_0020", start: 20 }] });
  assert.deepStrictEqual(none.map((x) => x.finalCode), ["ABC_0015", "ABC_0030"]);
  C.setFormat({ prefix: "ABC", ep: true, tag: false });
  assert.deepStrictEqual(C.parseCode("ABC_102_0010"), { ep: "102", tag: "", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("102", "", 10, 4), "ABC_102_0010");
  assert.strictEqual(C.overlayFolder("/x", "102", "Seq", new Date(2026, 0, 2, 3, 4)), "/x/102/Shot ID Images/Seq 2026-01-02 03.04");
  const epOnly = C.allocate([{}, {}], { used: new Set(["ABC_102_0010"]), ep: "102", step: 10, start: 10, pad: 4 });
  assert.deepStrictEqual(epOnly.map((x) => x.finalCode), ["ABC_102_0020", "ABC_102_0030"]);
  assert.strictEqual(C.allocate([{}], { used: new Set(), ep: "", step: 10, start: 10, pad: 4 })[0].state, "needs-tag", "the episode is required in this form");
  C.setFormat({ prefix: "SHOW", ep: false, tag: true });
}

// ---- a breakdown file with text in the code column that is not one of this project's codes
{
  const bd = C.parseBreakdown("TC In,TC Out,Scene,Shot Code\n01:00:10:00,01:00:12:00,021,OTHER_021_0010\n01:00:13:00,01:00:14:00,021,TBD\n01:00:15:00,01:00:16:00,021,SHOW_021_0050\nx,y,,", 24, 3600);
  assert.deepStrictEqual(bd.rows.map((r) => r.code), ["", "", "SHOW_021_0050"]);
  assert.strictEqual(bd.warnings.length, 2);
  assert.ok(/OTHER_021_0010/.test(bd.warnings[0]) && /line 2/.test(bd.warnings[0]));
  assert.strictEqual(bd.errors.length, 1);
  assert.deepStrictEqual(C.parseBreakdown("", 24, 0).warnings, []);
}

console.log("core tests passed");
