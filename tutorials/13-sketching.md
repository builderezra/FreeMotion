# Draw on your video with Sketching

You'll be able to draw freehand strokes and rub them out.

1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the row that says "Tap to add a layer" (in an empty project, "Tap here to start creating"). <!-- look instead: 1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the **+** row at the top of the timeline. -->
2. Tap the **Elements** tab, then **Sketching** (the pencil). If you can't see it, swipe the tiles.
3. A small bar appears at the bottom of the screen (on a computer, under the picture). Press and drag on the picture to draw. Lift your finger and the stroke stays. <!-- look instead: 3. A panel called **Sketching** opens. Press and drag on the picture to draw. Lift your finger and the stroke stays. -->
4. Tap the colour swatch to pick a colour. Drag the width slider to make the brush thicker or thinner. <!-- look instead: 4. Under **Colour**, tap a colour, or the **+** for any other. Drag the **Width** ruler left for a thicker brush, or right for a thinner one. -->
5. Tap the eraser icon, then drag over the part of a stroke you want to remove. It rubs out only what your finger passes over: a swipe along a whole stroke removes all of it, and a swipe across a stroke cuts it in two. Tap the eraser again to go back to drawing. If you rub out too much, tap the undo arrow. <!-- look instead: 5. Tap **Erase**, then drag over the part of a stroke you want to remove. It rubs out only what your finger passes over: a swipe along a whole stroke removes all of it, and a swipe across a stroke cuts it in two. Tap **Brush** to go back to drawing. If you rub out too much, tap the undo arrow. -->
6. The two curved arrows are undo and redo for your strokes.
7. Tap **Done** when you finish. Everything you drew is one layer on the timeline.

On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. Drag with the mouse to draw. <!-- not walked --> <!-- look instead: On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. The **Sketching** panel opens as a card on the left, with **Close** and **Done** at its foot. Drag with the mouse to draw. -->

Tip: On a computer, the bar counts your strokes ("3 strokes"). On a small phone there isn't room, so the count is hidden. <!-- look instead: Tip: The count beside the name **Sketching**, such as "3 strokes", says how many you have drawn. -->

If it doesn't work: **Close** does not throw your drawing away. Your strokes are already on the canvas. To take one back, use the undo arrow.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 add row says Tap to add a layer | js/timeline.js:3075-3077 | yes |
| 1 a selected clip stands alone on a phone and hides the add row | js/timeline.js:4261 | yes |
| 2 Sketching starts freehand | js/addmenu.js:207 | yes |
| 2 with the look off the tiles are paged sideways; under it, on a phone, the groups stand one under another: swipe the tiles is true of both | js/addmenu.js:595-600 | yes |
| 3 press-drag draws a brush stroke | js/draw-tool.js:245, :266-269, :292 | yes |
| 3 the bar at the bottom on a phone, under the picture on a computer (look off) | styles.css:6570, :6583 | yes |
| 3 under the look a panel headed Sketching: in the timeline's place on a phone, a card on the left on a computer; the Simple editor keeps today's bar | js/draw-tool.js:841-854, :865-873; tools/look/layout/sketch-crop-mask.css:98-111, :114-152 | read 23 Dec, not walked |
| 4 colour swatch; under the look twelve colours after a + for any other (eight on a phone) | js/draw-tool.js:786; :904-905, :946-948 | yes |
| 4 brush width 1 to 40; under the look a ruler, and a drag to the left raises it | js/draw-tool.js:787; :898-900, :914-924 | yes |
| 5 the eraser is a switch; under the look Brush or Erase | js/draw-tool.js:811-816; :894-895, :907-912 | yes |
| 5 the eraser removes only what it passes over | js/draw-tool.js:617-659 | yes |
| 6 undo and redo | js/draw-tool.js:796-797, :809-810 | yes |
| 7 Done | js/draw-tool.js:666-673 | yes |
| 7 one layer a drawing | js/draw-tool.js:296-305 | yes |
| Tip: the stroke count, hidden under 420 px with the look off; beside the name under it | js/draw-tool.js:761-772, :970; styles.css:6638 | yes |
| If: Close keeps the strokes | js/draw-tool.js:747-760, :698-717 | yes |
