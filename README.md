# MDBList Integration

An add-on for Realfin, the Jellyfin client for Android TV. It brings [MDBList](https://mdblist.com) to any film, show or episode, including while you're watching it.

By DanaramaPyjama. Not made by MDBList.

![The panel for a show: its scores, when you last watched it, a comment, and buttons to comment, rate, see episode scores and add to a list](images/panel.jpg)
*Scores, comments and when you last watched it*

![A grid of coloured squares, one for each episode, brighter for higher scores](images/episode-scores.jpg)
*Every episode's score at a glance*

![The same panel opened from the player, with the episode's scores above the show's](images/player.jpg)
*Opened while you're watching, with scores for the episode and the show*

## What it does

- **Every score** MDBList has for a title, side by side.
- **Comments**, with spoilers hidden until you choose to see them. You can write your own too.
- **Your rating**, in half stars.
- **Episode scores**, as a colour-coded grid of the whole show.
- **Add to list**, for your own MDBList lists.
- **When you last watched it.**
- **Paused titles:** everything MDBList has you part-way through, to mark as watched or remove the progress from, one at a time or in bulk.
- **Actors:** a photo, biography and what else they're in, from your Jellyfin server, with your favourites first. You can also add them to your MDBList favourites.

## Setting it up

1. **Get an API key.** Sign in at [mdblist.com](https://mdblist.com) and look for the API key in your account's preferences.
2. **Add the add-on.** In Realfin: Settings > Add-ons > Get More Add-ons > Add from a Link, and type `DanaramaPyjama/mdblist-integration`.
3. **Turn it on** in Settings > Add-ons, then open its settings and type in your key. It's tested straight away, and **Test your key and see your calls** shows how many you've used and have left today.

Treat the key like a password. It stays in the add-on's settings on your TV, and is only sent to MDBList.

| Setting | Starts as |
| --- | --- |
| MDBList API key | Empty |
| Show first: most popular or newest comments | Most popular |
| Always show spoilers | Off |

## Using it

| From | How |
| --- | --- |
| Any title | Hold OK, then choose **MDBList** |
| The player | The MDBList button. The video carries on behind the panel |

Both work with any skin, as soon as the add-on is on. You can move or hide the player's button in Settings > Player > Player Builder. A skin with its own player needs a button of its own.

[Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) has one, and adds two more ways in: a button on Details, and OK on an actor in the player's cast row. The cast row also needs Skimpy Pyjamas Extras.

### Paused titles

Open it from **Paused titles** in the add-on's settings, or the **Paused** button at the top of the panel.

- Press OK on a title to play it, mark it as watched or remove its progress.
- To change several, choose **Select**. OK then selects more, and the buttons on the right change them all. **Select all** is there too.
- Your calls to MDBList today are at the top right. They cover every app that uses your key. For a count app by app, see Preferences > API on MDBList's website.
- Other apps may keep their own copy of what you're part-way through, so they can take a while to catch up. With AIOMetadata that's up to 15 minutes.

Comments, ratings and list changes are only sent when you press the button for them.

---

# Buttons for your skin

The add-on puts its own button in the hold-OK menu, and in Realfin's built-in player. You only need to add one to Details, and to the player if your skin has its own. Both hide themselves when the add-on is off.

**Details.** In the `details` window, next to Play:

```xml
<control type="button" id="309">
  <label>MDBList</label>
  <visible>Page.IsLoaded + !String.IsEmpty(Addon.Info(mdblist-pyjama.ready))</visible>
  <onclick>RunScript(mdblist-pyjama.title,$INFO[Page.Id])</onclick>
</control>
```

**The player.** In the `player` window, with your other buttons:

```xml
<control type="button" id="606">
  <visible>!String.IsEmpty(Addon.Info(mdblist-pyjama.ready)) + Player.IsLibraryItem</visible>
  <onclick>RunScript(mdblist-pyjama.title,$INFO[Page.Id])</onclick>
</control>
```

---

## Credits

Thanks to Doc, who makes Realfin, Viren, who makes [AIOStreams](https://github.com/Viren070/AIOStreams), and Din (Cedya), who makes [AIOMetadata](https://github.com/cedya77/aiometadata).

Logos belong to their owners and are only used to show where each score comes from. Where the files came from is in [LOGOS.txt](mdblist-pyjama/LOGOS.txt).
