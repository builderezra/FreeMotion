# Make a move speed up, slow down or bounce

You'll be able to change how a move feels, from steady to eased or bouncy.

1. First make a move with two keyframes (see the lesson **Make a photo or title move across the screen**). Keep the clip selected with the **Position / Scale** card open.
2. Slide the timeline so the middle line sits between the two diamonds. The curve you edit belongs to the stretch the playhead is in.
3. Tap the button with a curve on it, next to the big diamond. A graph opens.
4. A new move is **Linear**: the same speed all the way. Under the graph are two rows. The top row is the kind of curve (**Bezier**, **Bounce**, **Steps**). The row below it has six small curve pictures. From the left they are Linear, Ease In, Ease Out, Ease In-Out, Overshoot and Anticipate. Tap one. <!-- look instead: 4. A new move is **Linear**: the same speed all the way. Above the graph are the three kinds of curve: **Bezier**, **Bounce** and **Steps**. By the graph are six curves, each with its name: Linear, Ease In, Ease Out, Ease In-Out, Overshoot and Anticipate. Tap one. -->
5. Drag either round handle on the graph to draw your own curve. For a move that runs past its end and comes back, tap **Overshoot** and drag the right handle above the top line.
6. For bouncy motion, tap **Bounce**. Its curves are Bounce, Elastic, Cyclic and Random.
7. Slide the timeline back before the move and quick-tap the time counter to watch it.
8. To close the graph, tap **‹ Position / Scale** at the top of the panel. (Not the app's own back arrow: on a phone that deselects the clip, and on a computer it goes Home.)

On a computer: the same. Drag the time ruler to put the playhead between the two diamonds. The graph opens in the panel on the left, and you drag its handles with the mouse. <!-- not walked -->

Tip: The loop button beside the graph repeats the move. Tap it again to run it forwards and then backwards, and once more to turn it off. The two small buttons next to it copy a graph and paste it onto another property. <!-- look instead: Tip: The loop button at the top right of the panel repeats the move. Tap it again to run it forwards and then backwards, and once more to turn it off. The two buttons next to it copy a graph and paste it onto another property. -->

If it doesn't work: If the panel says "Needs two keyframes" or "Needs a second keyframe", there is no move to shape. Go back, tap the big diamond at two different times, then open the graph again.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 Position / Scale card | js/inspector.js:4843 | read 23 Dec |
| 2 the curve belongs to the stretch the playhead is in | js/graph-editor.js:174, :664-670 | yes |
| 3 the curve button next to the big diamond: under it with the look off, beside it with the look on, so no edge is named (#1386 (2)) | js/inspector.js:7686-7689; tools/look/layout/inspector.css:596-606, :663-677 | read 23 Dec, not walked |
| 3 it opens the curve inside the panel | js/inspector.js:10336-10343 | yes |
| 4 a new keyframe starts Linear | js/scene.js:632, :765 | yes |
| 4 the three kinds, and the six curves in this order | js/eases.js:185-196 | yes |
| 4 look off: the two rows under the graph, the kinds and then the curves | js/graph-editor.js:646-649 | yes |
| 4 under the look: the kinds over the graph, and the curves with their names at its right on a phone and under it on a computer | tools/look/layout/inspector.css:384, :398, :408-410, :429, :437-439 | seen in pictures at 390 and 1280, not walked |
| 5 drag a handle; Overshoot opens the room past the two lines | js/graph-editor.js take, moveTo, setOver | yes |
| 6 Bounce's four | js/eases.js:194 | yes |
| 8 the panel's own back button | js/inspector.js:10338-10339 | yes |
| 8 the phone back arrow deselects the clip; the computer one goes Home | js/mobile.js:863-872; js/app.js:8635-8639 | yes |
| PC: a drag on the time ruler moves the playhead | js/timeline.js:5855-5859 | yes |
| Tip: loop: repeat, there and back, off | js/graph-editor.js:580-591; js/scene.js:105, :118 | yes |
| Tip: copy and paste a graph | js/graph-editor.js:608-636 | yes |
| Tip: under the look the three stand at the right of the panel's title row | tools/look/layout/inspector.css:386-393, :424-426 | read 23 Dec, not walked |
| If: the words with none or one keyframe | js/graph-editor.js:434-437, :445 | yes |
