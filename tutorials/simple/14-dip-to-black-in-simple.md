# Dip to black in Simple (and why there is no "fade out at the very end")

You'll be able to dip to black between two clips, and you will know what to do when you want the whole video to fade to black at the end.

Before you start: a project in Simple with at least two clips next to each other.

1. With nothing selected, slide the timeline to the join you want the dip on. On the join, in the clip row, there is a small square made of two slanted halves. With three clips there are two, and the last one is the join before the final clip. <!-- js/simple-timeline.js:721-772 -->
2. Tap that square, then **Dip to black**. The first clip fades down to black and the next comes up from black. It lasts half a second to begin with. <!-- js/simple-tools.js:1219-1224 transitionRow; js/spine-edit.js:3139 planTransition; js/spine.js:137-160 -->
3. Tap **+** three times to make it 0.8 s. To look at it, tap the previous or next button, either side of the counter, until the line is on the join: the picture is black there. <!-- js/simple-tools.js:1233-1235; index.html:2484, :2498; js/app.js:2107-2135; black at the join js/spine.js:185-202 -->
4. Tap the **‹** at the left end of the row twice to finish. <!-- js/simple-tools.js:1268, :1276: once for the clip's tools, once to let go of the clip -->

On a computer: the tools are in a row at the foot of the panel at the bottom left. Turn the mouse wheel over the row to slide it. <!-- js/simple-tools.js:296-305; seen in a picture at 1280 -->

Note: Simple cannot fade the picture to black at the very end of the video. There is no square after the last clip, and a clip's tools have no **Fade**: only a sound has one. A transition only exists on a join between two clips. <!-- js/simple-timeline.js:738 none before the first clip or after the last; js/simple-tools.js:769-787 a clip's tools, :822 a sound's -->

What to do instead: the sound can still fade out (select the music, then **Fade**). For a picture fade to black, open the project in Full (see the lesson **When to switch to the Full editor**) and fade the last clip's opacity there. <!-- js/simple-tools.js:1200-1209 -->

Tip: For a moment of black between two clips you do not need a gap: **Dip to black** on the join is that. <!-- js/spine.js:185-202 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-timeline.js:721-772 | read; two joins for three clips walked 9 Oct (v17.24) |
| 2, 3 | js/simple-tools.js:1219-1238; js/spine-edit.js:3139 | walked 9 Oct (v17.24): a dip of 0.5, then 0.8, seen at the join |
| 4 | js/simple-tools.js:1268, :1276 | read |
| Note | js/simple-timeline.js:738; js/simple-tools.js:769-787, :822 | read |
