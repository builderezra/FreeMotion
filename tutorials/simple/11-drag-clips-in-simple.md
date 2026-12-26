# Drag clips and titles in Simple

You'll be able to put clips in a different order by holding and dragging, trim a clip by dragging its ends, and move a title to a different time.

Before you start: a project in Simple with three clips (see the lessons **Switch to Simple and back**, **Make a first video** and **Trim and split**).

1. Pinch two fingers together on the timeline until you can see all three clips. <!-- js/simple-timeline.js:562-572 -->
2. Tap the first clip. A grip appears at each end of it. <!-- js/simple-timeline.js:577-617 drawGrips -->
3. Press and hold the middle of the first clip for about half a second without moving. It lifts; then drag your finger to the right, over the middle of the second clip. A small label says "Clip 1 moved to 2 of 3". <!-- js/simple-timeline.js:337-362, :405-413; js/spine-words.js:122 -->
4. Lift your finger. The clips are in the new order and still end to end. <!-- js/spine-edit.js:1820 planReorder -->
5. To trim, tap the middle clip, then press the grip at its right end and drag it left. The label shows the clip's new length as you drag, such as 6.2 s. <!-- js/simple-timeline.js:363-377, :467 -->
6. Lift your finger. The clip is that long, and the clip after it slides up to meet it. <!-- js/spine-edit.js:979 planTrimTail -->
7. To move a title, first add one: tap empty space, then **Text** and **Add text**, type a word, and tap the **tick** at the top right. <!-- the lesson Add text and music, steps 1 to 4 -->
8. The title is a purple bar above the clips. Press and hold it for half a second, then drag it right. The label shows the time it will start at, such as 7.9 s. <!-- js/simple-timeline.js:416-429; the bar's colour styles.css and theme-cutline.css:2252 .sm-k-text -->
9. Lift your finger. The title now starts there. <!-- js/spine-edit.js:3001 planMoveItem -->

On a computer: with a mouse there is no need to hold: press a clip or a title and drag it. To zoom, hold Ctrl and turn the wheel over the timeline. The tick is at the right end of the text editor's row of buttons. <!-- js/simple-timeline.js:383-387 a mouse lifts at once, :104-109 the wheel; js/text-edit.js:1496 -->

Tip: If a drag was a mistake, tap the undo arrow, right of the counter; one tap undoes the whole drag. <!-- index.html:2499; js/simple-timeline.js:540-553: a drag is one step -->

Tip: A quick swipe along the timeline scrolls it; only a press that stays still for about half a second lifts a clip. <!-- js/simple-timeline.js:350, :386 -->

If it doesn't work: If the clip does not lift, you let go or moved too soon; press and wait. If you grab a grip instead of the clip, you are trimming: press in the middle of the clip. <!-- js/simple-timeline.js:342, :386 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-timeline.js:562-572 | walked 9 Oct (v17.24) |
| 2 | js/simple-timeline.js:577-617 | walked 9 Oct (v17.24) |
| 3, 4 | js/simple-timeline.js:405-413; js/spine-edit.js:1820 | walked 9 Oct (v17.24): Clip 1 moved to 2 of 3 |
| 5, 6 | js/simple-timeline.js:430-468; js/spine-edit.js:979 | walked 9 Oct (v17.24): 6.2 s, and the next clip slid up |
| 7 | js/simple-tools.js:431-437, :554-578 | read; the typing walked 9 Oct (v17.24) |
| 8, 9 | js/simple-timeline.js:416-429; js/spine-edit.js:3001 | walked 9 Oct (v17.24): 7.9 s |
| On a computer | js/simple-timeline.js:104-109, :383-387 | read, not walked |
| undo | js/simple-timeline.js:540-553 | read, not walked |
