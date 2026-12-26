# Draw your own shape with Custom shape

You'll be able to place points to make a filled shape, then smooth or bend it.

1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the row that says "Tap to add a layer" (in an empty project, "Tap here to start creating"). <!-- look instead: 1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the **+** row at the top of the timeline. -->
2. Tap the **Elements** tab, then **Custom shape** (a line joining small squares). If you can't see it, swipe the tiles.
3. A bar appears. Tap the picture where you want the first corner. Tap again for each next corner.
4. To nudge a point before placing it, swipe on the pad, then tap **+ Add point**.
5. Once you have three or more points, tap **Done**, or tap your first point again to close the shape.
6. Your shape is now a layer, already selected. Open **Customise Points**.
7. Tap a point to select it. Your points start sharp, so there are no handles yet.
8. The three buttons under the diamond change the point you tapped. The first makes it smooth (a curve), the second makes it sharp (a corner), and the third deletes it (a circle with a line across it). Once a point is smooth, drag its handles to bend the line. Tap a hollow ring to add a point; double-tap a point to delete it.

On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. Click to place points. <!-- not walked: the walk was the 380 px phone layout only -->

Tip: **Cancel** on the bar throws away the points you placed, because nothing is a layer until you tap **Done**.

If it doesn't work: The bar only finishes a shape with at least three points.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 add row says Tap to add a layer | js/timeline.js:3075-3077 | yes |
| 1 a selected clip stands alone on a phone and hides the add row | js/timeline.js:4261 | yes |
| 2 Custom shape starts vector mode | js/addmenu.js:226 | yes |
| 2 with the look off the tiles are paged sideways; under it, on a phone, the groups stand one under another: swipe the tiles is true of both | js/addmenu.js:595-600 | yes |
| 3 the bar, in both looks: only Sketching has the look's panel | js/draw-tool.js:779-799, :865-868 | yes |
| 3 a tap places a corner | js/draw-tool.js:247-258 | yes |
| 4 pad and + Add point | js/draw-tool.js:783-784, :819-838 | yes |
| 5 Done, or a tap on the first point, finishes | js/draw-tool.js:247-252, :675-690 | yes |
| 6 the new layer is the selected one | js/app.js:4340-4341 | yes |
| 6 the card is Customise Points | js/inspector.js:4896 | yes |
| 7 a tapped point shows handles only when it is smooth | js/point-edit.js:198-199, 286-290 | read 23 Dec, not walked |
| 8 the first button, Curve | js/inspector.js:7494 (its drawing), :7540, :7543 | read 23 Dec |
| 8 the second button, Corner | js/inspector.js:7495, :7541, :7544 | read 23 Dec |
| 8 the third button, Delete: a circle with a line across it, not a bin (#1386 (2)) | js/inspector.js:7496, :7542, :7545 | read 23 Dec |
| 8 the three stand under the diamond in every layout: this page keeps its own column (no edge named, #1386 (2)) | js/inspector.js:7525-7547; tools/look/layout/inspector.css:590-677 lays out only a page with the four modes | read 23 Dec |
| 8 a tap on a ring adds a point, a double-tap deletes one | js/point-edit.js:305-316, :322-330 | read 23 Dec |
| Tip: Cancel throws the points away: they are no layer until Done | js/draw-tool.js:747-760, :818 | yes |
| If: three points needed | js/draw-tool.js:675, :691-693 | yes |
