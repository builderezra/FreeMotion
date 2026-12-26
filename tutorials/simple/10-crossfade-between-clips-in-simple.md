# Add a crossfade between two clips in Simple

You'll be able to blend one clip into the next, dip to black or white between them, change how long it lasts, and use the same one on every cut.

Before you start: a project in Simple with at least two clips next to each other (see the lessons **Switch to Simple and back** and **Make a first video**).

1. With nothing selected, find where two clips meet. On the join, in the clip row, there is a small square made of two slanted halves. It is on every join between two clips, and only there (not before the first clip, not across a gap). <!-- js/simple-timeline.js:721-772; styles.css:12937-12941 -->
2. Tap the square. The bottom row turns into **None**, **Crossfade**, **Dip to black** and **Dip to white**, with **None** lit. The clip after the join is selected. <!-- js/simple-timeline.js:756; js/simple-tools.js:1219-1231 transitionRow; under the look each kind wears a small moving picture --> <!-- look instead: 2. Tap the square. The bottom row turns into four small moving pictures: **None**, **Crossfade**, **Dip to black** and **Dip to white**, with **None** lit. The clip after the join is selected. -->
3. Tap **Crossfade**. It lights up, and **Length** 0.5 s appears after the four with a **−** and a **+**, then **On every cut**. Slide the row sideways if they are off the edge. <!-- js/simple-tools.js:1232-1237; js/spine-edit.js:3139 planTransition; 0.5 s js/spine.js:137-160 TR_DEFAULT -->
4. To see it, tap the previous or next button, either side of the counter, until the line is on the join. The picture is half one clip and half the other. Tap the counter to play through it. <!-- index.html:2484 #btn-tostart, :2498 #btn-toend; they stop at the selected clip's start, js/app.js:2107-2135; js/spine.js:185-202 transitionAt -->
5. Tap **+** twice. The length goes to 0.7 s: each tap is 0.1 s, from 0.1 s up to 3 s. <!-- js/simple-tools.js:1233-1235; js/spine.js:137-160 TR_MIN, TR_MAX -->
6. Tap **Dip to black**. Instead of blending, the first clip fades to black and the second comes up from black; the length stays 0.7 s. **Dip to white** does the same through white. <!-- js/spine-edit.js:3139; js/spine.js:185-202 -->
7. Tap **On every cut**. The same transition goes on every join in the project. <!-- js/spine-edit.js:3156 planTransitionAll -->
8. To take it off this join again, tap **None**. Then tap the **‹** at the left end of the row twice: once for the clip's tools, once to let go of the clip. <!-- js/simple-tools.js:1268, :1276 -->

On a computer: the tools are in a row at the foot of the panel at the bottom left. Turn the mouse wheel over the row to slide it. <!-- js/simple-tools.js:296-305; seen in a picture at 1280 -->

Tip: A clip's own tools have **Transition** too. It opens the same row, for the join before that clip (for the first clip, the join after it). <!-- js/simple-tools.js:763-768 -->

Tip: A transition never makes your video shorter: every clip keeps its length, and the sound still cuts at the join. It lasts no longer than half of the shorter of its two clips, whatever its **Length** says. <!-- js/spine.js:137-160, :183 transitionDEff -->

Tip: A transition belongs to its two clips. Delete or move one of them, or split or duplicate the first, and the transition on that join goes. <!-- js/spine-edit.js:3217-3225; splitting the clip after the join keeps it: its first piece keeps the clip's id, js/spine.js:125-128 -->

Tip: A crossfade made by hand in the Full editor (one clip fading in over the end of the other) has its square in the middle of the overlap. Tap it, then **Turn into a transition**. <!-- js/simple-timeline.js:741-748; js/simple-tools.js:784; js/spine-edit.js:3179 planTurnIntoTransition -->

If it doesn't work: No square on a join means one of its clips is selected (tap empty space), the clips are too small on the screen (pinch to zoom in), or they do not touch: tap the small label with the seconds on it to close the gap or the overlap. If **Length** and **On every cut** are missing, tap the gear, then **App settings**, and turn on **More transition controls** under **Simple editor**. <!-- js/simple-timeline.js:739, :762-763, :702-720; js/settings.js:546-554; js/spine-words.js:59-60; the gear's fourth row index.html:3093 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-timeline.js:721-772 | read; the join itself walked 9 Oct (v17.24) with an older mark above the clips |
| 2, 3, 5, 6 | js/simple-tools.js:1219-1238; js/spine-edit.js:3139 | walked 9 Oct (v17.24): crossfade 0.5, then 0.7, then a dip of 0.7; the pictures under the look read |
| 4 | js/app.js:2107-2135; js/spine.js:185-202 | walked 9 Oct (v17.24): red and green half and half at the join |
| 7, 8 | js/spine-edit.js:3156 | walked 9 Oct (v17.24): both joins, then one cleared |
| Tips | js/spine.js:183; js/spine-edit.js:3217-3225, :3179 | read, not walked |
| If it doesn't work | js/simple-timeline.js:702-763; js/settings.js:546-554 | read, not walked |
