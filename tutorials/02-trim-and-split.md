# Cut a clip down to the best part

You'll be able to trim, split and move clips.

1. Tap a clip. <!-- js/timeline.js:5887-5905 a tap selects -->
2. Slide the timeline until the middle line (the playhead) is over your clip. <!-- js/timeline.js:259-261: the line stands still, the clips move -->
3. With the playhead inside the clip, the panel shows three icon buttons. The left one trims the start, the middle one splits (a line with arrows pointing out), the right one trims the end. <!-- js/inspector.js:5944-5946; drawn only while the playhead is inside the clip, :5901-5903 -->
4. Tap the middle one to split the clip at the playhead. The right-hand piece is now selected, with the playhead on its very start, so the three buttons swap for two others. <!-- js/app.js:6500-6502 the new right-hand piece is selected; its edge counts as outside, :6133-6139; the two others js/inspector.js:5903-5936 -->
5. To trim, slide the timeline a little so the playhead is inside the selected clip again. The left one cuts away what comes before the playhead, the right one what comes after. <!-- js/inspector.js:5944, :5946 -->
6. To trim by hand, first slide the timeline until the end you want is on screen (right after a split the right-hand handle can sit off the edge). Then hold the handle at either end of the selected clip. When the handle changes colour, drag. <!-- js/timeline.js:2563-2588 a hold of 300 ms, a finger's only; its colour styles.css:3371, under the look theme-cutline.css:626 -->
7. To move a clip, press it (not on the small swap-arrows button, if there is one), keep still for half a second, then drag. It follows your finger. <!-- js/timeline.js:2462-2530; the ⇄ Slip pill :2690-2701 -->

Every cut leaves the playhead on the clip's edge, so the three buttons hide until you slide back inside the clip. Off the clip you see two others: move the clip to the playhead, or stretch its edge to it. <!-- js/inspector.js:5901-5936 -->

On a computer: the cut buttons are three keys, A, S and D, at the top right of the clip's panel, beside its name. Click or press. With the playhead over the selected clip, A trims the start, S splits and D trims the end. Off the clip, S stretches the clip's edge out to the playhead, and A or D (whichever side the playhead is on) slides the clip to it. The three keys hide while a page such as **Speed** is open, and pressing A, S or D still works. With a mouse, drag a handle or a clip straight away: there is no hold. <!-- index.html:2423-2430 and styles.css:2635-2637, the same place in both looks and in the next layout; js/timeline.js:242-256 what each does; :6215-6224 hidden on a page; js/app.js:11493-11498 the keyboard; js/timeline.js:2569-2571, :2634 a mouse never waits --> <!-- seen in pictures at 1280, not walked -->

Tip: Cuts land exactly where the playhead is, so park it first. <!-- js/inspector.js:5938-5946 -->

If it doesn't work: If dragging only slides the timeline, you moved too soon. Keep still for half a second on a clip, or until a handle changes colour. If you read that the playhead is on the clip's edge, slide the timeline until the middle line is inside the clip. <!-- js/timeline.js:2462-2530, :2635; the line about the edge :155-170 -->
