# PICKLEPONG

A mobile-friendly, black-and-white Pong with pickleball paddles and prime-number scoring. Each player
is a girl with pigtails or a boy in shorts, in any mix. Built with
[Phaser](https://phaser.io) and Liberated Pixel Cup (LPC) art. No build step.

## Play

<https://claritypath.us/pong/>, served from `main` by GitHub Pages at
<https://claritypath-us.github.io/pong/> through the ClarityPath Cloudflare proxy.

## Put it on your phone's home screen

It gets the PICKLEPONG icon and opens full screen, like an app.

- iPhone: open the game in Safari, tap **Share**, then **Add to Home Screen**.
- Android: open it in Chrome, tap the **three-dot menu**, then **Add to Home screen** or **Install app**.

An icon saved before this was added must be removed and saved again.

## Run locally

Serve the folder and open it on your phone (or desktop):

    python3 -m http.server 8000 --directory .

Then browse to `http://<host>:8000/`. Opening `index.html` directly will not
work: browsers block modules and images loaded from `file://`.

## Controls

- Touch: drag on the left/right half of the court to move that paddle, or use the on-screen buttons. Tap **SERVE** to serve.
- Keyboard: `W`/`S` for the left player, `Up`/`Down` for the right, `Space` to start and to serve, `M` to mute.

The server holds the ball on their paddle. Serve while moving to aim the ball
that way. Whoever wins the point serves next.

**Sound** mutes everything; **Music** turns off just the tune. Both are remembered.

## Play online

Press **Play online**, then **Create a game**, and send your friend the link or
the 5-letter code. You play on the left, they play on the right, and each of
you moves only your own paddle (any control works) and picks your own girl or boy. If the guest drops out, the same link
gets them back in; if the host leaves, the game ends.

The two browsers talk through a small Cloudflare Worker, described in
[worker/README.md](worker/README.md).

## Girl or boy, names and trash talk

Click or tap the picture beside a name to switch that player between girl and
boy. Two girls or two boys is fine: players with the same name are shown as,
say, GIRL 1 and GIRL 2.

Click or tap a name on the scoreboard to change it (up to 10 characters). The
rally pauses while you type, except online. Names and pictures go back to GIRL and BOY on a refresh.

The winner of each point says a line from [trashtalk.yaml](trashtalk.yaml), and
the loser answers from the matching `_reply` list. Add
your own there; the instructions are at the top of the file.

## Scoring

Each point moves you to the next prime: 2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31,
37. First to 37 wins the match. The list is `PRIMES` in `scoring.js`; a shorter
list makes a shorter match.

## Development

- `script.js`: Phaser scene, physics and input. `scoring.js`: scoring rules.
- `sound.js`: music, effects and crowd, synthesised in the browser.
- `online.js`: online connection and dialog. `protocol.js`: message rules shared with the server.
- `manifest.webmanifest`: name, icons and full-screen setting for phone home screens.
- `npm run stamp`: run after changing any script, style or image, before committing.
  It gives the files new addresses, so returning players never mix old and new ones.
- `npm test`: scoring tests, and a check that `trashtalk.yaml` is valid.
- `npm install && npm run sprites`: rebuild `assets/` from `tools/lpc-layers/` and `brand/`.

Art licences and authors are in [CREDITS.md](CREDITS.md).
