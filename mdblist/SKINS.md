# Making MDBList Integration's pages your own

To open the pages from a skin's Details, player and hold-OK menu, see the [README](../README.md#for-skin-makers). This is for changing how they look.

The pages come with their own colours. To match your skin, add windows with these names:

| Page | Window | Start from |
| --- | --- | --- |
| The panel | `addon.mdblist.panel` | `panel.xml` |
| The panel, opened from Settings | `addon.mdblist.main` | `main.xml`, the same page |
| Episode scores | `addon.mdblist.grid` | `grid.xml` |
| An actor | `addon.mdblist.person` | `person.xml` |

Copy the file, then put `mdblist.` in front of every list, text and script: `Addon(comments)` becomes `Addon(mdblist.comments)`, `Addon.Info(title)` becomes `Addon.Info(mdblist.title)`, and `RunScript(lists)` becomes `RunScript(mdblist.lists)`. Bring the colours, fonts and variables it uses from `colors.xml`, `fonts.xml` and `parts.xml`.

## What the panel can show

| | |
| --- | --- |
| `title`, `status`, `seenhere` | The title, the line under it, and when it was last watched |
| `art` | A background picture |
| `video` | Not empty while a video is behind the page |
| `episode`, `isshow` | Not empty for an episode, and for a show or episode |
| `col1` to `col13` | Not empty if that score is used |
| `logo1` to `logo13`, `name1` to `name13` | Its logo's file name, or its name if there's no logo |
| `logo1file` to `logo13file` | The logo's full path, which is the one to use from a skin |
| `top1` to `top13` | The score for the film, show or episode |
| `low1` to `low13` | For an episode, the score for its show. Otherwise empty |
| `Addon(comments)` | `.Title` is who wrote it, `.Label2` their rating, likes and the date, `.Plot` the comment, `.Badge` is `Spoiler` or empty, `.Art(thumb)` their picture and `.Meta` their first letter |
| `nocomments` | Not empty if there aren't any |
| `readname`, `readinfo`, `readtext`, `readletter`, `readface` | The comment opened with `RunScript(pick)` |
| `typed` | A comment that's written but not posted yet |
| `ratebutton` | "Rate film" or "Rate show" |
| `ratelabel`, `ratevalue`, `ratehint`, `stars`, `starsfile` | The star rating: its heading, number, hint and picture |

| Script | What it does |
| --- | --- |
| `RunScript(write)` | Opens the text box |
| `RunScript(post)`, `RunScript(post,spoiler)` | Posts what was typed |
| `RunScript(rate,episode)`, `RunScript(rate,show)` | Gets a rating ready. Use `show` for films too |
| `RunScript(ratestep,up)`, `RunScript(ratestep,down)` | Half a star more or less |
| `RunScript(rateset)` | Saves it. No stars removes it |
| `RunScript(lists)` | The Add to list menu, drawn by the skin's `contextmenu` |
| `RunScript(grid)` | Opens the episode scores |

Comments, ratings and list changes are only sent when someone presses the button for them.
