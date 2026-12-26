# Colour-grade everything with an Adjustment layer

You'll be able to change the look of your whole video with one layer.

1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the row that says "Tap to add a layer".
2. Tap the **Elements** tab, then **Adjustment**. If you can't see it, swipe the tiles.
3. The new layer arrives with **Brightness** and **Saturation** already on, so the picture looks brighter and richer at once.
4. Open its **Effects** card. Tap **Brightness** to open it. Drag its ruler left to raise it, or tap the number and type one. Do the same for **Saturation**.
5. Tap **+ Add Effect** to add more. The lesson **Add an effect or a filter, and adjust it** shows how.
6. To soften the whole look, open the **Mixing** card and lower **Opacity**.
7. To grade only part of the video, shorten the adjustment's bar on the timeline, like any clip (see the lesson **Cut a clip down to the best part**).
8. To remove it, select it and tap the bin in the top bar.

On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. Press Delete to remove the layer. <!-- not walked -->

Tip: Only layers **below** the adjustment are changed. A title above it stays untouched.

If it doesn't work: If your video doesn't change, the adjustment is below it. Delete it. Tap the small up-down switch in the row with the time counter until its knob sits at the top (that moves the add row to the top of the timeline), then add the adjustment again. Brightness and Saturation come back on by themselves, but you'll need to redo any changes you made.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 add row says Tap to add a layer | js/timeline.js:3075-3077 | yes |
| 1 a selected clip stands alone on a phone and hides the add row | js/timeline.js:4261 | yes |
| 2 Adjustment tile | js/addmenu.js:289-291 | yes |
| 2 with the look off the tiles are paged sideways; under it, on a phone, the groups stand one under another: swipe the tiles is true of both | js/addmenu.js:595-600 | yes |
| 3 arrives with Brightness and Saturation | js/app.js:4397 | yes |
| 3 labels Brightness / Saturation | js/compositor.js:91, :93 | yes |
| 4 an adjustment layer has the Effects card and the Mixing card | js/inspector.js:6198 | yes |
| 4 a tap on a row opens it | js/inspector.js:3355-3356 | yes |
| 4 the ruler goes up to the left | js/inspector.js:1863 | yes |
| 6 the Mixing card | js/inspector.js:4842 | yes |
| 6 its Opacity row | js/inspector.js:9086-9096 | yes |
| 7 an adjustment spans the project like a clip | js/app.js:4396 | yes |
| 8 the bin in the phone top bar | index.html:2336 | yes |
| Tip: it applies to everything below it | js/addmenu.js:290 | yes |
| If: a new layer lands where the add row is | js/app.js:3824-3831 | yes |
| If: the up-down switch says where the add row is, and a tap sends it to the end it is furthest from | index.html:2483; js/app.js:3731-3752, :3814-3815 | yes |
| PC: the Delete key | js/app.js:11500 | yes |
