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

| From | How |
| --- | --- |
| Any title | Hold OK, then choose **MDBList** |
| The player | The MDBList button. The video carries on behind the panel |

Both work with any skin, as soon as the add-on is on. You can move or hide the player's button in Settings > Player > Player Builder. A skin with its own player needs a button of its own.

[Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) has one, and adds two more ways in: a button on Details, and OK on an actor in the player's cast row. The cast row also needs Skimpy Pyjamas Extras.

Comments, ratings and list changes are only sent when you press the button for them.

---

# For skin makers

The add-on does the work and has its own pages, so a skin only has to open them. It puts its own button in the hold-OK menu, and in Realfin's built-in player. You only need to add one to Details, and to the player if your skin has its own. [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) is a working example of everything here.

| To | Use |
| --- | --- |
| Know that it's on | `!String.IsEmpty(Addon.Info(mdblist.ready))` |
| Open the panel for a title | `RunScript(mdblist.title,$INFO[Page.Id])` |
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

**The button.** If your skin has its own `player` window, Realfin doesn't show the add-on's button there. Add one with your others:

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

There's nothing to add. The add-on's button is one of the choices in `menu.items`, for films, shows and episodes.

## Making the pages match your skin

A skin can replace any of the add-on's pages. [SKINS.md](mdblist/SKINS.md) lists the pages, and everything they can show.

---

## Credits

Logos belong to their owners and are only used to show where each score comes from. Where the files came from is in [LOGOS.txt](mdblist/LOGOS.txt).
