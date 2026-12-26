# Save a reusable element and drop it into any project

You'll be able to save a title or logo once and add it to any project.

1. Make a project that holds only the thing you want to reuse, such as your title. Go Home with the back arrow at the top left (the first tap only deselects a clip).
2. On the **Projects** tab, tap that project's three dots and choose **Save as element…**. Name it and tap **Save**.
3. Open the project you want to add it to. Tap the add row, then the **Elements** tab.
4. Tap the one called **Custom elements** (three small squares and a plus). If you can't see it, swipe the tiles. A browser opens with a search box. Tap your element. A message says **Inserted** and its name.
5. Your element arrives as new layers on top, starting where the playhead is (slide the timeline to the right spot before step 3). Move, resize or restyle them like any layer.
6. To change the saved element itself, go Home and open the **Elements** tab. Tap the element. A message says **Editing** and its name. Your changes save back when you go Home. Projects you already added it to keep their own copy.
7. To delete one, press and hold it in the browser from step 4, or open its three dots on Home and choose **Delete element…**.

On a computer: the same. The back arrow is at the left end of the row with the time counter, and goes straight to Home. Right-click an element in the browser to delete it. <!-- not walked --> <!-- look instead: On a computer: the same. The back arrow is at the left end of the row with the time counter, and goes straight to Home. There, on a wide window, the panel beside the list is about the chosen element, the first one to begin with. It has **Edit element** and **Add to the open project** (only a plus unless the window is very wide). Click another element to choose it. A click on the chosen one opens it to edit. Right-click an element in the browser from step 4 to delete it. -->

Tip: On the **Elements** tab on Home, the three dots also offer **Add to the open project**.

If it doesn't work: If the browser says **No elements yet**, you haven't saved one. Do steps 1 and 2 first.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 phone back arrow: the clip first, then Home | js/mobile.js:863-872 | yes |
| 2 Save as element… in a project's menu, its name box and Save | js/home.js:1919-1920 | yes |
| 3 Elements tab in the Add menu | js/addmenu.js:248 | yes |
| 4 Custom elements: three squares and a plus; the last of its group | js/addmenu.js:313-328, :596 | yes |
| 4 it opens the elements browser | js/addmenu.js:329-332 | yes |
| 4 the search box | js/elements-browser.js:145-149 | yes |
| 4 a tap puts it in; the Inserted message | js/elements-browser.js:30-36, :56 | yes |
| 5 it lands on top, at the playhead, as copies of its own | js/storage.js:5607-5626 | yes |
| 6 a tap on the Elements tab edits; the Editing message | js/home.js:2694-2704, :2725 | yes |
| 7 press and hold deletes | js/elements-browser.js:59-66 | yes |
| 7 right-click deletes | js/elements-browser.js:64 | yes |
| 7 Delete element… | js/home.js:2671 | yes |
| Tip: Add to the open project | js/home.js:2660 | yes |
| If: No elements yet | js/elements-browser.js:89 | yes |
| PC back arrow | js/app.js:8635-8639 | yes |
| PC, under the look: from 1100 px a click chooses an element, and the panel beside the list shows its two buttons | js/home.js:1596, :1607-1615, :1715, :2725 | read 23 Dec, not walked |
