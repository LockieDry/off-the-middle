# Sticky Wicket

A cricket batting game where your mouse, or your finger on a phone, is the bat. Open
`index.html` in a browser (tested in Chrome and iPhone Safari). Nothing to install.

Play it at https://lockiedry.github.io/off-the-middle/ (it used to be called Off the
Middle; the address and the saved-game names in `js/game.js` stay the same so nobody
loses their link or their career)

## The idea

Sticky Wicket is about the feeling of batting in Test cricket: watch the ball, get in line, and time
it. Your mouse or finger is the bat, so every shot is your own coordination, never a
button.

It should be easy to hit the ball on day one and take a long time to get good. Shots
should look and behave like real cricket. Bowlers try to work you out, and don't always
land what they try. Captains move the field to stop you.

It's made for friends to play on their phones: take one batter from the local club to
five-day Tests for their country, picking up sponsors and match fees on the way, and
see whose career is going best. The nets are there for practice at any level, against
any kind of bowler, without a login. Nothing there counts.

There used to be a high score mode. Its scores are still in the `scores` table, and the
functions in `supabase/scores.sql` stay for pages opened before it went.

## Players and leagues

One name and password covers your career and leagues, on any device. A private league is made from the Leagues
row on the menu, and friends join by tapping the link it gives you. The leaderboards
then show your league first: Records (each player's best career) and Current (the one they are playing now).
Overall is one tap away, with the best career of every player, one line each. Whoever made the league can
rename it and remove people, which also changes the link.

It all lives in a Supabase project. The browser can only call the functions in
`supabase/players.sql` (logins and leagues), `supabase/alerts.sql`, `supabase/scores.sql` and
`supabase/careers.sql`, run in that order; the browser side is `js/scores.js` and
`js/players.js`. Only a scrambled copy of each password is kept, and `players.sql` says
how to reset a forgotten one. A career in progress is kept in the player's own browser.
`.github/workflows/keep-awake.yml` reads a leaderboard twice a week so the free
database isn't paused for being idle.

## Backups

The Pi saves the whole database every night after 3am, using `tools/backup.py`, and keeps
30 days in `~/off-the-middle-backups/nightly`. It's run by cron there, which tries again every
hour until it has that day's copy. Your Mac fetches them into `~/Sticky Wicket backups` whenever it's on
(`tools/mac-copy.sh`) and says so if none arrive for three days, or if a lot of players or
matches vanish. Both run their own copy of the script: after changing one, copy it to
`~/off-the-middle-backups` on the Pi, or `~/Library/Application Support/Sticky Wicket backups`
on the Mac. If a table is added, add it to `TABLES`, or the nightly copy stops.

To put one player back, or everything (which loses whatever was played since the copy):

    python3 tools/backup.py restore FILE --player NAME > back.sql
    python3 tools/backup.py restore FILE > back.sql

Take a fresh copy first, then run `back.sql` against the database. Copies hold scrambled
passwords and private ids: never put one, or `back.sql`, on GitHub.

## Looking after names

Rude names are refused when they're chosen (`rude()` in `supabase/players.sql`). Players
can hide each other, and report a name from the bottom of a player's page or in a league.
Apple expects reports to be looked at promptly. In the Supabase SQL editor:

    select kind, about, count(*), max(at) from public.reports where not done group by 1, 2 order by 3 desc;

To change a player's name, change it in both places, then mark the report done:

    update public.players set name = 'Player 27' where lower(name) = 'the name';
    update public.careers set name = 'Player 27' where lower(name) = 'the name';
    update public.reports set done = true where lower(about) = 'the name';

For a league it's `public.leagues` and only the one place.

## The iPhone app

`ios/StickyWicket.xcodeproj` is this same game with a thin native layer: the build copies
`index.html`, `css`, `js` and `img` into the app, so it opens without a connection. The
two sides only talk through `js/app.js` and `ios/App/GameController.swift` (taps in the
hand and the share sheet). `privacy.html` and `support.html` are the pages the App Store
asks for. Two things must never change once it's out: the bundle identifier, and the
address in `ios/App/GameFiles.swift`, which saved careers belong to.

Links to a league open the app at the invitation if it's installed. What allows that is the
Associated Domains entitlement, and a file listing the app in the `lockiedry.github.io`
repository. `stickywicket://join?league=CODE` does the same, for browsers inside other apps.
Still to do once the app is out: put its App Store number in `store` in `js/app.js`, which
shows "Get the iPhone app" to people invited on an iPhone.

The App Store doesn't pass a link on to an app it has just installed. So "Get the iPhone app"
copies the invitation, and the first time the app opens it offers to paste it
(`ios/App/Invite.swift`), if there is a link to paste and nobody has logged in.

### Alerts for hundreds

In the app, the Leagues page has a switch for being told when someone in your league makes a
hundred. The phone's address goes in `devices`; `save_match` lines up a message in `tons` for
each phone (`supabase/alerts.sql`); then the game knocks on `supabase/functions/tons`, which
passes them to Apple. Check it with `node test/tons.js`. Phones aren't in the backups: each
one adds itself again when the app opens.

It sends nothing until it has a key. In the Apple Developer account: turn on Push
Notifications for `io.github.lockiedry.stickywicket`, then under Keys make one for Apple Push
Notifications service (Production, Team Scoped) and download the `.p8` file. Apple only lets
you once; never put it in this folder. Then deploy the function and set its secrets, here or
on the Supabase site under Edge Functions, Secrets:

    supabase functions deploy tons --no-verify-jwt --project-ref vwrfcnmmxcofmwhifmuk
    supabase secrets set --project-ref vwrfcnmmxcofmwhifmuk APNS_KEY="$(cat ~/Downloads/AuthKey_XXXX.p8)" \
      APNS_KEY_ID=XXXX APNS_TEAM=XXXX APNS_TOPIC=io.github.lockiedry.stickywicket

## How batting works

There are no shot buttons. The bat's sweet spot (the ring) follows the mouse,
and the ball comes off however the bat was moving when they met:

- where the bat is: middle, edge or miss
- how fast it is moving: power (a still bat is a block)
- which way it is moving: off side or leg side, or down for a glance to fine leg
- how high the ball is: sideways swings at a rising ball are cuts and pulls
- where the swing started: from the line of the ball it stays down, from below it goes up
- when it arrives: early drags to leg and up, late slices to off and down

Contact is judged by what you see: if the bat is over the ball on screen while the
ball is in the hitting zone, it is hit. In the nets at Backyard and Village level
the pace adjusts to how you are going (`adapt()` in `js/game.js`).

## Where to tune the feel

| What | Where |
| --- | --- |
| Pace, bat width (the same at every level), power, timing and near-miss forgiveness per level | `LEVELS` in `js/batting.js` |
| How each stroke looks: backlift, downswing, follow-through | `js/strokes.js` |
| How the batter's body turns for each stroke | `drawBatter` in `js/figures.js` |
| When each foot steps and how far (looks only) | `STEP` and `moveFeet` in `js/figures.js` |
| How a contact becomes a shot | `contact()` in `js/batting.js` |
| Bounce, swing, seam, drag | `js/physics.js` |
| Career levels, selection and match length | `STAGES` in `js/career.js`, and the same numbers in `supabase/careers.sql` |
| Low not outs, which never count against you | `low()` in `js/career.js`, and `save_match` and `career_spot` in `supabase/careers.sql` |
| Batting order: how form moves you up from No. 5 or down, and keeps you from being dropped | `order()` and `safe()` in `js/career.js`, `up` and `down` in `STAGES`, and `career_spot` in `supabase/careers.sql` |
| Player age: matches to a year, when batting gets harder, what selectors want from older players | `YEAR`, `FADE`, `DOUBT` and `MORE` in `js/career.js` (the last two also in `supabase/careers.sql`), and `CK.aged` in `js/batting.js` |
| Getting your eye in, and tiring: balls needed (`settle`), how much it matters (`fresh`) and the cost of a mishit in the air (`sky`) at each level | `LEVELS` and `CK.seeing` in `js/batting.js`, what breaks do to your eye and energy: `T.unseen`, `T.toil` and `T.rested` in `js/testmatch.js` (check with `node test/seeing.js` and `CAPTAIN=1 FINGER=1 SWIPE=10 node test/sim.js test real`) |
| How far sixes go | `FLAT_OUT` in `js/batting.js` (check with `SIXES=1` in `test/sim.js`) |
| Left-handers | `toLeft` in `js/bowling.js`, `flip` in `js/renderer.js`, `face()` in `js/game.js` |
| LBW reviews: how often the umpire is wrong, what your partner sees, ball tracking | `js/review.js` (check with `node test/review.js`), `reviews` in `js/game.js` for how many you get |
| Getting the picture back after a phone drops the graphics | `build()` in `js/renderer.js`, `waitForPicture()` in `js/game.js` |
| Full scorecards | `mark()` in `js/testmatch.js` for the figures, `js/scorecard.js` for the page |
| Tests (five days of 90 overs) and State matches (four of 96): time, scoring, follow-ons, declarations | `TEST` and `STATE` in `js/testmatch.js`, `declares()` for when captains declare (check with `node test/testmatch.js`) |
| Lunch, tea, stumps and rain: the break screen, and overs left in the session | `interval()` in `js/game.js`, `T.until` in `js/testmatch.js` |
| Pitches, Test grounds, cloud and rain | `js/conditions.js` (check with `PITCH=green CLOUD=1 node test/sim.js test`) |
| Test Championship: teams, points, fixtures | `js/championship.js` (check with `node test/championship.js`) |
| Test Championships won, on the boards and bios | `titles` in `js/championship.js`, `save_titles` in `supabase/careers.sql` |
| Career sponsors, what they ask for and their stickers | `LIST`, `ASK` and `GOOD` in `js/sponsors.js` |
| Bat raise for 50, helmet off for 100, and how long they last | `SALUTE` and `drawSalute` in `js/figures.js` |
| Match fees and sponsor payments | `fee` in `js/career.js` and `PAY` in `js/sponsors.js`, and the same numbers in `supabase/careers.sql` |
| How a Test pitch wears: turn, seam and low bounce on days 4 and 5 | `WORN` in `js/bowling.js`, `CK.uneven` in `js/batting.js`, `WEAR` in `js/testmatch.js` (check with `WEAR=0.9 node test/sim.js test`) |
| Bowlers and what they bowl | `js/bowling.js` |
| How bowlers work the batter out, and how often they miss | `mix()` in `js/bowling.js`, `wit` and `stray` in `LEVELS` |
| How the captain moves the field to suit your batting | `captain()` in `js/fielding.js` |
| Field settings, catching, running | `js/fielding.js` |
| Camera positions | `VIEWS` in `js/game.js`, and `PHONE` for small touch screens |
| Finger control, and the help it gets | `slide()` in `js/input.js`, `forTouch` in `js/batting.js` |
| Pills for facts (level, age, results), and their colours | `CK.pills` in `js/hud.js`, `.pill` in `css/style.css` |
| What shows on a phone | the end of `css/style.css` |
| Logging in, private leagues and invite links | `js/players.js`, and `supabase/players.sql` |
| A player's full bio: stats and match history | `js/player.js`, and `player_page` in `supabase/careers.sql` |
| The logo and phone icons | `img/` (lettering is Anton, drawn as shapes so no font loads) |
| The orange and the other colours | the top of `css/style.css` |
| What the home screen shows, and the sheets that open over it | the `sheet` sections in `index.html`, `sheet` and `showCareer` in `js/game.js` |

**Before every publish, run `node test/stamp.js`.** It marks each script in `index.html`
with a fingerprint, so nobody's browser mixes a new page with old scripts.

`node test/sim.js` bats thousands of balls with simulated players to check the
balance (add a level, e.g. `node test/sim.js test`, for one level only; `AGE=40` for an
ageing batter, `LEFT=1` for a left-hander).
`test/drive.js` is a console helper for playing exact shots in the browser, and
`test/perf.js` measures how smoothly it runs.
`node test/shots.js` lists the shot each mouse movement plays at each kind of ball,
`node test/catches.js` how many catches are held by how hard they were,
`node test/leaving.js` that closing the game mid-ball does not undo it, `node test/captain.js` how the field reacts to different batters,
`test/finger.js` plays with real touch events in the browser,
`node test/yorkers.js` how often bowlers land what they try,
`node test/career.js` how long it takes to get to Test cricket, and how careers end (and that one career
on two devices stays in step), `python3 test/server.py` runs the game with a throwaway
database of its own for trying logins and leagues (with `--check`, it tests their rules
instead; it needs Postgres), `node test/sponsors.js` checks sponsor deals and how
full the bat gets, and
`node test/drives.js` shows which mouse swings keep a straight drive on the ground.
