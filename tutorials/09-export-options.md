# Export your video: MP4, GIF, a still, or just the sound

You'll be able to pick what to make, see how big the file will be, and save the result.

1. Tap the up-arrow button at the top right. The Export card opens on what you'll get: a picture of your video, its length, and about how big the file will be. <!-- look instead: 1. Tap the up-arrow button at the top right. The Export card opens under your video. The line at its top says how long the video is and about how big the file will be. -->
2. Pick what to make: **Video** (an MP4), **GIF**, **Picture** (the frame under the playhead), **Sound** (the soundtrack alone) or **Frames** (every frame as a PNG, in a ZIP).
3. **Size** starts on your project's own size, marked **Recommended**. Tap it to see every smaller size, or **Exact size…** to type a width and height. For a video, each one says how big its file will be.
4. **Smoothness** is the frame rate. It starts on your project's own. Tap it for 15 to 120 fps, or **Exact fps…** for any rate from 1 to 120.
5. For a video only, **Quality** is **Best**, **Balanced** or **Smallest**, each with its file size.
6. **Part** is the **Whole video**, **Between your marks** or the **Selected clip**. A choice that is not set yet is greyed, and the card says why. For **Selected clip**, select the clip before you open the card.
7. For a GIF or Frames, **See-through background** leaves the background clear wherever nothing is drawn.
8. Tap **More options** to export **Only one layer**, to set an exact size or frame rate, or to read the technical details. It says "1 on" when something in it is set. <!-- look instead: 8. Tap **More options** to export **Only one layer**, or to set an exact size or frame rate. It says "1 on" when something in it is set. -->
9. For Sound, **Sound file** is **WAV** (always works) or **M4A** (about ten times smaller).
10. The big button says what you'll get: **Export video**, **Export GIF**, **Save picture**, **Export sound** or **Export frames**. Tap it.
11. When it is done, a card says **Export ready**. Tap **Save** and your phone's share sheet opens so you can pick where it goes (if it can't open, the file goes to Downloads). **Save picture** has no card: the picture goes straight to your Downloads. <!-- not walked: MP4 export freezes the tab in this container (no H.264 encoder) -->

On a computer: Export is the up-arrow third from the right end of the row with the time counter (on a narrow window, in a strip under it). The picture and the summary sit on the left of the card, the choices on the right. To set the marks for **Part**, press **[** at the start and **]** at the end. **Save** downloads the file. <!-- not walked --> <!-- look instead: On a computer: Export is the orange-red up-arrow, third from the right in the row with the time counter, or in the strip under it. Export opens on a screen of its own, your video at the left and every choice at the right. How big the file will be is at the bottom, beside the button, and changes as you pick. **Back**, or Esc, takes you to the editor again. A star marks the recommended choice in a row. For a video, rest the mouse on a size, a frame rate or a quality to see how big its file would be. To set the marks for **Part**, press **[** at the start and **]** at the end. **Save** downloads the file. -->

Tip: To export only a part, set the marks first. Slide to where it should start, tap the button with two sliders at the left end of the row with the time counter, and tap **[** in what opens. Slide to where it should end and tap **]**. The cross beside them clears both.

Tip: **Picture** saves the frame at the playhead, so slide to the frame you want first.

If it doesn't work: If the up-arrow is missing, several clips are selected: tap the back arrow at the top left once. If **Sound** is greyed, there is nothing to hear: tap it and the card says why. A GIF is capped at 640 pixels on its longest side (a tall phone video comes out 360 × 640), 50 frames per second and 256 colours.

### Verification (read against the code at 6090ba646, on the way to the release after v18.90: the card's moves of #1074, #1088 and #1380, the look's own card, #1255 MXD2, and what it says of itself since #1387 (6) and #1388 (17), (18), (20). NOT WALKED: no browser was run while it was written)

| Step | File:line | Confirmed |
|---|---|---|
| 1 Export stays with a clip selected | styles.css:4647-4649 (#1074); index.html:2324 #m-export; js/mobile.js:885-886 | code only |
| 1 the card opens on the summary | js/export-card.js:441-459 summary(), :600 drawThumb() | code only |
| 1 under the look: one line, no picture, under the video | js/export-card.js:774-806 resultLine(); tools/look/layout/export.css:43 | code only |
| 2 the five kinds | index.html:2843-2848; js/export-card.js:29-34 | code only |
| 3 Size list, Recommended, Exact size… | js/export-card.js:314-332 sizeItems(); a Picture has no Exact size… (:327) | code only |
| 4 Smoothness list, Exact fps… | index.html:2949-2969; js/export-card.js:334-350 fpsItems(); 50 at most for a GIF (:347) | code only |
| 5 Quality only for a video | js/export-card.js:38-44 ROWS, :351-361 qualityItems() | code only |
| 6 Part, a choice greyed until it is set, and why | js/export-card.js:370-383 partItems(), :59 the words for the marks, :825-835 the look keeps them, :973-978 under the row on a computer; index.html:2987-2990 | code only |
| 7 See-through background, a row of its own | index.html:2886; js/export-card.js:38-44, :513-515 (#1380 (4)) | code only |
| 8 More options and "1 on" | index.html:2899-2913; js/export-card.js:503-535 more(); no Technical details under the look: tools/look/layout/export.css:104 | code only |
| 9 Sound file WAV / M4A | js/export-card.js:362-369 soundItems() | code only |
| 10 button text per kind | js/export-card.js:551-565 goLabel() | code only |
| 11 Export ready card | js/app.js:7906-8022 showExportReady(), :7660 and :7705 every kind but the picture (#1088) | code only |
| 11 a picture downloads at once | js/app.js:7673-7682, :5415-5421 | code only |
| 11 the share sheet on a phone, a download on a computer | js/exporter.js:66-79 deliver() (#1081) | code only |
| Computer: the row and the strip | js/app.js:9535 | code only |
| Computer under the look: a screen of its own (#1348), every choice laid out, the size beside the button | js/export-card.js:913-1010; tools/look/layout/export.css | code only |
| Computer under the look: a star on each row's recommended choice, and how big a video's file would be when the mouse rests on a size, a rate or a quality | js/export-card.js:968-972 dress() (#1388 (17)) | code only |
| Computer and Tip: the marks | js/app.js:11417-11418 the keys, :8776-8780; index.html:2457-2461 and :2473 the buttons | code only |
| Tip: Picture uses the playhead | js/app.js:5231 snapshotPNG | code only |
| If: no up-arrow | styles.css:4668-4670 body.sel-mode; js/mobile.js:867 | code only |
| If: Sound greyed in a project with nothing to hear, and a tap on it says why | js/export-card.js:184-192 silence(), :285-291 pickKind(), :454-457 (#1388 (18)) | code only |
| If: GIF caps | js/exporter.js:2635 (640), js/export-card.js:102 (50 fps), and tech(), the card's Technical details | code only |
