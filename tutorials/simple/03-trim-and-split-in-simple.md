# Trim and split in Simple

You'll be able to cut a clip in two, make a piece shorter, delete a piece, and undo.

Before you start: a project in Simple with one clip in it (see the lessons **Switch to Simple and back** and **Make a first video**).

1. Slide the timeline sideways with one finger until the line in the middle (the playhead) is where you want to cut. The counter shows the time. <!-- js/simple-timeline.js:92-102: the line stands still and the clips slide under it -->
2. Tap the clip, then tap **Split**, the first of its tools under the timeline. The clip becomes two clips, and the right-hand piece is selected. <!-- js/simple-tools.js:687; js/spine-edit.js:1091 planSplit -->
3. To make the selected piece shorter, drag one of the two bars at its ends (the grips) in towards the middle. A small label shows the new length; let go when it is right. The piece shortens, and every clip after it slides left to close the gap. <!-- js/simple-timeline.js:577-617 drawGrips, :430-468 renderTrim; js/spine-edit.js:979 planTrimTail, :1036 planTrimHead -->
4. A grey grip with a small mark on it means the footage ends there: it pulls in, but not out. Pull it out anyway and it springs back, and the label says "End of the footage". <!-- styles.css:13351-13356 .sm-grip-end: the mark is an arrow into the clip with the look off, and a diamond under it (theme-cutline.css:2381), seen in a picture; js/simple-timeline.js:446-453, :467; js/spine-words.js:266 -->
5. A very short piece still has grips: they sit outside its two ends. You can also pinch the timeline to zoom in first. <!-- js/simple-timeline.js:577-617, :562-572 -->
6. To remove a piece, select it and tap **Delete**, the last of its tools (slide the row sideways to reach it). Later clips close up the gap. <!-- js/simple-tools.js:674, :787; js/spine-edit.js:858 planDelete -->
7. Changed your mind? Tap the undo arrow, right of the counter. The piece comes back where it was. <!-- index.html:2499 #btn-undo -->

On a computer: put the line inside a clip, then press a key: **A** cuts away what is before the line, **D** cuts away what is after it, and **S** splits the clip there. **Alt+←** and **Alt+→** move the selected clip one place along the row. To zoom, hold Ctrl and turn the wheel over the timeline. <!-- js/editor-mode.js:344-396: the selected clip when the line is inside it, else the clip under the line; js/simple-timeline.js:104-109 the wheel -->

Tip: To move a piece along the row, hold it for a moment, then drag it where you want it (see the lesson **Drag clips and titles**). <!-- js/simple-timeline.js:350-362 -->

If it doesn't work: **Split** is greyed while the line is outside the clip you tapped, and tapping it says "Move the playhead onto the clip to split". Too near a clip's end, it says "Too close to the edge of the clip. Trim instead?" and nothing is cut. <!-- js/simple-tools.js:662-687; js/spine-words.js:112-113 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-timeline.js:92-102 | walked 9 Oct (v17.24): a slide of 160 px moved the time 2.23 s |
| 2 | js/simple-tools.js:687; js/spine-edit.js:1091 | walked at v18.29 with the older Split button in the play row: 0 to 2.23 s and 2.23 to 6 s; the tool itself read, not walked |
| 3, 4, 5 | js/simple-timeline.js:430-468, :577-617; styles.css:13340-13358 | read, not walked |
| 6, 7 | js/spine-edit.js:858; index.html:2499 | walked at v18.29: one clip left, then both back |
| On a computer | js/editor-mode.js:344-396; js/simple-timeline.js:104-109 | read, not walked |
| If it doesn't work | js/simple-tools.js:662-687 | read, not walked |
