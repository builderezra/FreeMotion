# Add a camera and pan across your scene

You'll be able to move the whole scene as if a camera were filming it.

1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the row that says "Tap to add a layer".
2. Tap the **Elements** tab, then **Camera**. If you can't see it, swipe the tiles. This is a virtual camera inside your project, not your phone's camera.
3. A **Camera** layer appears and nothing changes yet. A project can only have one. Adding a second says "Scene already has a camera".
4. With the camera selected, open **Position / Scale**. **Move** (the button with the four arrows) should be lit. If it isn't, tap it once. (Tapping it while it's lit switches to the anchor point and hides the diamond. Tap it again to come back.)
5. Slide the timeline to the start. Tap the big diamond, next to the button with a curve on it. That is your first keyframe.
6. Slide later, tap the big diamond again, then tap the **X** number and type a clearly different number. Press Return.
7. Slide back to the start and quick-tap the time counter. The whole scene pans.
8. Open **Camera Options** for more. It has four tabs: **View**, **Focus**, **Fog** and **Motion**. On **Motion**, turn on **Motion blur** to smear the scene while the camera moves. The **?** beside the tab's name shows this page.

**Camera View**: Field of view is the lens. Wide (90° and up) pushes layers at different depths apart and gives a pan real parallax. Narrow (20°) flattens the scene almost to 2D. Distance moves the camera in and out. It is the camera's own Z the other way round (a Distance of 500 is a Z of -500), so to animate it, tap the small diamond on the **Z** box in Position / Scale. <!-- js/inspector.js:8850-8853: Distance reads and writes minus Z, and has no diamond of its own; was the paragraph under the tab's controls, js/inspector.js camPanel, until #1255 -->

**Focus Blur**: turn on **Focus blur** to soften layers by their depth. Focus distance is the Z that stays sharp. Depth of field is how far either side of it also stays sharp; past that the blur grows. <!-- was two paragraphs in the panel, on and off -->

**Fog**: turn on **Fog** to wash far layers towards a colour, for haze, dusk or underwater. A layer at the Near distance is untouched, at the Far distance it is the fog colour, and in between it fades across. <!-- was two paragraphs in the panel, on and off -->

**Motion Blur**: Shutter is how long the shutter stays open (0.5 is what film uses). Samples is how many slices are averaged: more is smoother and slower. It costs nothing while the camera is still. It only smears the camera's own moves: a layer's own movement is Motion Blur (Object), and movement made by an effect is Motion Blur (Footage). <!-- was the paragraph on the blur tab -->

On a computer: the same. Click an empty spot in the timeline first so the Add panel shows at the bottom left. <!-- not walked -->

Tip: Field of view, Distance, Focus blur and Fog only matter when layers sit at different depths. Give a layer a Z value in Position / Scale first.

If it doesn't work: If nothing moves, check the camera is the selected layer when you set the keyframes, not one of your clips.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 add row says Tap to add a layer | js/timeline.js:3075-3077 | yes |
| 1 a selected clip stands alone on a phone and hides the add row | js/timeline.js:4261 | yes |
| 2 Camera tile in Elements | js/addmenu.js:259 | yes |
| 2 with the look off the tiles are paged sideways; under it, on a phone, the groups stand one under another: swipe the tiles is true of both | js/addmenu.js:595-600 | yes |
| 2 a 2D camera the whole scene is viewed through | js/app.js:4380 | yes |
| 3 neutral by default | js/app.js:4381, :4385 | yes |
| 3 only one | js/app.js:4384 | yes |
| 4 camera cards: Position / Scale and Camera Options | js/inspector.js:6193 | read 23 Dec |
| 4 Camera Options label | js/inspector.js:4870 | read 23 Dec |
| 4, 5 Move first of the four modes; the big diamond next to the curve button; no edge named, since they stand in a column each side (look off), in one row at the foot (the look, a phone) or on top and at the foot (a computer) (#1386 (2)) | js/inspector.js:7641-7689, :8116-8132; tools/look/layout/inspector.css:590-606, :661-677 | read 23 Dec, not walked |
| 6 X number box | js/inspector.js:7726 | read 23 Dec |
| 6 typing at a later time adds a keyframe | js/scene.js:662 | read 23 Dec |
| 8 the four tabs, in this order: View, Focus, Fog, Motion under their icons (#1386 (10)); each page's heading, and the tab's full name, is Camera View, Focus Blur, Fog, Motion Blur | js/inspector.js CAM_TABS :8746-8756, :8805-8813 | read 23 Dec, not walked |
| 8 the Motion blur switch (a tick with the look off) | js/inspector.js:8822 | read 23 Dec |
| 8 smears when the CAMERA moves | js/inspector.js:8750-8754 | read 23 Dec |
| Tip: FOV and Distance need depth | js/inspector.js:8837-8845, :8867 | read 23 Dec |
| Tip: Field of view / Distance rows | js/inspector.js:8848-8853 | read 23 Dec |
| 4 Move pressed while lit switches to anchor and hides the diamond | js/inspector.js:8125-8130, :7685 | read 23 Dec |
| 8 the ? beside the tab's name shows this lesson in the panel | js/inspector.js camHelp, camPanel | added 24 Nov for #1255 |
| Tip: Focus blur and Fog need depth too (the panel's own lines said so until #1255) | js/inspector.js camPanel (Focus: flatSceneWarning; Fog: Near and Far distance act on Z) | added 25 Nov |
| Camera View / Focus Blur / Fog / Motion Blur paragraphs: what the panel's own six paragraphs said until #1255 | js/inspector.js camPanel (CAM_TABS' labels; the Focus blur, Fog and Motion blur ticks; Shutter, Samples) | moved here 24 Nov |
