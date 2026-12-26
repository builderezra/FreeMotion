# Speed a clip up or slow it down

You'll be able to make a video clip play faster or slower, and see its new length on the timeline.

1. Tap your video clip to select it.
2. Open the **Speed** card (the half-dial with a needle). If another card is open, tap the ‹ at the top first. <!-- js/inspector.js:4844; the way back :10366 and its like on every page -->
3. Find the ruler called **Speed %**. It starts at 100, which is normal speed, and goes from 1 to 100000. <!-- js/inspector.js:9062; the range js/scene.js:43 --> <!-- look instead: 3. Find the dial. Its needle points at 1×, which is normal speed, and its number reads 100%. It goes from 0.01× (1%) to 1000× (100000%). -->
4. Tap the number and type **200**, then press Return or tap away. The clip plays twice as fast, and its bar on the timeline gets half as long. You can also drag the ruler left to raise the speed. <!-- js/inspector.js:986, :1863, :9034-9044, :1187-1214. Under the look the dial's box keeps the old number when he taps it (js/inspector.js:236 has no typeInBox, as the ruler's box has at :993), so the look's words tell him to clear it --> <!-- look instead: 4. Tap the number, clear it and type **200**, then press Return or tap away. The clip plays twice as fast, and its bar on the timeline gets half as long. You can also drag the needle round the dial: right is faster, left is slower. -->
5. Change it to **50** to go the other way. The clip plays at half speed, and its bar grows to twice its original length (four times what it was at 200).
6. Look at the bar: a small 0.5× after the clip's name says how fast it plays. Tap the time counter once to watch it. Don't hold it: that turns looping on. <!-- the badge js/timeline.js:2337-2355: not drawn at 100, and a bar too short for both keeps the name (styles.css:3392) -->
7. For smoother slow motion, turn on **Smooth slow-motion (frame blend)**. Scroll the panel down if you can't see it.
8. To play the clip backwards, turn on **Reverse (video + audio)**.

On a computer: the same steps. Click the clip first, and its panel opens on the left. Press Space to play. <!-- look instead: On a computer: the same steps. Click the clip first, and its panel opens on the left. You can also turn the mouse wheel over the dial. Press Space to play. --> <!-- seen in pictures at 1280, not walked -->

Tip: To change the speed part of the way through a clip, put the playhead where the change begins and tap the diamond at the left of the **Speed** panel. Move the playhead, then type a new speed. That adds a second diamond, and the speed changes between the two. While the speed has diamonds, the clip's length stays fixed, and its bar says ramp. To take a diamond off, put the playhead on it and tap the diamond in the panel again. <!-- js/inspector.js:8941-8949, :9037; the word ramp js/timeline.js:2352 --> <!-- look instead: Tip: To change the speed part of the way through a clip, put the playhead where the change begins and tap the diamond at the top right of the **Speed** page. Move the playhead, then type a new speed. That adds a second diamond, and the speed changes between the two. While the speed has diamonds, the clip's length stays fixed, and its bar says ramp. To take a diamond off, put the playhead on it and tap the diamond on the page again. -->

Tip: The button with a curve on it, next to that diamond, shapes how one speed turns into the next: suddenly, gently or with a bounce. The curves are the same as in the lesson **Make a move speed up, slow down or bounce**. <!-- js/inspector.js:8946-8947, :10364-10371: the same editor, on the speed -->

Tip: To make a clip last until an exact moment, put the playhead there and tap the second of the two buttons above the ruler. The speed is worked out for you. The first one keeps the clip's end where it is, and makes the clip start at the playhead. <!-- js/inspector.js:9023-9030, spdSolve :8967 --> <!-- look instead: Tip: To make a clip last until an exact moment, put the playhead there and tap **End at playhead**. The speed is worked out for you. **Start at playhead** keeps the clip's end where it is, and makes the clip start at the playhead. -->

If it doesn't work: The number is in percent. Typing 2 means 2%, which is almost frozen. Type 200 for twice as fast. <!-- look instead: If it doesn't work: The number is in percent, and the marks round the dial are times normal speed, so 1× is 100%. Typing 2 means 2%, which is almost frozen. Type 200 for twice as fast. -->

### Verification (checked against the code at a3e442aad, v18.90; nothing here was walked)

| Step | File:line | Confirmed |
|---|---|---|
| 1-2 the Speed card, on every kind of layer | js/inspector.js:4844, :6311-6320 | yes, picture (its half-dial with a needle, both looks) |
| 2 the way back at the top of a page | js/inspector.js:10366 | yes |
| 3 look off: the ruler Speed %, 100 at first, 1 to 100000 | js/inspector.js:9033, :9062; js/scene.js:43 | yes |
| 3 under the look, at every width: the dial, its needle at 1× and its number 100 with a % beside it, 0.01× to 1000× | js/inspector.js:204-279, :9047, :9061 | yes, pictures at 390 and 1280 |
| 4 tap the number and type: the ruler's box selects the old number at a tap, the dial's does not, so it is cleared first | js/inspector.js:924-933, :993 (the ruler); :236, :273-275 (the dial) | yes |
| 4 the ruler: drag left to raise; the dial: the needle follows the finger, right is faster | js/inspector.js:1863; :254-264 | yes |
| 4-5 the clip's length follows its speed, about its start | js/inspector.js:9039, :1187-1214 | yes |
| 5 twice the ORIGINAL length: the footage it holds stays the same | js/inspector.js:1189-1191 | yes |
| 6 the speed after the clip's name, 0.5× or a small curve and ramp; none at 100 | js/timeline.js:2337-2355 | yes |
| 6 a tap on the time counter plays, a hold loops | js/app.js:8457-8498 | yes |
| 7 frame blend, video only | js/inspector.js:9069-9075 | yes |
| 8 Reverse, video only | js/inspector.js:9076-9084 | yes |
| On a computer: the panel on the left | tools/look/layout/inspector.css; pictures of today's card at 1280 and of the next layout's, whose Speed page is a small card at the bottom left | yes, pictures |
| On a computer: the wheel over the dial, a twentieth of a tenfold step a notch, up is faster | js/inspector.js:265-266 | yes |
| Tip: a speed keyframe, and a typed speed writing the next one | js/inspector.js:8941-8945, :9037 | yes |
| Tip: where the diamond stands: a rail at the left of the panel with the look off, the right end of the title row under it | js/inspector.js:8939-8949, :9052-9060 | yes, pictures |
| Tip: the length stays fixed while the speed has diamonds | js/inspector.js:9036-9040, :9063 | yes |
| Tip: the curve button, the same graph as a move's | js/inspector.js:8946-8947, :10364-10371 | yes |
| Tip: End at playhead and Start at playhead, refused on a clip with a ramp | js/inspector.js:8967-9029 | yes |
| If: percent, not times | js/inspector.js:9034-9035 | yes |
