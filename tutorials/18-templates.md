# Start from a template, and save your own

You'll be able to begin a new project from a ready-made one, and turn your own project into a template.

1. On Home, tap the **Templates** tab, the second one along. On a fresh install it is empty (it says **No templates yet**), so do step 5 first to save a template of your own.
2. On a template, tap the small three-dots button and choose **New project from template**.
3. A screen called **Insert your Media** opens. Tap a slot, then choose **Replace Media** for a photo or video, or type under **Your words** for a title.
4. Tap **Done**. Your new project opens.
5. To save your own: tap the **Projects** tab, tap the project's three dots and choose **Save as template…**. Type a name and tap **Save**.
6. To drop a template into a project you are already editing, tap the add row, open the **Template** tab and tap the template.
7. To get rid of one, open its three dots, choose **Delete template…** and tap **Delete**.

On a computer: the same. Click instead of tap. <!-- not walked --> <!-- look instead: On a computer: the same, with a click for a tap. On a wide window, the panel beside the list is about the chosen template, the first one to begin with. It has **New project from template** and **Edit template** (only a pencil unless the window is very wide). Click another template to choose it. A click on the chosen one opens it to edit. -->

Tip: **Save template file…** in the same menu makes a file you can send to anyone.

If it doesn't work: If you tapped the template itself, a message says **Editing "name"**. That is the template, not a new project, and anything you change is saved into the template when you go Home. If you changed something, tap undo until it's back how it was. Then go Home with the back arrow (on a phone the first tap only deselects a clip), and use the three dots and **New project from template**.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 Templates tab, the second one | index.html:2668-2669 | yes |
| 1 No templates yet | js/home.js:3461 | yes |
| 2 the three-dots button; New project from template | js/home.js:2548-2552 | yes |
| 2 where the three dots stand: at the card's right with the look off, beside the name under it | tools/look/layout/home-library.css:45 | yes |
| 3 Insert your Media | js/template-fill.js:192 | yes |
| 3 the slots under the picture | js/template-fill.js:213 | yes |
| 3 Replace Media | js/template-fill.js:261 | yes |
| 3 Your words | js/template-fill.js:218 | yes |
| 4 Done | js/template-fill.js:193 | yes |
| 5 Save as template… in a project's menu, its name box and Save | js/home.js:1912 | yes |
| 6 Template tab in the Add menu | js/addmenu.js:517 | yes |
| 6 a tap on a template puts it in | js/addmenu.js:549 | yes |
| 7 Delete template…, then Delete | js/home.js:2564 | yes |
| Tip: Save template file… | js/home.js:2556 | yes |
| If: the Editing message, and going Home writes back | js/home.js:2577-2588 | yes |
| If: the back arrow: a clip first on a phone, straight Home on a computer | js/mobile.js:863-872; js/app.js:8635-8639 | yes |
| PC, under the look: from 1100 px a click chooses a template, and the panel beside the list shows its two buttons | js/home.js:1596, :1607-1615, :1714, :2633 | read 23 Dec, not walked |
