<p align="center"><a href="https://sawizzle.github.io/shot-toolkit/demo/"><img src="icons/face-512.png" width="96" alt="Purple Daddy"></a></p>

<h1 align="center">Shot Toolkit</h1>

<p align="center">by Purple Daddy</p>

<p align="center"><b>One click per shot.</b><br>
Shot codes, markers and burned-in shot IDs for Premiere Pro.</p>

<p align="center"><sub>Mac · Premiere Pro 25.6+ · Free and open source (MIT)</sub></p>

<p align="center">
  <a href="https://sawizzle.github.io/shot-toolkit/demo/"><b>Try it in your browser, no install</b></a> ·
  <a href="../../releases/latest"><b>Download the installer</b></a> ·
  <a href="docs/media/walkthrough.mp4"><b>Watch the 3-minute walkthrough</b></a>
</p>

<p align="center">
  <a href="https://sawizzle.github.io/shot-toolkit/demo/"><img src="docs/media/walkthrough.gif" alt="Shot Toolkit walkthrough. Click to open the live demo." width="880"></a>
</p>

---

## What it does

Tracking VFX shots inside an edit is paperwork: think up a code, check nobody has used it, make a marker,
type the notes, make a burn-in, line it up over the shot, do it again four hundred times, and then do it all over
when the cut changes. Shot Toolkit is a panel that sits in Premiere Pro and does that paperwork for you.

Every VFX shot in your cut gets named, numbered, marked and burned in. Park on a shot and press one button. The shot
gets:

| | |
|---|---|
| **A shot code** | Built the way your show builds them, for example `SHOW_021_0015`. New numbers slot **between their neighbours in cut order**, so a shot added between `…0010` and `…0020` becomes `…0015` and nothing else is renumbered. A code is never used twice. |
| **A spanner marker** | Over the whole shot. Name = the shot code, Comments = your notes and hashtags. Colour-coded: one colour for vendor shots, another the moment the notes say `#inhouse`. |
| **A locator marker** | On the frame you parked on, with the code and what needs doing. |
| **A shot ID overlay** | A transparent PNG with the shot code and the source file name, placed on its own video track, cut to the shot to the frame. Every export, every review link and every turnover shows which shot is which. |

<p align="center"><img src="docs/media/hero.png" alt="A shot added in one click: spanner, locator and burned-in shot ID" width="880"></p>

## What you get

- **One click per shot.** Code, markers and burn-in together, instead of four separate chores.
- **Numbers that survive a recut.** New shots take in-between numbers. Shot codes that are already out with vendors
  never change.
- **No duplicate codes.** The panel reads the sequence before every write, and can also keep a list of the codes
  already in your tracking database so nothing is reused.
- **Nothing is overwritten.** If something already sits on the overlay track over a shot, that shot is skipped and
  listed. Every action is a normal Edit › Undo in Premiere, and the panel has its own undo link as well.
- **You see a change before it happens.** Every bulk edit lists each marker it would change, one row each, with a
  tick box to leave a marker out.
- **It fits your show.** Project code, optional episode, scene / sequence / reel, padding, steps, colours,
  overlay position: all settings, saved to a file you can hand to the whole team.
- **The timeline becomes the tracker.** Colours show who is doing what at a glance, and the Batch tab can tag,
  recolour and rename hundreds of shots at once.

## Where it helps

Features, episodic, commercials, music videos, documentaries: anything cut in Premiere Pro where shots need a name
that sticks.

- **VFX editorial**: shot IDs, turnovers and pulls, vendor versus in-house, review burn-ins.
- **Assistant editors**: one consistent naming convention across every reel, episode and editor.
- **Beyond VFX**: the same codes, markers and burn-ins work for anything you track on a timeline, such as stock
  footage and archive to license, graphics and titles to build, ADR lines, pickups to shoot, QC fixes.

---

## The panel

Four tabs, each with its own row of pages:

| Tab | Pages |
|---|---|
| **Add** | **New shots** (code, markers and overlay in one go) · **Overlays** (where they land, make, move) |
| **Shots** | **Scan** (every shot in the sequence, checked) · **Captions** (the codes as an `.srt` file) |
| **Batch** | **Colours** · **Clean names** · **Edit text** · **Match a list** · **Plate names** |
| **Setup** | **Shot codes** · **Scene rules** (named after your middle part) · **Log** · **About** (text size, style) |

The bottom bar shows what the panel just did. The sequence it works on is named at the top of every page. If you
switch timelines, the panel notices, says so and refreshes instead of writing to the wrong one.

### Two looks

The panel ships in the **Daddy** style: a purple chrome frame, filigree corners, jewelled dividers and the Purple
Daddy crest across the top. If you would rather have it flat, **Setup › About** switches to **Plain**, and the panel
remembers your choice. Both looks have the same pages and buttons, and the version number sits on the same page.

## Walkthroughs

### 1. Add a shot

1. On **Add › New shots**, park the playhead on the shot and press **Clip at playhead**.
2. The shot is queued with the code it will get. The scene comes from the shots around it and the number from its
   neighbours. Type your notes and hashtags in the row.
3. Tick what to make (spanner, locator, PNG overlay), pick your colours once, and press **Add shots**.

A clip that already carries a shot code is queued unticked and tagged, so a second code is never added by accident.

<p align="center"><img src="docs/media/queue.png" alt="A queued shot with its code, scene and notes" width="880"></p>

### 2. Add a whole pass at once

Select clips on the timeline, mark an In and Out, or import a CSV / TSV breakdown, and queue them together. The panel
works at any frame rate and shows drop-frame timecode on a drop-frame sequence. Timecodes in a breakdown file are read
at the sequence's frame rate; write drop-frame timecode with a semicolon (`01:00:10;00`). A row with a timecode that
cannot be read, or that falls before the start of the sequence, is reported by line number instead of being guessed
at. New shots share the gap between their neighbours evenly: two shots between `…0020` and `…0030` become `…0023`
and `…0027`.

Already marked up the cut with plain markers? **Markers with no code** turns each spanning marker into a shot, names
it in place and keeps its notes.

<p align="center"><img src="docs/media/batch.png" alt="Two selected clips queued with in-between numbers" width="880"></p>

### 3. Put the shot ID where you want it

The **Overlays** page (Add tab) sets the video track, the corner and how far in the text sits, with a live preview.
**Check** lists every shot that has no overlay yet and **Make overlays** fills them in. On a sequence that is not
1920×1080 (UHD, 4K, vertical, square) the picture is drawn to the frame's shape and scaled to fill it. Overlays that
are already in the cut can be moved on screen, to another track, or in time: all of them, the selected ones, or only
those between In and Out.

<p align="center"><img src="docs/media/overlays.png" alt="The Overlays page with the position preview" width="880"></p>

### 4. See every shot, and export the codes

**Scan** (Shots tab) reads the whole sequence and flags what needs a look, such as a code used on two shots.
**Captions** writes the codes as an `.srt` caption file: a lighter burn-in that you can restyle in Premiere. A file
that is already there is never replaced: the new one is numbered.

<p align="center"><img src="docs/media/shot-list.png" alt="The Scan page after a scan" width="880"></p>

### 5. Change markers in bulk

The **Batch** tab works on every shot marker in the sequence, or only those of one colour or between In and Out.
Each page shows a **Changes** list first: one row per marker, old → new, with a tick box. Untick what you want to
leave alone, press the button, and one **Undo** link puts everything back.

- **Match a list**: paste shot codes from production and tag or recolour exactly those shots. It names the codes it
  could not find and the lines that hold no code.
- **Edit text**: four modes in one page. *Find and replace*, *Add to start or end*, *Capitals*, and *Overwrite* (which
  can build text from `{code}`, `{notes}`, `{comments}`, `{name}` and `{colour}`).
- **Colours**, **Clean names** (Name = code only, notes into Comments) and **Plate names** (a plate ending for a
  turnover).

<p align="center"><img src="docs/media/marker-tools.png" alt="Match a list tagging a pasted list of shots, with the list of changes" width="880"></p>

### 6. Make it yours

On **Setup › Shot codes** you set how a code is built, and see an example update as you type:

- the **project code** that starts every shot code,
- an optional **episode**,
- an optional **middle part**, called whatever your show calls it: scene, sequence, reel, camera,
- how numbers step, how they are padded, and whether each scene counts on its own.

The middle part can be typed per shot, taken from the shot before, or read from the clip name with the rules you
write on **Setup › Scene rules** (the page takes the name of your middle part, so it reads **Reel rules** if you call
it a reel). A tracking-database export can be loaded as **Codes already used**: the panel keeps it, so those codes stay
free after a restart. **Save settings…** writes the whole set-up to a file; **Load settings…** on another machine
gives a colleague the same naming, numbering, colours and overlay position.

<p align="center"><img src="docs/media/settings.png" alt="The shot code settings with a custom naming convention" width="880"></p>

---

## Install

Requires **Premiere Pro 25.6 or newer** on a Mac.

**The installer.** Download `ShotToolkit_<version>.ccx` from the [latest release](../../releases/latest) and
double-click it. Creative Cloud Desktop installs it; restart Premiere if it was open. If an older build of this panel
is installed, remove it first: Shot Toolkit installs as a new plugin and does not replace it.

**Or through UXP Developer Tools** (free, in the Creative Cloud Desktop app list):

1. Download this repository (Code › Download ZIP) and unzip it.
2. Open Premiere Pro, then UXP Developer Tools. If it asks, turn on Developer Mode under Premiere Pro › Settings ›
   Plugins and restart Premiere.
3. **Add Plugin**, choose `manifest.json` in the unzipped folder, then **Load**.

Open the panel from **Window › UXP Plugins › Shot Toolkit** and dock it wherever you like. **Setup › About** has four
text sizes and two styles: **Daddy** (the ornate one) and **Plain**.

## First run

1. Open the **Setup** tab, then **Shot codes**, and type your project code. Add an episode or rename the middle part
   if your show needs it.
2. Open **Add**, then **Overlays**, and under **Folders** choose the folder the shot ID pictures should be saved in.
   They are written to `<folder>/Shot ID Images/<sequence> <date>/<CODE>.png` and imported from there.
3. Go to **Add › New shots**, park on a shot, and press **Clip at playhead**.

The panel works on the active sequence, named at the top. Click another timeline and press ↻ to switch.

## Try it without Premiere

**[Open the live demo](https://sawizzle.github.io/shot-toolkit/demo/)**. It is the real panel running in your browser
on a simulated timeline, with nothing to install. Click a clip in the timeline, press **Clip at playhead**, then press
**Add shots**, and watch the markers and the burn-in appear.

## For developers

| Path | What |
|---|---|
| `manifest.json`, `index.html`, `main.js` | The panel: layout, Premiere calls, UI. |
| `core.js` | Shot codes, numbering, captions, overlay planning. Pure logic, unit-tested. |
| `actions.js` | The bulk marker tools and their undo matching. Pure logic, unit-tested. |
| `png.js`, `font_russo.js` | A PNG renderer and encoder in plain JavaScript with baked glyphs. See `tools/README_png.md`. |
| `test/` | Unit tests: `zsh test/run.sh` (Node if present, else macOS's built-in `jsc`). |
| `demo/` | A stand-in for Premiere's API (`fake_premiere.js`), the demo page, and the script that builds the walkthrough video and the pictures on this page (`demo/walkthrough/`). |
| `docs/Sample_breakdown.csv` | A sample breakdown for the CSV import. |

To run the demo from a copy of this repository:

```sh
python3 demo/build.py
python3 -m http.server 8765
open http://127.0.0.1:8765/demo/
```

The overlay text is drawn with glyphs baked from **Russo One** by Jovanny Lemonad, used under the SIL Open Font
License 1.1 (`licenses/OFL-RussoOne.txt`).

## License

[MIT](LICENSE) for the panel's code. The baked Russo One glyphs stay under the SIL Open Font License, as above.

## Feedback

Something went wrong, or the panel should do something it does not? [Report a problem](../../issues/new/choose). The
form asks for the version number, which is on **Setup › About**.

---

<p align="center"><img src="icons/face-128.png" width="40" alt="Purple Daddy"><br>
Shot Toolkit by Purple Daddy. One click per shot.</p>

<p align="center"><sub>Shot Toolkit is an independent tool by Purple Daddy. Adobe and Premiere Pro are trademarks of Adobe Inc.; not affiliated with or endorsed by Adobe.</sub></p>
