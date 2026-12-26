# Your projects: find, rename, copy, delete, undo

You'll be able to manage your projects on Home, and undo or redo while you edit.

1. Your projects are saved on this device automatically as you work. On Home, tap the **Projects** tab. Each project shows a picture and its name. Tap one to open it.
2. At the right of a project, tap the small three-dots button. A menu opens.
3. Tap **Rename…**, type the new name, and tap **Rename**.
4. Open the menu again and tap **Duplicate** to make a copy. It appears at the top of the list, with "copy" added to its name.
5. To practise deleting, open the menu on the **copy** and tap **Delete…**. A box asks you to confirm and says "This cannot be undone." Tap **Delete** to remove it for good.
6. To act on several at once, tap **Select…** in the menu and tick the projects you want. Then tap **Duplicate** or **Delete**.
7. To get back to Home from a project, tap the back arrow at the top left. If a clip is selected, the first tap only closes its options, so tap again.
8. While editing, look at the right half of the row with the time counter. There are two curved arrows side by side. The left one undoes your last change. The right one redoes it.

On a computer: the back arrow, at the left end of the row with the time counter, goes straight to Home. Undo is **Ctrl+Z** (**Cmd+Z** on a Mac). Redo is **Ctrl+Shift+Z** (**Cmd+Shift+Z**). <!-- not walked --> <!-- look instead: On a computer: the same, with a click for a tap. On a wide window, the panel beside the list shows the project you have open, with **Continue editing**, **Duplicate** and **Export** (unless the window is very wide, the last two show only their pictures: rest the mouse on one for its name). The back arrow, at the left end of the row with the time counter, goes straight to Home. Undo is **Ctrl+Z** (**Cmd+Z** on a Mac). Redo is **Ctrl+Shift+Z** (**Cmd+Shift+Z**). -->

Tip: Duplicate a project before you try something risky. Delete cannot be undone, but undo does work inside a project.

If it doesn't work: Undo remembers about the last 120 changes. A project you have deleted from Home cannot be brought back.

### Verification (checked against the code at a3e442aad, v18.90)

| Step | File:line | Confirmed |
|---|---|---|
| 1 autosave | js/storage.js:1 | yes |
| 1 Projects tab | index.html:2668 | yes |
| 1 a project is a card with the look off and a quiet row under it: either way its picture and its name | js/home.js:1771-1813 | yes |
| 1 a tap or a click opens it | js/home.js:1988 | yes |
| 2 the three-dots button, 'Project actions' | js/home.js:1814-1825 | yes |
| 3 Rename… / Rename project / Rename | js/home.js:1829 | yes |
| 4 Duplicate, and the list goes to the copy | js/home.js:1855-1868, :2002 | yes |
| 4 name + ' copy' | js/storage.js:4296, :4327 | yes |
| 5 Delete…, 'This cannot be undone.', Delete | js/home.js:1959-1968 | yes |
| 6 Select…, then Duplicate or Delete | js/home.js:1925, :2256-2347 | yes |
| 7 phone back arrow: the clip first, then a group, then Home | js/mobile.js:863-872 | yes |
| 7 computer back arrow: out of a group, else Home | js/app.js:8635-8639 | yes |
| 8 undo, then redo at its right | index.html:2499-2500; js/app.js:8949-8950 | yes |
| PC keys: Ctrl/Cmd+Z, +Shift redo | js/app.js:11294 | yes |
| PC, under the look: the panel beside the list from 1100 px: the project open in this tab, or the first in the list | js/home.js:1596, :1673-1699 | read 23 Dec, not walked |
| If: 120 steps | js/history.js:401 | yes |
