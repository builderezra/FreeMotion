# Edit a project together with a friend

You'll be able to share a project live, so a friend can edit it with you on their own phone.

1. Open your project. Tap the gear at the top right (next to the up-arrow), then **Friends**. <!-- the gear opens with all four closed, every time: Canvas, Editor, Friends, App settings. On a phone in the new look they are a short menu under the gear and Friends opens its page where the timeline was; everywhere else they are bars, and a tap anywhere on the Friends one opens it. js/app.js:10874, :10951-11088, :10625. Seen in pictures of all three -->
2. Tap **Start sharing**. The first time, a box asks **What should others see?** Type your name, pick a colour and tap **Continue**. If you can't see **Start sharing**, turn on the **Work with friends** switch at the foot first. <!-- js/collab-ui.js:1493, :212-279. Turned off, the block has no Start sharing and the switch stands at its foot: :1519-1541, :1577 -->
3. Send your friend the link. Tap **Copy link** and paste it into a message to them. On most phones **Share…** is next to it, and **QR** shows a code they scan with their phone's camera app. There is a short code too. The QR code and the short code are blurred until you tap them. <!-- js/collab-ui.js:2590-2637; the blur :2667-2690 -->
4. Your friend opens the link, and a sheet called **Join a friend's project** comes up. They tap **Join**. The first time, they give a name and a colour too. If they had turned Work with friends off, it first asks them to turn it back on (they tap **Turn on**). On an iPhone a card comes before all this: they tap **Join now**, or follow its steps to open the link in the FreeMotion app. <!-- js/collab-ui.js:5801-5829, the sheet :3934 and :4039, Turn on :5907, the iPhone's card :5839-5888. Not walked: it needs a second device on a real network -->
5. A card says your friend wants to join. Tap **Let in**. Answer within 2 minutes, or it turns them away and they have to try again. <!-- js/collab-ui.js:4867-4925. Not walked: it needs a second device on a real network -->
6. Start editing together. You are both in the same project, and each of you sees what the other changes.
7. When you are done, tap the red **LIVE** at the top left of the video, then **Stop sharing** at the foot. A box asks you to confirm: tap **Stop sharing** again. <!-- LIVE is the Friends door: js/collab-ui.js:1137, :1669. Stop sharing :2078, its question :2103 -->

From Home: tap the three dots on a project, then **Share live…**. The project opens with **Start sharing** ready to tap. <!-- js/home.js:1879-1884 --> <!-- look instead: From Home: tap the three dots on a project, then **Share live…**. The project opens with a card that holds the same three steps: **Tap Start sharing**, **Send your friend the link** and **Start editing together**. -->

No link? Your friend can type the short code instead (it stops working 30 minutes after you close **Friends**). On Home they tap the round profile button at the top (a person, or their initials or photo once they have a profile), then **Join a friend's project…**, type the code and tap **Join**. <!-- index.html:2652 #hm-profile-btn; its menu js/home.js:4131-4153. Seen in a picture, not walked -->

On a computer: the gear is above the timeline, beside the Export arrow, on its left. Click it, then click **Friends** to open it. There is no red **LIVE** on a computer: to stop sharing, open **Friends** again, or click your friend's initials at the top left of the video. <!-- index.html:2262 #btn-settings; LIVE is hidden above 700 px, styles.css:12329; the initials js/collab-presence.js:1150-1200, styles.css:12086, :12135. Seen in pictures at 1280 -->

Tip: Nothing is shared until you tap **Start sharing**. To keep Work with friends out of the way altogether, turn off its switch, at the foot of **Friends** or in Settings.

Note: Everyone who joins sees the whole project, its notes and reminders included, whatever they join as. Up to 12 people can be in a project shared from a computer and 6 from a phone, counting you. **Most people at once**, in Sharing settings, sets a smaller number: a computer starts at 8. <!-- js/collab-core.js:223, js/collab-ui.js:2880, :2994, :2326 -->

Note: **New people join as** sets what they can do: an **Editor** can change anything, a **Commenter** can leave notes, and a **Viewer** can only watch. To change it for one person, tap the role beside their name. <!-- js/collab-ui.js:50, :2214, :581 -->

Note: A friend who types the short code always has to be let in by you. With the link you choose, under **When someone uses the link**: **Ask me first** or **Let them in**. <!-- js/collab-ui.js:2450-2469 -->

Note: On a phone, keep FreeMotion open while you share: sharing pauses when your screen locks. <!-- was a standing line of a phone's Share panel until #1255 -->

Note: While you share, the gear at the foot of **Friends** opens Sharing settings. Under **You**, **Change…** sets the name and colour the others see. **Editors can invite others** lets an Editor see the link and pass it on: with the link on **Ask me first** you still let each person in, and on **Let them in** whoever they give it to gets straight in. A link they already copied works until you reset it. With **Viewers and commenters can export** off, their FreeMotion won't export the project or keep a copy when they leave; their device needs the clips to play it, so it can't stop a screen recording. <!-- js/collab-ui.js:2072 the gear, :2279-2322 -->

Note: In Sharing settings, **Show others’ pointers** shows their mouse pointer and their taps, in their colour, and **Show others’ selections** an outline in their colour around the layers they have selected. **Swap codes only** uses no online helpers: links and short codes stop working, and you swap codes with each person instead. <!-- js/collab-ui.js:2348-2357 -->

Note: In a project a friend shared with you, **Watch along** on someone's row in **Friends** makes your screen follow theirs: where they are in the video, and what they play. Tap it again to stop. <!-- js/collab-ui.js:3620, :3661-3706 -->

If it doesn't work: If the link won't connect, tap **Link not working? Swap codes instead** and follow the two steps it shows: you copy a swap code to them, and they copy one back. A friend who was sent something taps **Got an invite? Join with what your friend sent** and pastes the link or swap code, or types the short code. If one of you has an older FreeMotion, a line says whose: that one updates, then you try again.

### Verification (read against the code at a3e442aad, v18.90; the pictures named were opened, nothing was walked)

| Step | File:line | Confirmed |
|---|---|---|
| 1 the gear on a phone, beside the up-arrow | index.html:2323 #m-settings | yes, picture |
| 1 the gear opens all closed, and Friends is one of its four | js/app.js:10874, :10757; index.html:3081-3089 | yes, pictures (new look on a phone, Simple on a phone) |
| 1 on a phone in the new look: a menu, then the Friends page | js/app.js:10951-11088, tools/look/layout/cog.css | yes, pictures |
| 1 a tap anywhere on the Friends bar opens it | js/app.js:10625 | yes |
| 2 Start sharing | js/collab-ui.js:1493 | yes |
| 2 What should others see? / Continue | js/collab-ui.js:220, :254 | yes |
| 2 turned off: no Start sharing, the switch at the foot | js/collab-ui.js:1519-1541, :1577; on unless turned off js/settings.js:62 | yes |
| 3 Copy link, Share…, QR, the short code | js/collab-ui.js:2603, :2609, :2613, :2618 | yes |
| 3 the QR code and the short code blurred until tapped | js/collab-ui.js:2667-2690 | yes |
| 4 the sheet Join a friend's project, the link in it, waiting for Join | js/collab-ui.js:3934-4024, :5801-5829 | read, not walked |
| 4 a name and a colour the first time: in the sheet in the new look, in a box before it otherwise | js/collab-ui.js:4069-4120, :5825 | read; picture of the new look's sheet |
| 4 Turn on, for a friend who turned it off | js/collab-ui.js:5907-5926 | read |
| 4 the iPhone's card first, with Join now or the steps to the app | js/collab-ui.js:5816, :5839-5888 | read, not walked |
| 5 Let in, and the 2 minutes | js/collab-ui.js:4867-4925, js/collab-core.js:255 | read, not walked |
| 2, 3 and 6 the three steps in the app's own words | js/collab-ui.js:1553-1564 (behind the ?), :1907, :1916, :1930 (Share live) | yes, picture |
| 7 LIVE at the top left of the video opens Friends (a phone only) | js/collab-ui.js:1137-1178, :1669; styles.css:12329 | yes, picture |
| 7 Stop sharing at the foot, asked again | js/collab-ui.js:2078, :2103-2109 | yes, picture |
| From Home: Share live… in a project's three dots, and its card in the new look | js/home.js:1879-1884; js/collab-ui.js:1731, :1886-1946 | yes, picture |
| No link: Home's round profile button, Join a friend's project… | index.html:2652, js/home.js:4131-4153 | yes, picture of the button |
| No link: the short code lasts 30 minutes after Friends closes | js/collab-core.js:301, js/collab-ui.js:1599-1603 | yes |
| On a computer: the gear just left of Export, above the timeline | index.html:2262 #btn-settings | yes, pictures at 1280 |
| On a computer: no LIVE, your friend's initials open Friends | styles.css:12329, :12086, :12135; js/collab-presence.js:1150-1200 | read |
| Tip: the switch in Settings | js/settings.js:639 | yes |
| Note: 12 from a computer, 6 from a phone, counting you; a computer starts at 8 | js/collab-core.js:223, js/collab-ui.js:2880-2884, :2994 | yes |
| Note: the three roles | js/collab-ui.js:50, :2214-2244; one person's :581-600 | yes |
| Note: Ask me first / Let them in | js/collab-ui.js:2450-2469 | yes |
| Note: Sharing settings | js/collab-ui.js:2279-2376 | yes |
| Note: Watch along | js/collab-ui.js:3620-3625, :3688-3701 | yes |
| If: Swap codes instead; Got an invite? | js/collab-ui.js:2050, :1566 | yes |
| If: which of you has the older FreeMotion | js/collab-ui.js:2941-2947, :4821 (#1343) | read, not walked |
