# Switch to Simple and back

You'll be able to change a project between the Simple editor (clips one after another) and the Full editor (layers anywhere), in either direction, without losing anything.

1. Open any project. <!-- shots/01-01.jpg -->
2. Tap the gear at the top right (next to the up-arrow). <!-- index.html:394 #m-settings, aria-label "Canvas settings"; shots/01-02.jpg -->
3. The panel has an **Editor** row: a switch under the words **Swap editor**, a row of clips on its left (Simple) and stacked layers on its right (Full). Tap **Swap editor**. <!-- js/app.js edSwap (#1243 ST2: the words above the switch, a tap on them swaps); js/spine-words.js editor.swap -->
4. The panel stays open, and behind it the editor turns into Simple: your clips sit in one row along the bottom. Tap outside the panel to put it away. <!-- js/app.js edSwitch (#1243 ST3: the cog stays open, eases back for a moment and the morph plays behind it); no note explains the cog any more (#1255, 23 Nov: no standing how-to lines) -->
5. To go back, tap the gear again, then **Swap editor**. <!-- js/app.js edSwap -->
6. Not sure which one you want? In the same panel open the Editor row. A card explains both in two lines each; the one you are in has a lit edge. <!-- js/app.js cvEdBuild / cvEdPaint (#1243 ST4: no "You're in" or "You're here"); js/spine-words.js editor.simpleText / fullText -->
7. Your choice is remembered for that project on that phone. Leave the project with the back arrow and open it again: it comes back in the editor you last used there. <!-- js/editor-mode.js:32-36 homeFor reads this device's card for the project; :37 remember writes it; walked: shots/01-08.jpg, 01-09.jpg -->

Tip: Nothing is converted. Both editors show the same project, so you can switch in the middle of working. <!-- js/spine-words.js:19 "Same project in both. Nothing is converted…"; js/editor-mode.js:3-4 "A VIEW, NOT A DOCUMENT FACT: … takes no undo step" -->

If it doesn't work: If the panel says "Finish or close the open tool first", close the crop, touch-up or drawing tool you have open (or tap its Done) and try again. "Wait for the export to finish" means an export is running. A pop-up that says your crop or drawing "isn't applied yet" is asking before it throws that work away: choose **Apply … and switch** to keep it, or **Stay**. <!-- js/spine-words.js:21 refuse strings, :24-34 warn strings; js/editor-mode.js:187-209 request() asks first -->

## Verification
| step | what I did (380 px, branch 980-p22-r3, v17.24) | what happened | file:line |
|---|---|---|---|
| 2 to 4 | tapped the gear, then Simple | body got `ed-simple`; the note showed once; bottom row Clips / Text / Sound / Overlay | js/editor-mode.js:182; js/simple-tools.js:186-191 |
| 5 | gear, then Full | `ed-simple` removed, Full timeline back | js/editor-mode.js:125 apply |
| 6 | tapped What should you use? | the card with both descriptions and "You're here" on the current one | js/app.js:8424-8429 |
| 7 | switched to Simple, back arrow, tapped the project card | reopened in Simple | js/editor-mode.js:32-37 |
| warnings | not walked (needs an open crop or pen) | Read only | js/spine-words.js:24-34 |
