# Switch to Simple and back

You'll be able to change a project between the Simple editor (clips one after another) and the Full editor (layers anywhere), in either direction, without losing anything.

1. Open any project. <!-- a tap on a project in Home's Projects tab opens it -->
2. Tap the gear at the top right (next to the up-arrow). <!-- index.html:2323 #m-settings, :2324 #m-export -->
3. The panel has an **Editor** row: a switch under the words **Swap editor**, a row of clips on its left (Simple) and stacked layers on its right (Full). Tap **Swap editor**. <!-- js/app.js:10333-10362 edSwitch, :10381-10387 edSwap (a tap on the words is a tap on the switch); js/spine-words.js:35. On a phone in the new look, in Full, the panel is a short menu and this is its second row: tools/look/layout/cog.css:23-37 -->
4. The panel stays open, and behind it the editor turns into Simple: your clips sit in one row along the bottom. Tap outside the panel to put it away. <!-- js/app.js:10352-10375 it eases back for a moment and comes forward again; :10902-10906 a tap outside closes it -->
5. To go back, tap the gear again, then **Swap editor**. <!-- js/app.js:10347-10360 -->
6. Not sure which one you want? In the same panel, open the **Editor** row, the one with the switch, with the button at its right end. A card explains both, and the one you are in has a lit edge. <!-- js/app.js:10402-10419 the button and the card, :10433 the edge; the words js/spine-words.js:36-39. In Simple on a phone the row's name is not drawn (styles.css:9423), so the switch says which row it is. Seen in a picture of Simple on a phone, new look -->
7. Your choice is remembered for that project on this device. Leave the project with the back arrow and open it again: it comes back in the editor you last used there. <!-- js/editor-mode.js:33 homeFor, :53 remember -->

On a computer: the gear is near the right end of the row above the timeline, beside the up-arrow. On a narrow window both are in a strip under that row. Click outside the panel to put it away. <!-- index.html:2262 #btn-settings, :2269 #btn-export; the strip styles.css:8946-8958. Seen in pictures of Simple at 1280, both looks -->

Tip: Nothing is converted. Both editors show the same project, so you can switch in the middle of working. <!-- js/spine-words.js:40; js/editor-mode.js's first lines: a view, never a fact in the project, and no undo step -->

If it doesn't work: If the panel says "Finish or close the open tool first", close the crop, touch-up or drawing tool you have open (or tap its Done) and try again. "Wait for the export to finish" means an export is running. If a box says your crop isn't applied yet, or your drawing isn't finished, tap **Apply crop and switch** or **Finish drawing and switch** to keep it, or **Stay** to go back to it. <!-- js/spine-words.js:42-52; js/editor-mode.js:125 warning, :133 refuse, :285 request asks first -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 2 | index.html:2323, :2324 | seen in pictures |
| 3, 5 | js/app.js:10333-10387; js/editor-mode.js:285 | read; walked 9 Oct (v17.24) with the panel's older switch |
| 4 | js/app.js:10352-10375 | read, not walked |
| 6 | js/app.js:10397-10433; js/spine-words.js:36-39 | seen in a picture of Simple on a phone, new look |
| 7 | js/editor-mode.js:33, :53 | walked 9 Oct (v17.24) |
| On a computer | index.html:2262, :2269; styles.css:8946-8958 | seen in pictures at 1280 |
| If it doesn't work | js/spine-words.js:42-52; js/editor-mode.js:125-133 | read, not walked (it needs an open crop or pen) |
