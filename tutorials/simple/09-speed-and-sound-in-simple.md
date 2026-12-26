# Change speed and sound in Simple

You'll be able to play a clip faster or slower, turn its sound down, play it backwards, take its sound out as its own bar, and fade music in and out.

Before you start: a project in Simple with two clips (see the lessons **Switch to Simple and back** and **Make a first video**).

1. Tap the first clip. Its tools take the bottom row's place: **Split**, **Speed**, **Volume**, **Replace** and more. Slide the row sideways to reach the ones off the edge. (A photo has no **Speed** or **Volume**.) <!-- js/simple-tools.js:668-788 trayItems; seen in pictures -->
2. Tap **Speed**. The row shows **0.5×**, **1×**, **1.5×**, **2×** and **3×**, then a slider, with the speed and the clip's new length beside it. <!-- js/simple-tools.js:851-872 speedRow -->
3. Tap **2×**. The clip gets half as long, and the clip after it slides up to meet it. <!-- js/spine-edit.js:2267 planSpeed -->
4. For a speed in between, drag the slider. It goes from 0.25× to 4×. Tap **1×** for normal speed. <!-- js/simple-tools.js:859, :867-870 -->
5. Tap the **‹** at the left end of the row to go back to the clip's tools. <!-- js/simple-tools.js:1268 backTool -->
6. Tap **Volume** and drag the slider. 100% is the clip's own loudness, and it goes up to 1000%. **Mute** at the right end turns it off. Tap the **‹** to go back. <!-- js/simple-tools.js:873-929 volumeRow; under the look the slider is a row of bars, :902-926, seen in pictures at 390 and 1280 --> <!-- look instead: 6. Tap **Volume** and slide along the row of bars: the tallest bar is the level. 100% is the clip's own loudness, and it goes up to 1000%. **Mute** at the right end turns it off. Tap the **‹** to go back. -->
7. Tap **Reverse** to play the clip backwards. The button stays lit while it does; tap it again to play forwards. <!-- js/simple-tools.js:762; js/spine-edit.js:2402 planReverse -->
8. Tap **Take sound out**. The sound becomes a thin band along the bottom edge of the clip, and the tool becomes **Put sound back**. Tap that to join them again. <!-- js/simple-tools.js:758-761; js/simple-timeline.js:679-680 the band; js/spine-edit.js:2426 planTakeSound, :2441 planPutSoundBack -->
9. Tap empty space in the timeline to let go of the clip. Slide the timeline to where the music should start, tap **Sound**, then **Music from your files**, and pick a song. Its bar appears under the clips, already selected, with its own tools: **Split**, **Volume**, **Replace**, **Fade** and more. <!-- js/simple-tools.js:395-401, :822; js/spine-edit.js:2201-2222 planAddMusic -->
10. Tap **Fade**. The row has **In** and **Out**, each with a **−** and a **+**. Each tap is half a second: tap the **+** twice beside **In** and the song takes one second to come in. <!-- js/simple-tools.js:1200-1209 fadeRow; js/spine-edit.js:2387 planFade -->
11. Tap the **‹**, then tap empty space to let go of the song. <!-- js/simple-tools.js:1268; js/simple-timeline.js:110-114 -->

On a computer: the tools are in a row at the foot of the panel at the bottom left. Turn the mouse wheel over the row to slide it. <!-- js/simple-tools.js:296-305; seen in a picture at 1280 -->

Tip: The small speaker at the left end of the clip row (**Mute clip sound**) switches the sound off for all your clips at once. Tap it again to turn it on. <!-- js/simple-timeline.js:683-694; js/spine-edit.js:2766 planMuteClips -->

Tip: A new speed changes the clip's length, so the clips after it move with it. Volume and a fade never move anything. <!-- js/spine-edit.js:2267, :2374, :2387 -->

If it doesn't work: A tool you cannot find is off the right edge of the row; slide the row sideways. A speed that is greyed would make the clip too short. If the row says "Speed changes over the clip", the speed was set to change in the Full editor: tap **Use one speed** first. <!-- js/simple-tools.js:854-861 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-tools.js:668-788 | seen in pictures of Simple on a phone and at 1280 |
| 2, 3, 4 | js/simple-tools.js:851-872; js/spine-edit.js:2267 | walked 9 Oct (v17.24): 2× and 1.9×; the new length beside it read |
| 5 | js/simple-tools.js:1268 | read |
| 6 | js/simple-tools.js:873-929 | the slider walked 9 Oct (v17.24); Mute and the range read; the look's row of bars seen in pictures |
| 7, 8 | js/spine-edit.js:2402, :2426, :2441 | walked 9 Oct (v17.24); the lit button and the band read |
| 9, 10 | js/spine-edit.js:2201-2222, :2387 | walked 9 Oct (v17.24): a fade in of 1 s |
| If it doesn't work | js/simple-tools.js:854-861 | read, not walked |
