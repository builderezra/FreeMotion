# Add an effect in Simple

You'll be able to put an effect over the whole video, set how strong it is, change it and take it away, and put one on a title.

Before you start: a project in Simple with a clip in it (see the lessons **Switch to Simple and back** and **Make a first video**).

1. With nothing selected, slide the bottom row sideways and tap **Effects**. A row of small pictures takes its place, one for each effect, with its name under it. <!-- js/simple-tools.js:616, :2123-2153 fxFill; under the look the names of the kinds stand over the pictures, :2157-2171 fxChips --> <!-- look instead: 1. With nothing selected, slide the bottom row sideways and tap **Effects**. A row of small pictures takes its place, one for each effect, with its name under it. The words over the pictures, such as **Colouring** and **Blur**, jump to that kind. -->
2. Slide along the pictures and tap **Sepia**. Your clips change, and a bar called Sepia appears above them, as long as the video. Titles and things on top stay as they are. The bar is selected, so its tools are showing. <!-- js/spine-edit.js:4086 segmentEffects, :4179-4198 planAddEffect; js/compositor.js:96 -->
3. To make it weaker, tap **Strength** and drag the slider: 100% is all of the effect, 0% is none of it. <!-- js/simple-tools.js:2117, :2247-2269 strengthRow -->
4. Tap the **‹** at the left end of the row to go back to the effect's tools. <!-- js/simple-tools.js:1268 backTool -->
5. To try another, tap **Change effect** and tap a different picture. The row stays open, so you can try several; tap the **‹** when you have the one you want. <!-- js/simple-tools.js:2116, :2140 -->
6. To take it away, tap **Delete**, the last of its tools. If that was a mistake, tap the undo arrow, right of the counter. <!-- js/simple-tools.js:2114-2121 segmentTray; index.html:2499 -->
7. To put an effect on one title, or on a photo or video that sits on top, tap that item, then **Add effect**. Pick one, such as **Shake**: it goes on that item alone and moves with it. <!-- js/simple-tools.js:742, :2280-2304 itemFxFill; js/spine-edit.js:4270-4293 itemEffects, :4295 planItemEffect -->

On a computer: the tools are in a row at the foot of the panel at the bottom left. Turn the mouse wheel over the row to slide it. <!-- js/simple-tools.js:296-305; seen in a picture of the Effects row at 1280 -->

Tip: For a filter, or to set the brightness, the colours or a **Vignette** yourself, use **Look** in the bottom row. It covers the whole video too. <!-- js/simple-tools.js:614; js/spine-words.js:316-322. There is no Vignette on the Effects row -->

If it doesn't work: A clip in the clip row has no **Add effect**: its own are **Motion blur** and **Smooth skin**, further along its tools. An effect's own settings, such as its speed or its colour, are in the Full editor: tap **Open in Full** in the effect's tools. To take an effect off a title, tap the undo arrow straight after you add it, or switch to the Full editor. <!-- js/simple-tools.js:712, :739-742, :2119. No Simple tool takes one off an item again -->

## Verification
| step | file:line (read at a3e442aad, v18.90) | how |
|---|---|---|
| 1 | js/simple-tools.js:616, :2123-2171 | seen in a picture of the row at 1280; read |
| 2 | js/spine-edit.js:4086, :4179-4198 | read, not walked |
| 3, 4, 5 | js/simple-tools.js:2114-2153, :2247-2269, :1268 | read, not walked |
| 6 | js/simple-tools.js:2120 | read, not walked |
| 7 | js/simple-tools.js:2280-2304; js/spine-edit.js:4270-4295 | read, not walked |
| Tip | js/simple-tools.js:614; js/spine-words.js:316-322 | read |
| If it doesn't work | js/simple-tools.js:712, :739-742, :2119 | read |
