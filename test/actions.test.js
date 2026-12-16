"use strict";
// Bulk marker actions (actions.js). Runs under Node or jsc (see test/run.sh).
const assert = require("assert");
const A = require("../actions.js");
// these tests use the four-part form SHOW_<episode>_<middle>_<number>
(typeof ShotCore !== "undefined" ? ShotCore : require("../core.js")).setFormat({ prefix: "SHOW", ep: true, tag: true });

const GUARDED = "SHOW_021_GP_14600  #vfx  #fillsky\n\n— Tracker data (do not edit below) —\n{\"shot_id\":\"SHOW_021_GP_14600\",\"v\":2}";
const M = () => ([
  { name: "SHOW_029_B7_10030", comments: "Screen dead pixels, fix wide  #vfx #screenfix", color: 0, start: 10, duration: 2 },
  { name: "SHOW_029_TA_10020  Sky fill upper area  #vfx #fillsky", comments: "SHOW_029_TA_10020  Sky fill upper area  #vfx #fillsky", color: 0, start: 5, duration: 1 },
  { name: "Reviewer Test", comments: "Fake note\nFrame.io Comment ID: TEST-0", color: 0, start: 7, duration: 0 },
  { name: "", comments: "", color: 0, start: 20, duration: 3 },
  { name: "SHOW_021_GP_14600", comments: GUARDED, color: 3, start: 30, duration: 2 },
  { name: "SHOW_029_B5_10330", comments: "", color: 1, start: 40, duration: 2 },
]);

// fields
let f = A.fields(M()[1]);
assert.strictEqual(f.shot, "SHOW_029_TA_10020", "shot from a long name");
assert.strictEqual(f.desc, "Sky fill upper area #vfx #fillsky", "desc = notes without the code");
f = A.fields(M()[4]);
assert.strictEqual(f.comment, "SHOW_021_GP_14600  #vfx  #fillsky", "comment stops at the guard line");
assert.strictEqual(f.color, "orange");

// select
assert.deepStrictEqual(A.select(M(), {}), [0, 1, 4, 5], "default = shot markers");
assert.deepStrictEqual(A.select(M(), { scope: "uncoded" }), [3], "uncoded = spanning, no code, not Frame.io");
assert.deepStrictEqual(A.select(M(), { color: 1 }), [5], "colour filter");
assert.deepStrictEqual(A.select(M(), { range: { in: 0, out: 12 } }), [0, 1], "In-Out filter");

// clean names
let r = A.plan(M(), { action: "cleannames" });
assert.deepStrictEqual(r.changes.map((c) => c.i), [1, 4], "tidy only touches markers not already tidy");
assert.strictEqual(r.changes[0].after.name, "SHOW_029_TA_10020");
assert.strictEqual(r.changes[0].after.comments, "Sky fill upper area #vfx #fillsky");
assert.ok(r.changes[1].after.comments.endsWith("{\"shot_id\":\"SHOW_021_GP_14600\",\"v\":2}"), "the other tool's data kept byte for byte");

// add prefix/suffix
r = A.plan(M(), { action: "add", field: "desc", prefix: "URGENT: ", suffix: "" });
assert.strictEqual(r.changes.length, 4);
assert.strictEqual(r.changes[0].after.comments, "URGENT: Screen dead pixels, fix wide  #vfx #screenfix");
assert.strictEqual(r.changes[1].after.name, "SHOW_029_TA_10020", "writing desc tidies a long name");
assert.ok(r.changes[2].after.comments.indexOf("do not edit below") > 0, "guard block survives a desc edit");
assert.strictEqual(r.sample.before, "Screen dead pixels, fix wide  #vfx #screenfix");
assert.strictEqual(r.sample.after, "URGENT: Screen dead pixels, fix wide  #vfx #screenfix");
r = A.plan(M(), { action: "add", field: "shot", suffix: "_bg01" });
assert.strictEqual(r.changes[0].after.name, "SHOW_029_B7_10030_bg01");
assert.strictEqual(r.changes[1].after.name, "SHOW_029_TA_10020_bg01  Sky fill upper area  #vfx #fillsky", "shot edit keeps the rest of the name");
assert.strictEqual(r.sample.after, "SHOW_029_B7_10030_bg01", "sample shows the suffix");
r = A.plan(M(), { action: "case", field: "shot", to: "lower", color: 1 });
assert.strictEqual(r.sample.after, "show_029_b5_10330", "sample shows the new case");
assert.deepStrictEqual(A.plan(M(), { action: "add", field: "desc" }).errors, ["Type text for the start or the end"]);

// case
r = A.plan(M(), { action: "case", field: "desc", to: "upper", color: 0 });
assert.strictEqual(r.changes[0].after.comments, "SCREEN DEAD PIXELS, FIX WIDE  #VFX #SCREENFIX");
assert.strictEqual(A.sentenceCase("  ds010 - REPLACE screens"), "  Ds010 - replace screens");

// replace with placeholders
r = A.plan(M(), { action: "replace", field: "desc", value: "{notes} (was {colour})", color: 1 });
assert.strictEqual(r.changes[0].after.comments, " (was red)", "placeholders filled from the marker");
r = A.plan(M(), { action: "replace", field: "desc", value: "old {code}", color: 1 });
assert.strictEqual(r.changes[0].after.comments, "old SHOW_029_B5_10330");

// find and replace (case-sensitive)
r = A.plan(M(), { action: "findreplace", field: "desc", find: "#vfx", to: "#VFX" });
assert.strictEqual(r.changes.length, 3, "only markers containing the text");
r = A.plan(M(), { action: "findreplace", field: "shot", find: "_029_", to: "_028_" });
assert.deepStrictEqual(r.changes.map((c) => c.after.name.split(" ")[0]), ["SHOW_028_B7_10030", "SHOW_028_TA_10020", "SHOW_028_B5_10330"]);

// plate names
r = A.plan(M(), { action: "platenames", suffix: "_BG01", setColor: 6 });
assert.strictEqual(r.changes[0].after.name, "SHOW_029_B7_10030_BG01");
assert.strictEqual(r.changes[0].after.comments, "", "notes removed");
assert.strictEqual(r.changes[0].after.color, 6);
assert.ok(r.changes[2].after.comments.startsWith("— Tracker data"), "guard kept even when notes go");
assert.strictEqual(r.sample.after, "SHOW_029_B7_10030_BG01 (blue)");
r = A.plan(M(), { action: "platenames", suffix: "_BG01", keepNotes: true });
assert.strictEqual(r.changes[1].after.comments, "Sky fill upper area #vfx #fillsky");

// match a list
r = A.plan(M(), { action: "matchlist", list: "SHOW_029_B5_10330\nshow_029_b7_10030 \nSHOW_029_ZZ_99990", setColor: 2 });
assert.deepStrictEqual(r.changes.map((c) => c.i), [0, 5]);
assert.deepStrictEqual(r.notFound, ["SHOW_029_ZZ_99990"]);
r = A.plan(M(), { action: "matchlist", list: "SHOW_029_B5_10330", addTag: "turnover" });
assert.strictEqual(r.changes[0].after.comments, "#turnover");
r = A.plan(M(), { action: "matchlist", list: "SHOW_029_B7_10030", addTag: "#screenfix" });
assert.strictEqual(r.changes.length, 0, "tag already there");

// invert = undo
r = A.plan(M(), { action: "cleannames" });
const inv = A.invert(r.changes);
assert.strictEqual(inv[0].after.name, M()[1].name);

// ---- marker kinds + colours
{
  const ms = [
    { name: "SHOW_022_Z58_02201065  paint out rig", comments: "paint out rig", color: 0, start: 10, duration: 0 },
    { name: "SHOW_022_Z58_02201065", comments: "paint out rig", color: 0, start: 9, duration: 3 },
    { name: "SHOW_022_V49_02201315", comments: "#vfx #inhouse cleanup", color: 2, start: 20, duration: 3 },
    { name: "SIGN REPLACEMENT", comments: "", color: 6, start: 30, duration: 3 },
    { name: "SHOW_022_DA_02201375", comments: "#inhouses not a tag", color: 2, start: 40, duration: 2 },
  ];
  assert.ok(A.isLocator(ms[0]) && !A.isLocator(ms[1]));
  assert.ok(A.isInHouse(ms[2]) && !A.isInHouse(ms[1]) && !A.isInHouse(ms[4]));
  let r = A.plan(ms, { action: "colours", locColor: "5", spanColor: "2", inhColor: "4" });
  assert.deepStrictEqual(r.changes.map((c) => [c.i, c.after.color]), [[0, 5], [1, 2], [2, 4]], "locator white, spanner purple, in-house yellow; FLAG left alone; already-right skipped");
  r = A.plan(ms, { action: "colours", locColor: "5", spanColor: "", inhColor: "" });
  assert.deepStrictEqual(r.changes.map((c) => c.i), [0], "a kind left on 'leave' is not touched");
  r = A.plan(ms, { action: "colours", locColor: "", spanColor: "", inhColor: "" });
  assert.ok(r.errors.length === 1);
  // tidy leaves a locator's "CODE  description" name alone
  r = A.plan(ms, { action: "cleannames" });
  assert.ok(!r.changes.some((c) => c.i === 0), "tidy skips locators");
  assert.strictEqual(A.locatorName("SHOW_022_X_10", "paint out rig\nsecond line"), "SHOW_022_X_10  paint out rig");
  assert.strictEqual(A.locatorName("SHOW_022_X_10", ""), "SHOW_022_X_10");
}

// ---- a text tool with no field chosen does nothing; a shot id or a name is never replaced with nothing
{
  const ms = [
    { name: "SHOW_021_A_0010", comments: "Paint out boom  #vfx", color: 2, start: 10, duration: 4 },
    { name: "SHOW_021_A_0010  Paint out boom #vfx", comments: "Paint out boom  #vfx", color: 5, start: 11, duration: 0 },
    { name: "SHOW_021_A_0020", comments: "", color: 2, start: 20, duration: 4 },
  ];
  for (const action of ["add", "case", "replace", "findreplace"]) {
    const r = A.plan(ms, { action, prefix: "X", to: "upper", value: "", find: "a" });
    assert.ok(r.errors.includes("Choose a field"), action + " with no field asks for one");
    assert.strictEqual(r.changes.length, 0);
  }
  assert.ok(A.plan(ms, { action: "replace", field: "shot", value: "" }).errors.includes("Type the new text"));
  assert.ok(A.plan(ms, { action: "replace", field: "name", value: "  " }).errors.includes("Type the new text"));
  assert.strictEqual(A.plan(ms, { action: "replace", field: "comment", value: "" }).errors.length, 0, "notes may be emptied");
  // match a list: a spanner and its locator are one shot, and the locator keeps its "CODE  notes" name
  const r = A.plan(ms, { action: "matchlist", list: "SHOW_021_A_0010\nSHOW_021_A_0020\nSHOW_021_A_0099", addTag: "turnover" });
  assert.deepStrictEqual(r.dupes, [], "spanner + locator is not a duplicate");
  assert.deepStrictEqual(r.notFound, ["SHOW_021_A_0099"]);
  const loc = r.changes.find((c) => c.before.color === 5);
  assert.strictEqual(loc.after.name, "SHOW_021_A_0010  Paint out boom #vfx #turnover", "locator name follows its notes");
  assert.strictEqual(r.changes.find((c) => c.before.color === 2 && c.before.start === undefined && c.before.name === "SHOW_021_A_0010").after.name, "SHOW_021_A_0010");
  const two = ms.concat([{ name: "SHOW_021_A_0020", comments: "again", color: 2, start: 30, duration: 2 }]);
  assert.deepStrictEqual(A.plan(two, { action: "matchlist", list: "SHOW_021_A_0020", addTag: "x" }).dupes, ["SHOW_021_A_0020"], "two spanners with one code is a duplicate");
}

// ---- a notes edit never takes the shot code off the marker (F199)
{
  const ms = [{ name: "VFX marker", comments: "SHOW_021_A_0010 fix the sky", color: 2, start: 10, duration: 4 }];
  for (const spec of [
    { action: "add", field: "desc", prefix: "URGENT: " },
    { action: "case", field: "desc", to: "upper" },
    { action: "replace", field: "desc", value: "{notes} again" },
    { action: "matchlist", list: "SHOW_021_A_0010", addTag: "turnover" },
  ]) {
    const r = A.plan(ms, spec);
    assert.strictEqual(r.changes.length, 1, spec.action + " changes the marker");
    assert.strictEqual(A.fields(r.changes[0].after).shot, "SHOW_021_A_0010", spec.action + " keeps the shot code on the marker");
  }
}
// ---- a review comment that only mentions a code is not a shot marker (F200)
{
  const ms = [
    { name: "Jane Reviewer", comments: "SHOW_021_A_0010 edge is soft here\nFrame.io Comment ID: abc-123", color: 0, start: 10, duration: 0 },
    { name: "SHOW_021_A_0010", comments: "", color: 2, start: 10, duration: 4 },
  ];
  assert.deepStrictEqual(A.select(ms, {}), [1], "only the real shot marker is selected");
  for (const spec of [{ action: "colours", locColor: 5, spanColor: "", inhColor: "" }, { action: "platenames", suffix: "_PL01" }, { action: "add", field: "desc", prefix: "X " }]) {
    const r = A.plan(ms, spec);
    assert.ok(r.changes.every((c) => c.i === 1), spec.action + " leaves the review comment alone");
  }
  assert.deepStrictEqual(A.plan(ms, { action: "matchlist", list: "SHOW_021_A_0010", addTag: "x" }).dupes, [], "the review comment is not a second marker for the shot");
}
// ---- notes that mention another shot's code keep that code (F201)
{
  const ms = [{ name: "SHOW_021_A_0010", comments: "match grade of SHOW_021_A_0020, wider  #vfx", color: 2, start: 10, duration: 4 }];
  assert.strictEqual(A.plan(ms, { action: "cleannames" }).changes.length, 0, "Clean names leaves a tidy marker alone");
  let r = A.plan(ms, { action: "matchlist", list: "SHOW_021_A_0010", addTag: "turnover" });
  assert.ok(/SHOW_021_A_0020/.test(r.changes[0].after.comments), "adding a tag keeps the other shot's code");
  r = A.plan(ms, { action: "add", field: "desc", prefix: "NB: " });
  assert.ok(/SHOW_021_A_0020/.test(r.changes[0].after.comments), "a prefix keeps the other shot's code");
  r = A.plan(ms, { action: "platenames", suffix: "_PL01", keepNotes: true });
  assert.ok(/SHOW_021_A_0020/.test(r.changes[0].after.comments), "plate names with keep the notes keeps the other shot's code");
}

// ---- Match a list names pasted lines that hold no shot code (F204)
{
  const ms = [{ name: "SHOW_021_A_0010", comments: "", color: 2, start: 10, duration: 4 }, { name: "SHOW_021_A_0020", comments: "", color: 2, start: 20, duration: 4 }];
  const r = A.plan(ms, { action: "matchlist", list: "SHOW_021_A_0010\nshot twenty\nSHOW_021_A_0020\n  \nTBD", setColor: 6 });
  assert.deepStrictEqual(r.ignored, ["shot twenty", "TBD"], "lines with no code are reported");
  assert.strictEqual(r.changes.length, 2);
  assert.deepStrictEqual(A.plan(ms, { action: "matchlist", list: "SHOW_021_A_0010\nSHOW_021_A_0020", setColor: 6 }).ignored, []);
}
// ---- Plate names with "keep the notes": a second run changes nothing (F159)
{
  const apply = (ms, r) => { const o = ms.map((m) => Object.assign({}, m)); for (const c of r.changes) { o[c.i].name = c.after.name; o[c.i].comments = c.after.comments; } return o; };
  const ms = [
    { name: "SHOW_021_A_0010", comments: "Beauty pass #vfx #inhouse", color: 2, start: 10, duration: 4 },
    { name: "SHOW_021_A_0010  Beauty pass #vfx #inhouse", comments: "Beauty pass #vfx #inhouse", color: 5, start: 10, duration: 0 },
  ];
  const spec = { action: "platenames", suffix: "_BG01", keepNotes: true };
  const r1 = A.plan(ms, spec);
  assert.strictEqual(r1.changes.length, 2, "first run changes both");
  assert.strictEqual(r1.changes[0].after.comments, "Beauty pass #vfx #inhouse", "first run keeps the notes");
  const once = apply(ms, r1);
  assert.strictEqual(A.plan(once, spec).changes.length, 0, "second run: nothing to change");
  const r3 = A.plan(once, { action: "platenames", suffix: "_FG02", keepNotes: true });
  assert.ok(r3.changes.every((c) => !/_BG01/.test(c.after.comments)), "another ending does not write the old one into the notes");
}

// ---- undo: every marker an action changed is found again, even when markers share name and comments
{
  const clone = (ms) => ms.map((m) => Object.assign({}, m));
  // what the panel does: plan, remember each change's start and kind, write, then undo by undoMatches
  const roundTrip = (ms, spec, label) => {
    const before = clone(ms), live = clone(ms);
    const r = A.plan(live, spec);
    assert.ok(r.changes.length > 0, label + ": something changes");
    const stored = r.changes.map((c) => Object.assign({}, c, { start: live[c.i].start, loc: A.isLocator(live[c.i]) }));
    for (const c of r.changes) { live[c.i].name = c.after.name; live[c.i].comments = c.after.comments; live[c.i].color = c.after.color; }
    const inv = A.undoMatches(live, stored);
    assert.strictEqual(inv.length, stored.length, label + ": every change finds its marker");
    assert.strictEqual(new Set(inv.map((c) => c.i)).size, inv.length, label + ": no marker used twice");
    for (const c of inv) { live[c.i].name = c.after.name; live[c.i].comments = c.after.comments; live[c.i].color = c.after.color; }
    assert.deepStrictEqual(live, before, label + ": markers are exactly as before");
  };
  // spanner + locator with identical text (a shot with no notes)
  const pair = () => [
    { name: "SHOW_021_A_0010", comments: "", color: 2, start: 10, duration: 4 },
    { name: "SHOW_021_A_0010", comments: "", color: 5, start: 10, duration: 0 },
    { name: "SHOW_021_A_0020", comments: "", color: 2, start: 20, duration: 4 },
    { name: "SHOW_021_A_0020", comments: "", color: 5, start: 20, duration: 0 },
  ];
  roundTrip(pair(), { action: "colours", locColor: 3, spanColor: 6, inhColor: "" }, "colours on identical pairs");
  roundTrip(pair(), { action: "colours", locColor: 3, spanColor: "", inhColor: "" }, "only locators change");
  roundTrip([
    { name: "SHOW_021_A_0010  Paint out boom", comments: "Paint out boom", color: 2, start: 10, duration: 4 },
    { name: "SHOW_021_A_0010  Paint out boom", comments: "Paint out boom", color: 5, start: 10, duration: 0 },
  ], { action: "platenames", suffix: "_PL01" }, "plate names: spanner and locator end up identical");
  // three spanners all becoming the same name
  roundTrip([
    { name: "SHOW_021_A_0010", comments: "", color: 2, start: 10, duration: 4 },
    { name: "SHOW_021_A_0020", comments: "", color: 2, start: 20, duration: 4 },
    { name: "SHOW_021_A_0030", comments: "", color: 2, start: 30, duration: 4 },
  ], { action: "replace", field: "name", value: "VFX" }, "set value: name");
  // a marker the action never touched, with the same text the others end up with, is left alone
  {
    const ms = [{ name: "VFX", comments: "", color: 0, start: 5, duration: 0 }, { name: "SHOW_021_A_0010", comments: "", color: 2, start: 10, duration: 4 }];
    const live = clone(ms), r = A.plan(live, { action: "replace", field: "name", value: "VFX" });
    const stored = r.changes.map((c) => Object.assign({}, c, { start: live[c.i].start, loc: A.isLocator(live[c.i]) }));
    for (const c of r.changes) live[c.i].name = c.after.name;
    const inv = A.undoMatches(live, stored);
    assert.deepStrictEqual(inv.map((c) => c.i), [1], "undo targets the marker that changed, not the one that already said VFX");
  }
  // a marker that is gone is skipped, the rest still match
  {
    const live = pair(), r = A.plan(live, { action: "colours", locColor: 3, spanColor: "", inhColor: "" });
    const stored = r.changes.map((c) => Object.assign({}, c, { start: live[c.i].start, loc: true }));
    for (const c of r.changes) live[c.i].color = c.after.color;
    live.splice(1, 1);
    assert.strictEqual(A.undoMatches(live, stored).length, 1, "one of two found");
  }
}

console.log("actions tests passed");
