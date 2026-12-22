# #1348 PX1: on a computer, Export opens its own screen

Planned 22 Dec 2026 by the logging chat. **Nothing in the app was edited.** The boards are drawn and listed below. Their
renders are added at the end once the browser is free.

Status: **recommended, built switched ON** (his 21 Oct rule: "im pretty fine with ur choices then correcting later if i
think its bad"). He has not picked between PX1 and PX2 (Q30). Export is not something he sees at every launch, so it does
not wait for his pick. When it is live, tell him in plain words that he can say PX2.

## His words (verbatim, 11 Dec 2026, about 14:44 and 14:45)

> Also, the export menu, how it pops up on PC, I don't really like as well, because it kind of feels busy how it pops up but doesn't like cover everything else. I feel like it should just like open up a new menu that's separate, so it's not heaps of stuff on screen where it's like just the export menu on screen, because you can't even touch any of the other stuff anyway, so what's the point in having it all on screen?

> this is all about pc ver btw

1. [ ] On a computer, Export no longer pops up beside the editor with everything else still on screen.
2. [ ] It opens as its own separate screen, with only the export on screen.
3. [ ] Computer only ("this is all about pc ver"): the phone keeps MXD2's sheet as it is.

## Scope

- **Computer widths (701 px and up), the Full editor, under the new look:** the surfaces export-card.js marks
  `data-n-full` (`FM._fullLook()`).
- **Unchanged:**
  - the phone, where MXD2's sheet rises in the timeline's place;
  - the look off (today's dialog);
  - Simple's one-tap Export, which shares the progress and the finished card. Keep its surfaces unmarked, so gatewhy
    should read 0.
- **Simple's export on a computer (#1348 item 4, SEXr) is part 2.** It comes after land/sexr has landed, in a Simple
  window (lock run), and copies part 1's screen. It is not in this lane.
- **The interface only, as export-card.js already is.** Nothing reads or writes the exporter, the encoder, the frames or
  the sound. The card stays a view over the same controls (#exp-format, #exp-res, #exp-fps, #exp-quality, #exp-range,
  #exp-transparent, the layer picker), and runExport reads exactly what it reads today.

## Boards

They are in `~/fm-1255/polish/canvas/project/menus2/` (keepfresh mirrors the logger's copy there). Each is 1440x900 with a
34 px caption strip on top that is **not** part of the app.
- `PX1-dark-desk.dc.html`, `PX1-light-desk.dc.html`: the settings state. Hover is shown on Back.
- `PX1-run-dark-desk.dc.html`: while it exports. Hover is shown on Cancel.
- `PX2-dark-desk.dc.html`: one centred column. It is not the recommended pick, but its arrangement is used below 960 px
  (see Sizes).

## The screen

Export **replaces the whole editor**: nothing of the editor shows behind or around it.
- The editor underneath is inert and not hit-testable.
- It stays laid out as it is ("the layout holds"), so Back finds it exactly as it was.

**Header**, 64 px tall, the chrome colour, a 1 px border under it. From the left:
- **Back**: a chevron (22 px, stroke 1.9) and the word Back, 600 15 px. The button is 44 px tall, padding 0 14 0 8, radius
  10. Hover is the row hover colour over 140 ms. aria-label "Back to the editor".
- a 1 x 22 px divider;
- **Export**, 600 18 px;
- the project's name, 400 14 px in the third text colour, set as textContent.

**Body**, two columns.
- **Left: the video, big.** It is the stage colour, and its content is centred both ways.
  - The frame comes first. 20 px under it is one row: a round Play button (44 px, the second surface colour, a 1 px border)
    and the result line, 14 px tabular, with its first fact bold. The result line is the facts of what will be made, the
    same facts as MXD2's result line today without the size: "**0:19** · 1080 × 1350 · 30 fps" for a video, a GIF's real size
    and rate, "**1080 × 1350** · PNG · at 0:04" for a picture, and so on. It follows the choices: 720p reads "720 × 900".
  - **Frame size:** the largest box with the project's aspect ratio inside (left column width − 96) x (body height − 152).
    That leaves 44 px above and below the frame and its row, and 48 px at each side. On the board this is 520 x 650 in a
    920 x 802 column.
  - **Play** plays the project in the frame; the icon turns to Pause; Space does the same when focus is not in a box.
    **Recommended build:** the live stage re-fits into the frame's box, using the same ride MXD2 already uses when the panel
    docks (the stage's size committed, pan and zoom kept, one transform). Play is then the editor's own playback.
    **Fallback:** if the live stage cannot sit there cleanly, show the copied frame MXP2 already makes and leave Play out. The
    row is then the result line alone. Never a Play button that does nothing.
- **Right: the settings, 520 px wide**, the first surface colour, the strong border on its left.
  - MXD2's computer card as it is: the kinds, Size, Smoothness, Quality, Part, More options, every choice inline. The
    padding is 22 32 0.
  - The settings scroll inside the column when the window is short.
  - **Footer, pinned to the bottom of the column**: a 1 px border on top, padding 16 32 22. "About **24 MB**" sits on the
    left, 14 px. On the right is the Export button, 244 px wide, keeping today's words for each kind.
  - **Not drawn on this screen**, to avoid two copies: the dock's close x (Back replaces it), and MXD2's own result line at the
    top of the card (`.xa-ttl` and `.xa-res`). Its facts are split: what will be made goes under the frame, the size goes in
    the footer.

## States

1. **Settings** (it opens here). Back or Esc returns to the editor exactly as it was:
   - the same selected layer;
   - the same timeline scroll and zoom;
   - the same playhead. If Play ran here, playback stops and the playhead goes back to where it was when Export opened.

   Focus goes back to the button that opened Export.
2. **Exporting** (PX1-run). Nothing pops over anything.
   - **Left:** the frame becomes today's copied frame ("your frame", nothing rendered while the file is made). A veil lies
     over the part not yet made (the stage colour at 38 %). The fill rises from the bottom to the percent: the accent at 30 %,
     with a 2 px accent line on top.
   - **Under the frame**, in the result row's place, 520 px wide or the column's width if narrower:
     - the percent, 56 px in the display font, its % at 30 px in the second text colour;
     - one 6 px bar;
     - under the bar, **today's lines, kept**: #1293's counts (Frame N of M on the left, 0:09 of 0:19 on the right), the
       exporter's stage words, and any #1294 notes, each broken after its colon as today. **Not** the board's "About 0:12
       left": no new estimate is added.
   - **Right:** the settings rest at opacity .42 and are inert. Today runExport hides #export-dialog before the progress
     shows, so on a computer under the look the column must stay on screen through the export, inert. How is the builder's
     choice, but it stays the interface only.
   - **Footer:** the size stays. Cancel (244 x 50, the strong border) takes the Export button's place. Esc presses Cancel, as
     today.
   - **Back** is dimmed and aria-disabled.
   - **Cancel, or a failed export, comes back to Settings**, not to the editor: the choices are as they were, and a failure
     shows today's words. Today both paths land in the editor, because the dialog was already closed. On this screen,
     Cancel stops the export, not the screen; Back then returns to the editor.
   - **The frame does not jump between states.** If the notes need more room than the margin, the frame scales down in one
     move and never overlaps or clips.
3. **Ready** (the board's note: "the finished card takes the percent's place").
   - **Left:** under the frame, in the progress block's place: "Export ready", the file's name, and its meta line with the
     tick (#xr-name, #xr-meta as today).
   - **No poster:** the frame above already shows the picture, so #xr-poster is not drawn here (no duplicate).
   - **Footer:** Save takes the Export and Cancel place (244 px, the accent), with Discard just left of it, and the estimate
     goes.
   - **The buttons keep today's rules** (app.js ~7909): a dismissed share sheet keeps the card with Save live again, and a
     real hand-over or Discard ends it.
   - When it ends, the screen closes and the editor is back exactly as it was. That is today's path: the ready card closes
     to the editor.

**Moving in and out:** the screen fades in over 200 ms while the picture rides from its box in the editor to the frame's
box (240 ms, cubic-bezier(.22, .8, .3, 1), the dock's own clock). Back plays the same move in reverse. When less motion is
asked for, it all happens at once.

## Sizes

Every width from 701 px up takes the Studio layout, and that includes a phone held sideways (844x390). So the screen must
work there too.

| window | layout |
|---|---|
| 1100 px wide and up | the two columns above, the right one 520 px |
| under 1100 px wide, landscape (width ≥ height) | the two columns, the right one at today's dock width `--xd-w` = min(460px, 46vw) |
| 701 to 959 px wide, portrait (height > width, a tablet held upright) | PX2's arrangement, described below |

**PX2's arrangement:**
- one column, at most 560 px wide, centred;
- on top, the frame small with its facts beside it: the length bold, then size · rate, then Play;
- the settings under it;
- the footer pinned.

The states are the same, with the progress and ready lines under the small frame.

**Short windows:**
- The settings scroll and the frame shrinks by the rule.
- When the body is under 500 px tall, the 44 px margins drop to 16.
- At 844x390 and 701x600 nothing is clipped: the footer and Back are on screen and the frame is at least 120 px tall.

## Tests

Run at 1280x800, 1440x900 and 1920x1080 (all three are the Studio layout), in Dark and Light, with a mutation each.
1. **Covers everything.** When Export opens, elementFromPoint at the four corners (2 px in) and the centre lands inside the
   export screen. At the centre of each editor region (the stage, the transport, the timeline, the Add card, the top bar) it
   never lands in that region.
2. **Back and Esc.** Each returns to the editor with the same selected layer, timeline scrollLeft and zoom, and playhead
   time. After Play has run on the export screen, the playhead is back where it was. Focus is on the opener.
3. **Geometry.**
   - The header is 64 px.
   - The right column is 520 px, flush right, and full body height.
   - The footer is at the column's bottom (1 px), and the Export button is 244 px.
   - The frame keeps the project's aspect ratio (1 px) and is centred in the left column (2 px).
   - The result row sits 20 px under the frame, and 44 px or more is left above and below the block.
   - The same at 1100 (left 580).
   - At 1000x800 the right column is 460.
   - At 800x1000 there is one column of 560 px or less, centred.
   - At 844x390 there are two columns, the right one min(460, 46vw).
   - At 844x390 and 701x600 the footer and Back are inside the window, the settings scroll, and the frame is at least 120
     px tall.
4. **The result line follows the choices.** 720p gives "720 × 900"; a GIF gives its real size and rate; a picture gives its
   size, PNG and the time.
5. **No copies.** On this screen `.xa-res`, `.xa-ttl` and the close x are not rendered, and #xr-poster is not rendered in
   Ready.
6. **A full export runs from this screen.**
   - The progress shows inside the left column.
   - The settings column is at opacity .42 and inert, and Back is aria-disabled.
   - Esc presses Cancel. The #1293 counts read as they do today.
   - The frame's rect is the same before and during the export (1 px).
   - Ready shows the name and meta under the frame, with Save and Discard in the footer.
   - A dismissed share sheet keeps Save live, and Discard returns to the editor exactly as it was.
   - Cancel mid-export brings Settings back with every choice unchanged. Back then returns to the editor exactly as it
     was.
7. **Unchanged.**
   - At 390x844 and 440x956 the MXD2 sheet and its rows match main's rects (1 px).
   - With the look off on a computer, today's dialog matches main.
   - Simple's one-tap Export is unchanged.
8. **Play.** Play plays in the frame and the icon turns to Pause. Under the fallback build there is no Play button at all.

## Landing

This is a #1255 UI lane, so it lands only with `~/fm-builder/design-check/px1.ok` naming its head. The logger checks the
lane's pictures against the PX1 boards and this plan's words. Where this plan and the board differ, the plan wins, because
it says why:
- the lines under the bar;
- Save and Discard in the footer;
- the result line;
- the narrow widths.

**The pictures to send:**
- 1280x800, 1440x900 and 1920x1080, Dark and Light, each in Settings (with hover on Back), Exporting (about 46 %, hover on
  Cancel) and Ready;
- 1000x800 and 800x1000, Dark;
- 844x390 (a phone held sideways) and 701x600, Dark;
- 390x844 and 440x956, Dark: the sheet unchanged;
- a look-off control at 1280x800.

When it is live, tell him in plain words: Export on a computer is now its own screen, and he can ask for PX2 (one centred
column) instead.
