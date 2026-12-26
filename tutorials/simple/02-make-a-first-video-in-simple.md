# Make a first video in Simple

You'll be able to put clips and photos one after another, watch the result, and save it as a video.

Before you start: nothing is needed. To use a project you already have, see the lesson **Switch to Simple and back**, then go on from step 2.

1. On the home screen, tap the **Projects** tab, then the **+** at the bottom. Pick **9:16** for a phone video, set **Editor** to **Simple**, and tap **Create**. The empty clip row shows one dashed **+**. <!-- index.html:2668, :2681 #hm-new, :2690, :2735 #hm-create; the Editor row js/editor-mode.js:426-504; the dashed + js/simple-timeline.js:773-779 --> <!-- look instead: 1. On the home screen, tap the **Projects** tab, then the **+** at the bottom. Pick **9:16** for a phone video, set Editor to **Simple**, and tap **Create**. (Editor is the switch at the bottom left.) The empty clip row shows one dashed **+**. -->
2. Tap that **+**. Your device's picker opens. Pick one or more clips and photos in one go. They are laid end to end, in the order you picked them, starting at the beginning. <!-- js/simple-timeline.js:849 pickFiles; js/spine-edit.js:1742 planAppend -->
3. To watch it, tap the time counter once (it reads like 0:00 / 0:11). Tap it again to pause. Don't press and hold it: that turns looping on or off instead. <!-- index.html:2496 #time-readout; js/app.js:8442-8554 a tap plays, a hold of 550 ms loops; its words js/spine-words.js:388-391 clock, js/app.js:824-827 -->
4. To change one clip, tap it. Its tools take the bottom row's place: **Split**, **Speed**, **Volume**, **Replace** and more, with **Delete** last. (A photo has no **Speed** or **Volume**.) Slide the row sideways to reach the ones off the edge. To let go of the clip, tap the **‹** at the left end of the row, or empty space in the timeline. <!-- js/simple-tools.js:668-788 trayItems, :1276 itemBack; js/simple-timeline.js:110-114 a tap on empty space -->
5. To add more later, tap **Clips** in the bottom row, then **Add clips**. With the line in the middle (the playhead) inside your video it asks where: **At the end**, or at the nearest join (the button says which one, such as "After Clip 1"). The dashed **+** after the last clip always adds at the end. <!-- js/simple-tools.js:387-394 clipsRow, :365-378 clipsTool; js/spine-edit.js:1631 insertIndexAt, the join nearest the line; js/simple-timeline.js:773-779 -->
6. When you're happy, tap the up-arrow at the top right. The Export panel opens, with a picture of your video and its length. <!-- index.html:2324 #m-export; js/simple-tools.js:280-291, :1576-1584 -->
7. Tap **Save video**. When it says **Export ready**, tap **Save** (see the lesson **Export from Simple**). <!-- js/simple-tools.js:1565-1575 exportGo; js/app.js:7903 showExportReady. Not walked: this machine cannot make an MP4 -->

On a computer: the tools are in a row at the foot of the panel at the bottom left, and the up-arrow is near the right end of the row above the timeline. **Save** downloads the video. <!-- seen in pictures of Simple at 1280, both looks; index.html:2269 #btn-export; js/exporter.js:66-69. How a project starts in the new look: tools/look/layout/pc-home.css:77-88, only its + from 701 to 959 px :164-169 --> <!-- look instead: On a computer: at step 1, click the **Projects** tab, then **New project** at the top right (a narrow window shows only its **+**). The tools are in a row at the foot of the panel at the bottom left, and the up-arrow is near the right end of the row above the timeline. **Save** downloads the video. -->

Tip: A photo lasts five seconds until you change its length (see the lesson **Trim and split**). <!-- js/app.js:3680 defaultLayerDuration, js/settings.js:20: 5 unless Settings, Default layer duration, says otherwise -->

If it doesn't work: If you cancel the picker, nothing is added. The back arrow takes you to the Projects screen at once, even with a clip selected; your work is saved, so tap the project to come back. <!-- js/app.js:1135-1158; js/mobile.js:863-872 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | index.html:2668-2735; js/editor-mode.js:426-504; js/simple-timeline.js:773-779 | read |
| 2 | js/simple-timeline.js:849; js/spine-edit.js:1742 | walked 9 Oct (v17.24): a clip then a photo came out as 0 to 6 s and 6 to 11 s |
| 3 | js/app.js:8442-8554 | walked 9 Oct (v17.24); its words read again |
| 4 | js/simple-tools.js:668-788, :1276 | seen in pictures of Simple on a phone and at 1280 |
| 5 | js/simple-tools.js:365-394 | read, not walked |
| 6 | js/simple-tools.js:1576-1610 | read |
| 7 | js/simple-tools.js:1565-1575; js/app.js:7903 | not walked: no H.264 encoder here |
| If it doesn't work | js/app.js:1135-1158; js/mobile.js:863-872 | walked 9 Oct (v17.24) |
