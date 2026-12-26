# Add an effect or a filter, and adjust it

You'll be able to find an effect, set how strong it is, change the order, remove it, and add a ready-made filter.

1. Tap your clip, then open the **Effects** card. If another card is open, tap the ‹ at the top of the panel first.
2. At the top you will see three small switches. **Visual** is the one for effects.
3. Tap **+ Add Effect**.
4. Tap the magnifier at the top right and type **blur**. Tap the picture for **Gaussian Blur**. A number appears on it, and your video behind shows a preview. <!-- look computer instead: 4. Type **blur** in the search field at the top. Click the picture for **Gaussian Blur**. A number appears on it, and your video shows a preview. -->
5. Tap **Add 1 effect**. <!-- look computer instead: 5. Click **Add 1 effect**. -->
6. The **Gaussian Blur** row is already open, with its rulers showing. Drag **Radius** left to raise the blur, or tap its number and type one. (Tapping the row's name closes it. Tap again to reopen.)
7. Add a second effect the same way. Now each row has a small grip of dots at its left. Press it for a moment, then drag the row up or down to change the order.
8. To switch an effect off without losing it, tap the eye at the right of its row. If there is no eye, tap the row's name first to close it. To remove it, open the row and tap the bin at the right, or swipe the row left.
9. For a ready-made look, tap **Filters** at the top. Tap one or more pictures, then **Add 1 filter**. You are taken back to **Visual** with the filter already open. **Strength** starts at 100%. Drag its ruler right to fade the look toward 0%.
<!-- look phone: 10. To try an effect on your video before you add it, tap **+ Add Effect** again, then press and hold its picture. Let go to add it. To cancel, slide your finger clear of the picture and of the card at the bottom, and let go. -->
<!-- look computer: 10. To try an effect on your video before you pick it, click **+ Add Effect** again and point at its picture. Click it to pick it, or move the pointer away and nothing is picked. -->

On a computer: the same. Click the clip first. The panel is at the bottom left. Drag the grip to reorder, and click the bin to delete. <!-- look instead: On a computer: the same. Click the clip first. The panel is the column on the left. Drag the grip to reorder, and drag a row to the left to delete it. --> <!-- with the look off, measured 8 Dec at 1280: the panel at the bottom left, the grip at each row's left, the open row's bin in reach of a click (the point at its middle is the bin); under the look see the Verification table -->

Tip: A filter is a group of ordinary effects. Open it to retune any of them, or tap **+ Add effect to this filter**.

If it doesn't work: If nothing changes, that effect has nothing to work on in this clip. Pick another one.

### Verification (read against the code at a3e442aad, v18.90; a row that says walked or measured keeps its December day)

| Step | File:line | Confirmed |
|---|---|---|
| 1 Effects card | js/inspector.js:4868 | yes |
| 1 the way back at the top of the Effects page | js/inspector.js:10388 | yes |
| 2 Visual / Filters / Audio switches | js/inspector.js:6270 | yes |
| 3 + Add Effect | js/inspector.js:4350 | yes |
| 4 magnifier button, top right of the browser | index.html:2746 | yes |
| 4 search box | index.html:2748 | yes |
| 4 tapping a tile picks it (number badge) | js/fx-browser.js:1286-1291, :1012-1019 | yes |
| 4 Gaussian Blur exists | js/compositor.js:84 | yes |
| 5 Add 1 effect | js/fx-browser.js:1027 | yes |
| 6 row already open on add | js/fx-browser.js:673-674 | yes |
| 6 Radius is the first of its two rulers (Mix is the other) | js/compositor.js:85, :88 | yes |
| 6 ruler: drag LEFT to raise, with the look off and under it | js/inspector.js:1863, :2354 | yes |
| 6 a tap on the row closes it and opens it | js/inspector.js:3362 | yes |
| 7 grip of dots (only with 2+ effects) | js/inspector.js:3363 | yes |
| 7 the grip drags at once, the rest of the row after a press of 280 ms | js/inspector.js:3265-3266 | yes |
| 8 eye button on a closed row (under the look on an open one too) | js/inspector.js:3412-3414, :3399 | yes |
| 8 bin on an open row | js/inspector.js:3395-3397 | yes |
| 8 swipe left deletes | js/inspector.js:3230-3244 | yes |
| 9 Filters tile picks, Add 1 filter | js/inspector.js:4019-4040 | yes |
| 9 filter already open, back on Visual | js/inspector.js:3847-3848, :4038 | yes |
| 9 Strength is said in percent since #1346: 100% at first, 0% is none of the look | js/compositor.js:2587; js/fx-registry.js:894; js/inspector.js:2088 | yes |
| Tip: + Add effect to this filter | js/inspector.js:3524 | yes |
| 10 under the look on a phone only (#1291): a 360 ms hold plays it, a lift on its picture or its card adds it, anywhere else cancels | js/fx-browser.js:783, :931-938, :953-970 | yes |
| 10 under the look on a computer only (#1291): pointing 250 ms plays it, moving away puts the picks back, a click picks it (Q19 decided A, 8 Dec: a click picks, the bar adds) | js/fx-browser.js:783, :945-947, :978-983 | yes |
| 4 under the look on a computer (#1291): no magnifier, the search field always shown; a click on a picture picks it, its number on it, the picks previewed | tools/look/layout/effects.css:162-164; js/fx-browser.js:1286-1291 | yes |
| 5 under the look on a computer (#1291): the panel's bar says Add 1 effect and adds the picks | js/fx-browser.js:1023-1027, :1313 | yes |
| 10 only where its gesture works (#1291 round 3): the phone's up to 700 px where a finger can hold (any-pointer: coarse), the computer's from 701 px where something can point (any-hover: hover), neither anywhere else (a mouse at 390, a finger at 820 or 1280) | js/fx-browser.js:954 (a hold: never a mouse, never in B4r's panel), :979 (pointing: a mouse, in B4r's panel only); js/tutorials.js:126-140 lookSteps | yes |
| On a computer under the look (#1291 round 3): a click on the clip chooses it; the panel is the column on the left (x 13 to 352 at 1280, 13 to 287 at 900 and 720); the grip at each row's left, and a grip drag reorders; a row dragged 180 px left is deleted, open or closed | js/inspector.js:3265, :3230-3244 | walked 8 Dec at 1280, 900 and 720 in Dark with a real mouse |
| The bin left out of the computer's line: with Gaussian Blur open under the look at 1280, its head (the name on two lines, its tag, Hide, More) puts the bin 31 px past the row's edge, where a click misses it; at 900 Hide, More and the bin are cut | js/inspector.js:3395-3399 | measured 8 Dec; on main the bin fits at 1280, and at 900 More and the bin are cut there too |
| The box On a computer in the look's words on every device (r69, the logger's call): under the look a phone reads the look's computer too, the column on the left; the look off keeps today's words. The bin stays out of its words: from 1100 px r69's open head keeps Hide, More and the bin in its row, but at 720 and 900 they are still cut, so a row dragged to the left is what deletes at every computer width | js/tutorials.js:137 (look instead); tools/look/layout/effects.css (the open head from 1100 px) | measured 9 Dec at r69 in Dark: the box at 390 with a finger, the heads at 900, 1100, 1280 and 1440 |
