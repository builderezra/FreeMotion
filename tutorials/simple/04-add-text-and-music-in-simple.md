# Add text and music in Simple

You'll be able to put words on your video and a song under it.

Before you start: a project in Simple with a clip in it (see the lessons **Switch to Simple and back** and **Make a first video**).

1. Tap empty space in the timeline, then slide it until the line in the middle is where the words should appear. <!-- js/simple-timeline.js:110-114, :92-102 -->
2. Tap **Text** in the bottom row, then **Add text**. The text editor opens with the word "Text" selected. For a title that is already styled and moves in, tap **Title looks** instead and pick one. <!-- js/simple-tools.js:605, :431-437 textRow; js/spine-edit.js:2124 planAddText. Under the look Text opens a panel: :554-578 textSheet, seen in a picture --> <!-- look instead: 2. Tap **Text** in the bottom row. In the panel that opens, tap **Add text**: the text editor opens with the word "Text" selected. For a title that is already styled and moves in, tap one of the six under **Title looks** instead. -->
3. Type your words.
4. Tap the **tick** at the top right. The words appear in the picture, and a purple bar with your words sits above the clips. It starts at the line and lasts five seconds, or until your clips end if that comes sooner. <!-- the tick js/text-edit.js:1496; js/spine-edit.js:2124, :1612-1619 clampToTrack; js/app.js:3680 five seconds unless Settings says otherwise; the words on the bar js/spine.js:277-283 -->
5. Tap empty space in the timeline to let go of the title, so the bottom row comes back. <!-- js/simple-timeline.js:110-114 -->
6. For the song, first tap the previous button (a bar and an arrow, left of the counter) until the counter starts with 0:00, so the song starts at the beginning. <!-- index.html:2484 #btn-tostart; js/app.js:2107-2135, :10041-10050 its stops; the song starts at the line, js/spine-edit.js:2201-2222 -->
7. Tap **Sound** in the bottom row. Three choices: **Music from your files**, **Sound effects**, **Record voice**. <!-- js/simple-tools.js:395-401 soundRow -->
8. Tap **Music from your files** and pick a song. A green bar appears under the clips from the line, and the song keeps its own length. <!-- js/spine-edit.js:2201-2222 planAddMusic: whole, at the line, Stay put, and selected -->
9. Tap the time counter to hear it. Tap again to stop. <!-- js/app.js:8442-8554 -->

On a computer: the text editor is a small card, with the tick at the right end of its row of buttons. The tools are in a row at the foot of the panel at the bottom left. <!-- js/text-edit.js:689-761, :1496; seen in pictures of Simple at 1280 -->

Tip: If the song is longer than the clips, a thin line shows where the video ends and the part of the song past it is striped. Tap the song, then **Cut at the end** to end it there, or tap it a second time to see how far it runs. <!-- js/simple-timeline.js:784-789 the line, :264-272 the stripes and the second tap, :826-836; js/simple-tools.js:651-661 -->

If it doesn't work: The music bar is named "the song", not after the file; that is how Simple names it, not an error. If **Music from your files** adds nothing, check the file is audio (mp3, m4a, wav) or a video with sound. <!-- js/spine.js:295-300; js/simple-tools.js:397 what the picker offers -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-timeline.js:92-114 | walked 9 Oct (v17.24) |
| 2 | js/simple-tools.js:431-437, :554-578 | the row and the panel read; the panel seen in a picture of a phone; not walked |
| 3, 4 | js/spine-edit.js:2124, :1612-1619 | walked 9 Oct (v17.24): Hello, 1.47 s to the end of a 6 s clip |
| 6 | index.html:2484; js/app.js:2107-2135 | read |
| 7, 8 | js/simple-tools.js:395-401; js/spine-edit.js:2201-2222 | walked 9 Oct (v17.24): a song of 8 s under a clip of 6 s |
| 9 | js/app.js:8442-8554 | walked 9 Oct (v17.24) |
| Tip | js/simple-timeline.js:264-272, :784-789 | read, not walked |
