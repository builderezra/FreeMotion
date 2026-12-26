# Style a title and make it animate

You'll be able to make a title bold, spaced or curved, and have it pop in.

1. Tap your title on the timeline. (No title yet? See the lesson **Add a title that shows for part of your video**.)
2. Open the **Customise Text** card. The text editor opens with a bar across the top. <!-- look instead: 2. Open the **Customise Text** card. The text editor opens, with a row of buttons above the keyboard. -->
3. Tap **Aa** in the bar. A sheet of options opens. <!-- look instead: 3. Tap **Aa**. Four tabs take the keyboard's place: **Font**, **Style**, **Animate** and **Captions**. Tap **Style**. -->
4. Next to **Style**, tap **B** for bold or **I** for italic. <!-- look instead: 4. Tap **B** for bold or **I** for italic. -->
5. Try **Spacing**, **Line height** and **Curve**. Drag a ruler left to raise it, or tap the number and type one. **Curve** bends the words along an arc.
6. Next to **Animate**, choose **Pop**. Other choices include **Fade in**, **Typewriter**, **Slide in** and **Spin in**. <!-- look instead: 6. Tap **Animate**, then choose **Pop** in the list. Other choices include **Fade in**, **Typewriter**, **Slide in** and **Spin in**. -->
7. New rows appear. **By** picks **Character**, **Word** or **Line**. **Duration in (s)** is how long it takes. **Stagger (s)** is the gap between pieces. **Fade out (s)** fades it away at the end.
8. Tap the tick at the far right of the bar. Slide the timeline back to the very start of the title, then quick-tap the time counter to watch. <!-- look instead: 8. Tap the tick, at the right end of the row of buttons. Slide the timeline back to the very start of the title, then quick-tap the time counter to watch. -->

On a computer: the same. The text controls sit on a card at the bottom of the picture. <!-- seen in pictures at 900 to 1280, not walked --> <!-- look instead: On a computer: the text editor is a card on the left with every option open at once, so there is no **Aa** to tap and there are no tabs. **Style** and **Animate** are further down it. Click **Done** at its top right. -->

Tip: **Wave (keeps moving)** and **Jitter (keeps moving)** never settle. Use the others for an entrance.

If it doesn't work: The animation starts when the title starts. If the playhead is later than that, the words are already in place. Slide back to the start of the title's bar.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 2 card is called Customise Text | js/inspector.js:4895 | yes |
| 2 tapping that card opens the text editor, in the Full editor the look's own | js/text-edit.js:970-974 | yes |
| 3 Aa: a sheet with the look off; four tabs in the keyboard's place under it on a phone | js/text-edit.js:1504, :604-610; :1087, :1099-1109 | yes, and seen in pictures at 390 |
| 4 Style B and I | js/inspector.js:8633-8639 | yes |
| 5 Spacing / Line height / Curve | js/inspector.js:8652, :8666-8667 | yes |
| 5 drag LEFT to raise, or tap the number (the same rows in both looks) | js/text-edit.js:1147-1158 | yes |
| 6 Animate list incl. Pop, Fade in, Typewriter, Slide in, Spin in | js/inspector.js:8679-8681 | yes |
| 6 Wave / Jitter keep moving | js/inspector.js:8681 | yes |
| 7 By: Character / Word / Line (three buttons under the look) | js/inspector.js:8687; js/text-edit.js:1159-1179 | yes |
| 7 Duration in (s) | js/inspector.js:8690 | yes |
| 7 Stagger (s) | js/inspector.js:8691 | yes |
| 7 Fade out (s) | js/inspector.js:8692 | yes |
| 8 tick at the right end of the bar, or of the look's row | js/text-edit.js:1496; tools/look/layout/text-compose.css:49 | yes |
| 8 quick-tap the time counter | index.html:2496 | yes |
| Computer: a card at the bottom of the picture; under the look a full-height card on the left, no Aa | js/text-edit.js:735-760; :984-987, :1011-1020, :1417 | yes |
| If: animation timed from the layer start | js/compositor.js:2917 | yes |
