# Edit the same video with a friend in Simple

You'll be able to share a project live, let a friend in, and keep working together without breaking each other's clips.

Before you start: a project in Simple (see the lesson **Make a first video**) and a friend with FreeMotion on their own phone or computer. <!-- Only the owner's half was ever walked, on 9 Oct at 380 with real touch (v17.24, one browser, no way to the free online helpers). What a friend does and what Simple says while they are in are read from the code and the suite. (Ezra confirmed Friends works between his own devices, 11 Oct.) -->

1. Tap the gear at the top right (next to the up-arrow), then **Friends**. Its **?** shows how it works, step by step. <!-- in Simple the gear opens four bars, all closed: Friends, Canvas, Editor, App settings. A tap anywhere on the Friends one opens it: js/app.js:10874, :10625. Seen in a picture of Simple on a phone, new look -->
2. Tap **Start sharing**. Nothing is shared until you do. The first time, it asks **What should others see?**: type your name, pick a colour and tap **Continue**. If you can't see **Start sharing**, turn on the **Work with friends** switch at the foot first. <!-- js/collab-ui.js:1493, :212-279, :1519-1541 -->
3. Send your friend the link: tap **Copy link** and paste it into a message to them. There is a **QR** code too, and a short code behind **Tap to show** with its own **Copy**. The short code stops working 30 minutes after you close **Friends**. <!-- js/collab-ui.js:2590-2637, :2667-2690; js/collab-core.js:301 -->
4. Under **When someone uses the link** pick **Ask me first** or **Let them in**. **New people join as** sets what they can do: an **Editor** can change anything, a **Commenter** can leave notes, and a **Viewer** can only watch. A friend who types the short code always has to be let in by you. <!-- js/collab-ui.js:2450-2469, :2214-2244, :50 -->
5. Your friend opens the link and taps **Join**. A card asks if you want them in: tap **Let in** within 2 minutes. They appear in **Friends** with their colour. <!-- js/collab-ui.js:4867-4925, :566; the join path is in the suite's 921 tests on a fake network -->
6. Start editing together. Titles, captions, looks and sound work for both of you. While your friend can edit, Simple keeps the clips where they are, so nothing slides under them. If you try to move one, a line says "Sam can edit · clips stay put" (more people: "3 others edit · clips stay put"). On your friend's phone it says "Clips stay put while you both edit". <!-- js/spine-edit.js:1245-1260, :1325-1341; js/spine-words.js:81-82 -->
7. To move the clips yourself, tap **Options** on that line and choose **Make Sam a Viewer**. Sam can then only watch, and the line says "Sam is a Viewer now · clips can move". <!-- js/spine-edit.js:1295-1306, :1336; js/spine-words.js:87-90 -->
8. If you try to change something your friend is working on, the line says "Sam is editing Clip 2 · try again soon". <!-- js/spine-words.js:95, js/spine.js:247-261; the refusal itself: tests 921 S6e -->
9. If your friend goes offline, the line says "Sam is offline · clips stay put" and gives you **Arrange anyway**. Use it only when you know Sam will not come back with edits. After it, the line says "Clips can move · what they changed offline may land in the wrong place". <!-- js/spine-edit.js:1308-1317, :1337-1339; js/spine-words.js:86-91; tests simple P2.6 S6a, S6b -->
10. Undo takes back your own last change only. If your friend changed the same thing since, the line says "Undid, except what Sam changed". <!-- js/spine-edit.js:3241-3249, js/spine-words.js:84; tests simple P2.6 S6d -->
11. To stop, tap the red **LIVE** at the top left of the picture, then **Stop sharing** at the foot. A box asks you to confirm: tap **Stop sharing** again. <!-- js/collab-ui.js:1137, :1669, :2078, :2103 -->

On a computer: the gear is near the right end of the row above the timeline, beside the up-arrow. There is no red **LIVE** on a computer: to stop sharing, open **Friends** again, or click your friend's initials at the top left of the picture. <!-- index.html:2262 #btn-settings; styles.css:12329, :12086, :12135. Seen in pictures of Simple at 1280, both looks -->

Tip: On a phone, keep FreeMotion open while you share: sharing pauses when your screen locks. <!-- was a standing line of a phone's card until #1255 (24 Nov); the card now says Keep FreeMotion open while you share once, as sharing starts -->

If it doesn't work: The red line under the link tells you what failed. "Your link can't get through on this network" means the link will not work here: tap **Link not working? Swap codes instead** and follow its two steps. You copy a swap code to them and they copy one back. If one of you has an older FreeMotion, a line says whose: that one updates, then you try again. <!-- js/collab-ui.js:2560, :2050; the older FreeMotion :2941-2947, :4821 (#1343) -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/app.js:10874, :10625; js/collab-ui.js:1441 the ? | read; picture of Simple's gear on a phone |
| 2 | js/collab-ui.js:1480-1514, :1519-1541, :212-279 | read; walked 9 Oct (v17.24) |
| 3 | js/collab-ui.js:2590-2690, js/collab-core.js:301 | read; walked 9 Oct up to the card |
| 4 | js/collab-ui.js:2450-2469, :2214-2244, :50 | read; the pickers seen 9 Oct, not tried |
| 5 | js/collab-ui.js:4867-4925 | read, not walked |
| 6 to 10 | js/spine-edit.js:1245-1341, :3241-3249; js/spine-words.js:81-95 | read, not walked; every quoted line is checked against the app's words by a 1386 test |
| 11 | js/collab-ui.js:1137, :1669, :2078, :2103 | read; the button seen 9 Oct, not tapped |
| computer | index.html:2262, styles.css:12329 | pictures at 1280, both looks |
| If | js/collab-ui.js:2556-2569, :2050 | the red line walked 9 Oct |
