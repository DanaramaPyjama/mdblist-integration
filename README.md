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
- **Actors:** a photo, biography and what else they're in, from your Jellyfin server, with your favourites first. You can also add them to your MDBList favourites.

## Setting it up

1. **Get an API key.** Sign in at [mdblist.com](https://mdblist.com) and look for the API key in your account's preferences.
2. **Add the add-on.** In Realfin: Settings > Add-ons > Get More Add-ons > Add from a Link, and type `DanaramaPyjama/mdblist-integration`.
3. **Turn it on** in Settings > Add-ons, then open its settings and type in your key.

Treat the key like a password. It stays in the add-on's settings on your TV, and is only sent to MDBList.

| Setting | Starts as |
| --- | --- |
| MDBList API key | Empty |
| Show first: most popular or newest comments | Most popular |
| Always show spoilers | Off |

## Using it

The add-on needs buttons to open it from, and those come from your skin. [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) has them all built in:

| From | How |
| --- | --- |
| Details | The MDBList button |
| The player | The MDBList button above the progress bar. The video carries on behind it |
| Any title | Hold OK, then choose MDBList |
| The player's cast row | OK on an actor. This row also needs Skimpy Pyjamas Extras |

With another skin, open it from Settings > Add-ons. It shows whatever is playing, or was playing last.

Comments, ratings and list changes are only sent when you press the button for them.

---

# For skin makers

The add-on does the work and has its own pages, so a skin only has to open them. You need three buttons at most, and the title's ID. [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) is a working example of everything here.

| To | Use |
| --- | --- |
| Know that it's on | `!String.IsEmpty(Addon.Info(mdblist.ready))` |
| Open the panel for a title | `RunScript(mdblist.title,$INFO[Page.Id])` |
| Open it from the hold-OK menu | `RunScript(mdblist.menu,$INFO[Page.Id])`, then `Back` |
| Open an actor | `RunScript(mdblist.person,$INFO[ListItem.Title])` |
| Look up when it was last watched | `RunScript(mdblist.seen,$INFO[Page.Id])` |
| Show the answer | `$INFO[Addon.Info(mdblist.seen)]` |

## Details

**The button.** In the `details` window, next to Play:

```xml
<control type="button" id="309">
  <label>MDBList</label>
  <visible>Page.IsLoaded + !String.IsEmpty(Addon.Info(mdblist.ready))</visible>
  <onclick>RunScript(mdblist.title,$INFO[Page.Id])</onclick>
</control>
```

**"You last watched this on 3 May 2026".** Ask when the page opens:

```xml
<onload>RunScript(mdblist.seen,$INFO[Page.Id])</onload>
```

Then add the answer to the details line. The dot only shows when there is one:

```xml
<label>$INFO[Page.Meta(•)]$INFO[Addon.Info(mdblist.seen), • ]</label>
```

If `Page.Id` can still be empty at that point, run it from the first button's `<onfocus>` too. Asking twice does no harm.

## Realfin's player

**The button.** In the `player` window, with your other buttons:

```xml
<control type="button" id="606">
  <visible>!String.IsEmpty(Addon.Info(mdblist.ready)) + Player.IsLibraryItem</visible>
  <onclick>RunScript(mdblist.title,$INFO[Page.Id])</onclick>
</control>
```

- `Player.IsLibraryItem` hides it for videos that add-ons play from the web, which MDBList knows nothing about.
- The panel opens over the video, which keeps playing. Back returns to it.
- If the ID is empty, the add-on uses whatever is playing.

**Actors.** On a cast list in the player, send the name as the server writes it:

```xml
<onclick>RunScript(mdblist.person,$INFO[ListItem.Title])</onclick>
```

The add-on looks for them in the cast of what's playing, or else of the last title opened in the panel. So it suits the player, but isn't reliable from Details unless the panel was opened for that title first. For a ready-made cast list, see [Skimpy Pyjamas Extras](https://github.com/DanaramaPyjama/skimpy-pyjamas#skimpy-pyjamas-extras).

The favourites button needs the actor's TMDb ID. If the server doesn't have it, the add-on looks it up on Wikidata, and leaves the button out when it can't be sure it's the right person.

## The hold-OK menu

Use `mdblist.menu` here, not `mdblist.title`. It waits a moment for the menu to close, as a page can't open while the menu is up. In the `contextmenu` window:

```xml
<control type="button" id="20">
  <label>MDBList</label>
  <visible>!String.IsEmpty(Page.Id) + !String.IsEmpty(Addon.Info(mdblist.ready))</visible>
  <onclick>RunScript(mdblist.menu,$INFO[Page.Id])</onclick>
  <onclick>Back</onclick>
</control>
```

## Making the pages match your skin

A skin can replace any of the add-on's pages. [SKINS.md](mdblist/SKINS.md) lists the pages, and everything they can show.

---

## Credits

Logos belong to their owners and are only used to show where each score comes from. Where the files came from is in [LOGOS.txt](mdblist/LOGOS.txt).
