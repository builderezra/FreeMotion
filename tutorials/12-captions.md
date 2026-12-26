# Add captions and time them to speech

You'll be able to add timed words to your video, one caption at a time.

1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the row that says "Tap to add a layer" (in an empty project, "Tap here to start creating"). <!-- look instead: 1. If you see a single timeline row with an edit panel under it, tap the back arrow at the top left **once** to deselect. (With nothing selected it goes Home.) Then tap the **+** row at the top of the timeline. -->
2. Tap the **Elements** tab, then **Captions**. If you can't see it, swipe the tiles.
3. A caption layer spans the whole project. The text editor opens on the first caption with its words selected. Type yours.
4. Under the bar at the top is a small strip: **‹**, a count like **Cue 1 / 2**, **›** and **+**. Tap **›** to reach the next caption and type it. Tap **+** to add a new caption after this one. <!-- look instead: 4. The box you type in says which caption it is, such as **Cue 1 / 2**. Tap the arrow at its right to reach the next caption and type it. Tap **+** to add a new caption after this one. -->
5. Tap the tick at the far right of the bar. <!-- look instead: 5. Tap the tick, at the right end of the row of buttons. -->
6. To retime, select the caption layer and open its **Captions** card. Each caption shows its words, when it starts and when it ends in seconds (two numbers you can type), a grip with a two-way arrow, and **✕** to delete it. Drag the grip to make the caption longer or shorter. <!-- look instead: 6. To retime, select the caption layer and open its **Captions** card. Each caption shows its words, and **✕** to delete it. Under them are when it starts and when it ends in seconds (two numbers you can type), with a coloured bar between them. Drag the handle at the bar's right end to make the caption longer or shorter. -->
7. **+ Add cue at playhead**, under the list, adds a caption where the playhead is.
8. **Caption background** starts on. It puts a box behind the words. To turn it off, open **Customise Text**, tap **Aa** and scroll down past the captions. <!-- look instead: 8. **Caption background** starts on. It puts a box behind the words. To turn it off, open **Customise Text**, tap **Aa**, then **Captions**, and scroll down past the captions. -->

On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. The caption editor opens in its place, with your captions listed under the box you type in. <!-- not walked --> <!-- look instead: On a computer: click an empty spot in the timeline so nothing is selected. The Add panel is at the bottom left. The caption editor opens as a card on the left, with your captions listed under the box you type in and **Caption background** at the end of the list, so there is no need for **Aa**. -->

Tip: **Detect speech**, at the top of that captions list, finds where someone talks and replaces your captions with new ones timed to the speech, all on your device. Use it **before** you type: it doesn't write the words for you, and words that don't line up with speech are dropped. If you lose words, tap undo straight away.

If it doesn't work: Detect speech is greyed out until the project has a video or audio clip to listen to.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 add row says Tap to add a layer | js/timeline.js:3075-3077 | yes |
| 1 solo row hides the add row | js/timeline.js:4261 | yes |
| 2 Captions tile in Elements | js/addmenu.js:186 | yes |
| 2 tiles are paged (swipe); under the look on a phone the groups stand one under another | js/addmenu.js:595-600 | yes |
| 3 caption layer spans the project and opens the editor on the first caption | js/app.js:4405-4431 | yes |
| 3 editor opens with the words selected | js/app.js:4430 | yes |
| 4 cue strip: previous / next / new cue; under the look the same three beside the box | js/text-edit.js:1516-1542; :1021-1036 | yes |
| 4 count label, inside the box under the look | js/text-edit.js:1025-1034 | yes |
| 6 the Captions card lists the captions, and so does Aa | js/inspector.js:9155-9165; :8694-8697 | yes |
| 6 start and end boxes (Start (s) and End (s) are their tooltips only) | js/captions.js:470-486 | yes |
| 6 drag to lengthen or shorten (moves the end) | js/captions.js:505-545 | yes |
| 6 delete | js/captions.js:554-563 | yes |
| 7 + Add cue at playhead | js/captions.js:570-586 | yes |
| 8 Caption background is in Aa, under the list, and not on the Captions card | js/inspector.js:8698, :9155-9182 | yes |
| Tip: Detect speech lays down EMPTY cues, and carries over the words that overlap one | js/captions.js:342-405 | yes |
| If: disabled without a clip | js/captions.js:631 | yes |
| PC: the caption editor takes the Add panel's place; under the look the clip card's, with Caption background under the list | js/text-edit.js:632-654; :1180-1193, :1564 | yes |
| 8 Caption background starts on | js/app.js:4413 | yes |
| Tip: Detect speech rebuilds the caption list | js/captions.js:397-403 | yes |
| 4 strip reads Cue 1 / 2 | js/text-edit.js:206-212 | yes |
