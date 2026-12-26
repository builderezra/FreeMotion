# Export from Simple

You'll be able to turn your project into a video file and save it to your phone.

Before you start: a project in Simple with a clip in it.

1. Tap the **up-arrow** at the top right. The Export panel opens, with a picture of your video and its length. <!-- index.html:2324 #m-export; js/simple-tools.js:280-291, :1576-1584 exportPanel -->
2. Under **Quality**, pick a size. It starts on your project's own size, and after that on the one you used last. <!-- js/simple-tools.js:1426-1439 exportInit, :1449 exportKeep -->
3. Under **Smoothness**, pick 30, 60 or 120 frames a second, or tap **Custom** to type your own. Your project's own rate has a dot under it. If that is another number, such as 24, the last button shows it instead of **Custom**; with that button picked, tap it to type your own. <!-- js/simple-tools.js:1514-1561 exportFpsRow -->
4. The line that reads like "About 28 MB" says how big the file will be. Then tap **Save video**. <!-- js/simple-tools.js:1476-1480, :1589-1593; js/spine-words.js:272 -->
5. A bar shows progress. When it finishes, an **Export ready** card shows the first frame and the file name, with **Discard** and **Save**. Tap **Save** and choose where it goes (on an iPhone: Save Video or Save to Files). <!-- js/app.js:7903-8019 showExportReady; the first frame js/exporter.js:2421-2428. Not walked: this machine cannot make an MP4 -->

On a computer: the up-arrow is near the right end of the row above the timeline, beside the gear, and the Export panel opens at the bottom left. **Save** downloads the video. <!-- index.html:2269 #btn-export; js/simple-tools.js:1588 the size stands beside Save video there; js/exporter.js:66-69 -->

Tip: **4K** is always in the list. On a smaller project it makes a bigger file with the same picture enlarged, so pick it only if you need a 4K file. <!-- js/simple-tools.js:1423-1432 -->

If it doesn't work: If a message says the size is too big for an MP4 on this device, pick a smaller one under **Quality** and tap **Save video** again. While the bar is moving, do not switch editors; wait for it to finish. <!-- js/app.js:7849-7856 offerSmallerMp4, the one-tap branch; js/spine-words.js:42 -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-tools.js:1576-1584 | read |
| 2 | js/simple-tools.js:1426-1449 | read |
| 3 | js/simple-tools.js:1514-1561 | read |
| 4 | js/simple-tools.js:1476-1480, :1565-1575 | read |
| 5 | js/app.js:7903-8019 | not walked: no H.264 encoder here |
| On a computer | index.html:2269; js/exporter.js:66-69 | read |
