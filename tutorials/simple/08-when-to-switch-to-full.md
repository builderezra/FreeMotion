# When to switch to the Full editor

You'll know what Simple can do, what it can't, and how to hop to Full and back without losing anything.

Before you start: a project in Simple with a clip in it (the lesson **Switch to Simple and back** shows how to switch).

1. Tap the gear at the top right, then open the **Editor** row, the one with the switch, with the button at its right end. A card called **What should you use?** says what each editor is for, and the one you're in has a lit edge. <!-- js/app.js:10397-10406 the row, :10413-10419 the card, :10433 the edge; the words js/spine-words.js:36-39. On a phone in Simple the row's name is not drawn (styles.css:9423), its switch and its button are. Seen in a picture of a phone, new look -->
2. Stay in Simple for: cutting a clip, making it shorter, putting clips in order, text, captions, music, a photo or video on top, an effect, a crossfade, a speed change, exporting. The other Simple lessons show most of these. <!-- js/simple-tools.js:594-623 the bottom row, :668-840 the tools; captions and a photo on top have no lesson of their own -->
3. Look for the small **✦** at the right end of a clip. It means something on that clip moves or changes over time (keyframes). Simple keeps it and plays it; to change it, switch to Full. <!-- js/simple-timeline.js:241-242; js/spine.js:700-703: for keyframes, behaviours and a group, never for a plain effect --> <!-- look instead: 3. Look for two small diamonds joined by a line at the right end of a clip. They mean something on that clip moves or changes over time (keyframes). Simple keeps it and plays it; to change it, switch to Full. -->
4. Switch to Full for the things Simple has no tools for: moves you set yourself (keyframes), a camera, a group you want to open, masks, 3D, and an effect's own settings. <!-- js/spine-words.js:38-39; js/simple-tools.js:824 a camera or a group has Open in Full and Delete, nothing else -->
5. To switch: tap the gear, then **Swap editor**. The project is the same; nothing is converted. To come back, do the same: the gear, then **Swap editor**. <!-- js/app.js:10333-10387; js/spine-words.js:35. #1383 (9): there is no Full and no Simple to tap in the panel -->
6. A song, an effect, a group and a camera have an **Open in Full** button in Simple. It opens Full on that one thing and does not change the editor your project opens in next time. Come back with the gear, then **Swap editor**. <!-- js/simple-tools.js:641, :822-824, :2119; js/editor-mode.js:303-306 a hop writes no memory -->

On a computer: the gear is near the right end of the row above the timeline, beside the up-arrow. On a narrow window both are in a strip under that row. <!-- index.html:2262 #btn-settings, :2269 #btn-export; styles.css:8946-8958. Seen in pictures of Simple at 1280 -->

Tip: If you can't find a tool in Simple, slide the clip's tools sideways before you switch: **Opacity**, **Crop** and **Transform** are further along, and a clip with sound has **Clear voice** too. <!-- js/simple-tools.js:785-787 -->

If it doesn't work: If the switch says "Finish or close the open tool first", close the crop, touch-up or drawing tool first (see the lesson **Switch to Simple and back**). <!-- js/editor-mode.js:133; js/spine-words.js:42 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/app.js:10397-10433 | seen in a picture of Simple on a phone, new look |
| 2 | js/simple-tools.js:594-623, :668-840 | read |
| 3 | js/simple-timeline.js:241-242; js/spine.js:700-703 | the mark walked 9 Oct (v17.24) with two keyframes; when it shows, read |
| 4 | js/simple-tools.js:824 | read, not walked |
| 5 | js/app.js:10333-10387; js/editor-mode.js:285 | read; walked 9 Oct (v17.24) with the panel's older switch |
| 6 | js/simple-tools.js:641, :822-824, :2119; js/editor-mode.js:303-306 | read, not walked |
