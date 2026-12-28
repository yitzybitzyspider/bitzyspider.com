# HQ field view: design doc

The running record of how the field view should look and behave. Newest decisions win. The decisions log has the engineering choices (D-077); this file is the design.

## The idea

You are a general looking out over a field from your table. The agents are people in that field. The decisions waiting for you are cards on the table. One cohesive scene, not a dashboard, and it is alive: people work, mist drifts, somebody who is hurt falls.

## Decisions so far

| # | Decision | Why |
|---|---|---|
| 1 | Agents are people in a landscape, in three groups: watchers, workers, builders | The original concept; kept through every round |
| 2 | Decisions are physical cards on the general's table, grouped by section | Same |
| 3 | No 8-bit | The first prototype read as too intense, too busy, not elegant |
| 4 | The style is sumi-e ink wash, after Hasegawa Tohaku's Pine Trees | Favourite painting; picked over Monet impressionism, an ink and colour hybrid, painterly card-game art, and woodblock print |
| 5 | Mostly mist. The landscape is suggested, not described | "It should leave room for the imagination" |
| 6 | Only two things get detail: the cards and the people | Everything else stays empty paper and fog |
| 7 | One colour, vermilion, only for what needs you | A mark over a stuck or hurt agent, a seal on a pressing card |
| 8 | Three views: the field, the table, one agent | Click the table to zoom to the cards; click a figure to zoom to that agent |
| 9 | The table is face-down decks with their face-up cards in a column under each, on visible wood | Picked from the "four zones" picture, with more table showing |
| 10 | Cards look like collectible cards: title bar, ink illustration, text | Picked from the same picture |
| 11 | The agent page is an album page: ink portrait on the left; name, run dots and brush-stroke bars on the right | Picked from the "album page" picture |
| 12 | Each agent is a distinct person | Asked for when the three views were defined |
| 13 | An agent can be ignored from its page | Same |
| 14 | Type is old-world serif, not pixel | "Old timey is better" |
| 15 | Explore with batches of about five pictures; build HTML only when asked | An interactive table built too early was rejected |
| 16 | The pictures were inspiration. The real thing is HTML, live, on the site, cheap to host | Said when the three pictures were chosen |
| 17 | Everything is alive: workers work, mist flows in and out, a breeze moves through, the hurt one falls | "It's not static" |
| 18 | The table in the field shows as many cards as are really waiting, and its label says the count in words | "The table, nine cards" |
| 19 | Everything is sharp | The first HTML pass used screenshots and looked soft |

## How each piece is made

- **The painting** is one generated image with no people and a bare table, so nothing in it has to move.
- **The people** are drawn live in ink strokes, one per agent, and act out that agent's state: watchers stand with a staff and shade their eyes, workers dig, carry and gather, builders hammer, saw and haul at a timber frame. A running agent works fast, an idle healthy one works slowly, an on-demand one sits until called, a late one waves for you, a failed or hung one struggles up and collapses again, a switched-off or ignored one sits faded.
- **The mist** is soft shapes drifting across at different speeds, some behind the people and some in front, so figures fade in and out. A gust rises and falls. Pine needles blow across and birds cross the far sky.
- **The cards on the table** are drawn in perspective on the bare table: one stack per section, as thick as that section has cards, with a vermilion seal on any stack holding a pressing card.
- **The table view** uses twelve ink illustrations cut from the chosen picture. A card gets one that fits what it is (writing for replies, the wall being repaired for alerts, a map for the plan).
- **The agent page** uses ten generated ink portraits. Each agent keeps its face.

## Tokens

- Paper `#e8e2d5`, card `#f6f0e2`, ink `#1f1d1a`, secondary ink `#5a564e`, wash `#a8a295`, wood `#7f776a`, vermilion `#b5392a`
- Display: Shippori Mincho. Body: EB Garamond.

## Open questions

- Card illustrations are twelve borrowed scenes. Should each card kind get its own commissioned one?
- Ten portraits: past ten agents, faces repeat. Generate more as agents are added?
- The figures are simple brush people. Is that enough, or should each be a small painted sprite?
- Sound: wind, a hammer, distant birds?
- Should approving a card send a visible messenger from the table to that agent?
- Night and weather: should the field change with the time of day or with how the day is going?

## Where it lives

`hq/field/` on the site until #172 removed it (the ink page at `/hq/` replaced it). Picture rounds and rejected prototypes are in `~/Documents/GitHub/hq-ui-prototype/` on the Mac (not in a repo).
