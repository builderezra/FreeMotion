# Add a glow and a shadow

You'll be able to make a clip glow and cast a shadow.

Before you start: shrink your clip so there is empty space around it. With the clip selected, pinch it smaller on the preview (on a computer, drag a corner of its box), or use the **Position / Scale** card. On a clip that fills the screen the shadow can't be seen, and **Glow past the edges** changes nothing. <!-- js/canvas-edit.js:299 the pinch, :1201 a corner; js/inspector.js:4843 "Position / Scale" -->

1. Tap the clip and open the **Effects** card. If another card is open, tap the ‹ at the top first. <!-- js/inspector.js:4843-4850 the cards; :34-56 the arrow at the top of a card's page -->
2. Tap **+ Add Effect**. <!-- js/inspector.js:4350 -->
3. Tap the magnifier, type **Highlight Bloom**, and tap the picture with that name. It comes first; the ones after it only share the words. <!-- index.html:2746-2748; FM.searchRank, the best find first (#1384, 8): Dreamy Bloom and Lens Blur after it, a setting of theirs has the words. From 701 px under the look there is no magnifier, the field is always there: tools/look/layout/effects.css:159-161 --> <!-- look computer instead: 3. Type **Highlight Bloom** in the search field at the top, and click the picture with that name. It comes first; the ones after it only share the words. -->
4. Clear the search box (it still says Highlight Bloom), type **Drop Shadow**, and tap its picture too. <!-- index.html:2748; js/compositor.js:1025-1034 -->
5. Tap **Add 2 effects**. <!-- js/fx-browser.js:1027 -->
6. Tap **Highlight Bloom** in the list. It opens and the Drop Shadow row closes (one row is open at a time). <!-- js/inspector.js:3355-3356 -->
7. Swipe the panel up until you can see **Threshold softness** (the panel is short and scrolls). Drag its ruler left to raise it, or tap the number and type 60. The glow edges blend in. <!-- js/compositor.js:683; js/inspector.js:1863 "drag LEFT to raise the value"; :924 typeInBox -->
8. Keep scrolling to **Glow past the edges** and tap **On**. Bright parts at the clip's edge now glow out into the empty space around it. Drag **Radius** left for a bigger halo. <!-- js/compositor.js:673-689 -->
9. Tap the **Drop Shadow** row to open it (Highlight Bloom closes). Scroll to the bottom. The shadow starts black, so on a black background you can't see it. Tap the colour next to **Shadow**; your device's own colour picker opens; pick a light colour. Drag **Softness** left for a bigger, blurrier shadow, and **Spread** left toward 100% for a solid, hard edge. <!-- js/compositor.js:1025-1034 black to start with, its colour row last; js/inspector.js:1038 an ordinary colour field, so the device draws the picker; :1863 -->
10. Tap **On** next to **Shadow only** to hide the clip and keep only its shadow. <!-- js/compositor.js:1025-1034 -->

On a computer: the same steps, with a click for a tap. The panel is on the left, and the mouse wheel scrolls it. <!-- with the look off at the bottom left, under the look the full height of the window. Under the look the wheel over a ruler changes its value, unless the panel is already scrolling: js/inspector.js:2424-2445 --> <!-- not walked --> <!-- look instead: On a computer: the same steps, with a click for a tap. The panel is on the left, and the mouse wheel scrolls it while you point at a name. Over a ruler, the wheel changes the number. -->

Tip: Highlight Bloom only lights areas brighter than its **Threshold**. Drag it right to lower it and glow more. <!-- js/compositor.js:673-689 -->

If it doesn't work: If you can't see the shadow, check two things. The clip must not fill the screen, and the **Shadow** colour must be different from the background (both start black). <!-- js/compositor.js:1025-1034 -->
