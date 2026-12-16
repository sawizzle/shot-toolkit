# The walkthrough video, beat by beat: what is said (`say`, written the way it should be spoken), the caption on
# screen (`cap`, a short line of eight words or fewer, not the narration) and what the stage does before the frame
# is taken (`js`, run inside demo/index.html with the helpers on window.T). A beat with `pic` is also saved, without
# its caption, as docs/media/<pic>.png for the README. `tail` is how long the beat holds after the voice ends
# (seconds; build.py has the default).
import json

ICON = "../icons/face-512.png"

# the face, the name and the maker: the head of the title card and of the end card
BADGE = ('<div class="badge"><img src="' + ICON + '" alt="" style="width:160px;height:160px;border-radius:50%">'
         '<div><h1 style="margin:0">Shot Toolkit</h1>'
         '<div style="font-size:40px;color:#B9A7CB;margin-top:8px">by Purple Daddy</div></div></div>')


def step(chip, title, bullets):
    return "T.step(%s, %s, %s);" % (json.dumps(chip), json.dumps(title), json.dumps(bullets))


def card(html):
    return "T.card(%s);" % json.dumps(html)


DEFAULTS = ("W().ShotCodePanel.takeSettings({ fmtPrefix: 'SHOW', fmtEp: false, fmtTag: true, fmtTagLabel: 'scene', numScope: 'camera', tagNeighbour: true });"
            "await W().ShotCodePanel.refreshSeq(); await wait(300);")

BEATS = [
    # ---------------------------------------------------------------- what it is
    dict(say="This is Shot Toolkit, by Purple Daddy. A panel for Premiere Pro that does the V F X editor's paperwork. It names every V F X shot in your cut, numbers it, marks it, and burns the shot I D into the picture. One click per shot.",
         cap="Every VFX shot: named, numbered, marked, burned in.",
         js=card(BADGE + """<p style="font-size:60px;color:#F4ECF8;font-weight:700;margin:56px 0 14px 0">One click per shot.</p>
<p style="margin:0 0 30px 0">Shot codes, markers and burned-in shot IDs for Premiere Pro.</p>
<div class="k">FOR PREMIERE PRO 25.6 AND NEWER</div>""")),
    dict(say="In the cut, a shot becomes three things. A spanner marker over the whole shot, named with the shot code. A locator marker on one frame, carrying your notes. And an overlay that puts the code and the source file name on screen, so every export and every review link shows exactly which shot is which.",
         cap="One shot: a spanner, a locator, an overlay.",
         js=card("""<div class="k">ONE SHOT, THREE THINGS</div><h2>Marked, noted, burned in</h2>
<div class="row"><div class="box"><div class="t">SPANNER MARKER</div><div class="v">SHOW_021_0015</div><div class="d">over the whole shot, colour-coded: vendor or in-house</div></div>
<div class="box"><div class="t">LOCATOR MARKER</div><div class="v">code + notes</div><div class="d">on the frame you parked on, with what needs doing</div></div>
<div class="box"><div class="t">PNG OVERLAY</div><div class="v">on the picture</div><div class="d">shot code and source file name, on its own video track</div></div></div>""")),

    # ---------------------------------------------------------------- add a shot
    dict(say="Here is the panel, docked next to a reel that already has fourteen V F X shots. It always works on the sequence you have open. Purple bars are the spanners, the diamonds are locators, and the overlays live on their own track, video three.",
         cap="It works on the sequence you have open.",
         js=card("") + DEFAULTS + step("THE PANEL", "It works on your open sequence", ["Spanners and locators in the marker lane", "Shot ID overlays on their own video track", "The monitor shows the burned-in code"]) +
            "await T.park(1, 30); T.top(); T.spot('tl');"),
    dict(say="A new shot comes in. Park the playhead on it, and press Clip at playhead.",
         cap="Park on the shot. Press Clip at playhead.",
         js=step("STEP 1", "Pick the shot", ["Park the playhead on the shot", "Press <code>Clip at playhead</code>"]) + "await T.park(3, 12); T.top(); T.hl('#btnFromHere');"),
    dict(say="It is queued with the code it will get. The scene comes from the shots around it, and the number lands between its neighbours: ten and twenty, so this one is fifteen. Nothing else is renumbered, and a code is never used twice.",
         cap="0010 and 0020 make room for 0015.",
         js="await T.click('#btnFromHere', 900); " + step("STEP 1", "Numbered between its neighbours", ["Scene from the shots around it", "<code>…0010</code> and <code>…0020</code> make room for <code>…0015</code>", "A code is never reused"]) + "T.ring('#prop', 6);"),
    dict(say="Type what needs doing, with hashtags. Add hashtag in house, and the spanner switches to your in house colour, so the timeline shows at a glance who is doing what.",
         cap="#inhouse switches the marker colour.",
         pic="queue",
         js="const n = T.el('#prop .notein'); n.value = 'Paint out the light stand  #vfx #cleanup #inhouse'; n.dispatchEvent(new Event('change')); await wait(300); " +
            step("STEP 1", "Add your notes", ["Notes and hashtags travel with the shot", "<code>#inhouse</code> switches the marker colour"]) + "T.ring('#prop', 6);"),
    dict(say="Step two. Tick what to make: the spanner, the locator, the overlay. Pick your colours and the overlay track once. The panel remembers them.",
         cap="Tick what to make. The panel remembers.",
         js=step("STEP 2", "Choose what to make", ["Spanner, locator, PNG overlay", "Your colours, your overlay track"]) + "T.ring2('#mkSpan', '#pngTrackA', 10);"),
    dict(say="Press Add shots. One click, and the shot is in: the marker over it, the locator with your notes, and the shot I D burned into the picture. Edit, Undo in Premiere takes it back step by step, and the Undo this link in the panel takes back the lot.",
         cap="Press Add shots. The shot is in.",
         pic="hero",
         js="T.hl(''); await T.click('#btnCreate', 1800); " + step("DONE", "One click per shot", ["Spanner, locator and overlay, to the frame", "Nothing else on the overlay track is overwritten", "Undo in Premiere, or <code>Undo this</code> in the panel"]) + "D().getElementById('body').scrollTop = 99999; T.ring('#results', 9);"),

    # ---------------------------------------------------------------- batches
    dict(say="Got a whole pass of new shots? Select the clips and press Selected clips to queue them together. Two new shots between twenty and thirty become twenty three and twenty seven.",
         cap="Two new shots: 0023 and 0027.",
         pic="batch",
         js="D().getElementById('results').classList.add('hidden'); W().__state.selection = [12, 13]; await T.park(12, 8); await T.click('#btnFromSel', 900); T.top(); " +
            step("BATCHES", "Queue as many as you like", ["Selected clips, In to Out, or a CSV breakdown", "The gap is shared out evenly"]) + "T.ring('#prop', 6);"),
    dict(say="Or start from markers. If someone has already marked up the cut without codes, press Markers with no code. The panel names those markers in place, and keeps their notes.",
         cap="Markers with no code, named in place.",
         js="await T.click('#btnCreate', 1800); D().getElementById('results').classList.add('hidden'); W().__state.selection = []; await T.park(7, 10); await T.click('#btnFromMarkers', 900); T.top(); " +
            step("BATCHES", "Markers with no code", ["Marked-up spans become shots", "Their notes are kept"]) + "T.ring('#prop', 6);"),

    # ---------------------------------------------------------------- overlays
    # The track, the corner and the distance are baked into overlays as they are made: they do not move the ones
    # already in the cut (the "Nudge existing overlays" rows do that). So this beat leaves the corner where it is,
    # and the monitor and the panel agree.
    dict(say="The Overlays page decides where the shot I D sits on new overlays. Which track, which corner, and how far in, with a live preview. Make overlays fills in every shot that has none. Overlays already in the cut can be nudged on screen, moved to another track, or moved in time.",
         cap="Pick the track, the corner, the distance.",
         pic="overlays",
         js="await T.click('#btnCreate', 1800); await T.go('overlays'); " +
            step("OVERLAYS", "Where the shot ID sits", ["Track, corner and distance for new overlays, with a preview", "<code>Make overlays</code> fills in every shot that has none", "Nudge the ones already in"]) + "T.ring2('#pg-overlays .frow', '#pngPrevInfo', 8);"),

    # ---------------------------------------------------------------- lists and tools
    dict(say="Scan reads the whole sequence and flags what needs a look, like a code used twice. And Captions exports the codes as an S R T caption file, for a burn-in you can restyle in Premiere.",
         cap="Scan checks every shot in the sequence.",
         pic="shot-list",
         js="await T.go('shots'); await T.click('#btnScan', 1000); T.top(); " +
            step("SCAN", "Every shot, checked", ["Scan the sequence in a second", "Export the codes as captions (.srt)"]) + "T.ring('#plan', 6);"),
    dict(say="The Batch pages work across the whole cut. Paste a list of codes from production, and Match a list tags and recolours exactly those shots. You can also add text, change letter case, find and replace, clean names, or build plate names for a turnover. Every page lists the changes first, with a tick box on each.",
         cap="Paste a list. Change exactly those shots.",
         pic="marker-tools",
         js="await T.go('matchlist'); T.fill('.f-list', 'SHOW_021_0015\\nSHOW_022_0023\\nSHOW_022_0027\\nSHOW_023_0035'); T.fill('.f-addTag', '#turnover'); T.fill('.f-setColor', '7'); await wait(400); " +
            step("BATCH", "Change markers in bulk", ["Tag and colour a pasted list of shots", "Find and replace, capitals, clean names, plate names", "The changes listed first, undo after"]) + "T.ring2('#pg-matchlist .tlabel', '.f-list', 8);"),

    # ---------------------------------------------------------------- make it yours
    dict(say="And it fits your show, not the other way round. Set your project code. Add an episode. Call the middle part a scene, a sequence, or a reel. Choose how the numbers step. New codes follow the set up, and codes already in the cut stay as they are. Then press Save settings, and hand the file to the whole team.",
         cap="Your naming, your numbering.",
         pic="settings",
         js="await T.go('shotid'); T.fill('#fmtPrefix', 'ATLAS'); await wait(700); T.fill('#fmtEp', true); await wait(700); T.fill('#fmtTagLabel', 'sequence'); await wait(900); T.top(); " +
            step("SETUP", "Your naming, your numbering", ["Project code, episode, scene / sequence / reel", "New codes only: codes in the cut stay as they are", "<code>Save settings…</code> makes a file to share"]) + "T.ring2('#idSample', '#rowNeighbour', 8);"),
    # the end card: held four seconds after the voice, and the last frame of the GIF
    dict(say="Features, episodic, commercials, anything cut in Premiere that needs its shots tracked. Try it in your browser, with nothing to install. Shot Toolkit, by Purple Daddy. One click per shot.",
         cap="One click per shot.",
         tail=4.0,
         js=DEFAULTS + "T.hl('');" + card(BADGE + """<p style="margin:56px 0 8px 0">Try it in your browser. No install.</p>
<div class="menu">sawizzle.github.io/shot-toolkit/demo</div>
<p style="margin:26px 0 0 0">Download: github.com/sawizzle/shot-toolkit</p>""")),
]
