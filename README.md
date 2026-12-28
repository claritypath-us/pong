# PONG

A mobile-friendly, black-and-white Pong with tennis scoring. A girl with
pigtails plays the left paddle, a boy in shorts the right. Built with
[Phaser](https://phaser.io) and Liberated Pixel Cup (LPC) art. No build step.

## Play

<https://claritypath.us/pong/>, served from `main` by GitHub Pages at
<https://claritypath-us.github.io/pong/> through the ClarityPath Cloudflare proxy.

## Run locally

Serve the folder and open it on your phone (or desktop):

    python3 -m http.server 8000 --directory .

Then browse to `http://<host>:8000/`. Opening `index.html` directly will not
work: browsers block modules and images loaded from `file://`.

## Controls

- Touch: drag on the left/right half of the court to move that paddle, or use the on-screen buttons.
- Keyboard: `W`/`S` for the girl, `Up`/`Down` for the boy, `Space` to start.

## Play online

Press **Play online**, then **Create a game**, and send your friend the link or
the 5-letter code. You are the girl, they are the boy, and each of you moves
only your own paddle (any control works). If the guest drops out, the same link
gets them back in; if the host leaves, the game ends.

The two browsers talk through a small Cloudflare Worker, described in
[worker/README.md](worker/README.md).

## Names and trash talk

Click or tap a name on the scoreboard to change it (up to 10 characters). The
rally pauses while you type, except online. Names go back to GIRL and BOY on a refresh.

The winner of each point says a line from [trashtalk.yaml](trashtalk.yaml). Add
your own there; the instructions are at the top of the file.

## Scoring

Points go 0, 15, 30, 40, game, with deuce and advantage. First to 3 games, two
clear, wins the set; change `GAMES_TO_WIN` in `tennis.js` for longer matches.
The scoreboard shows games in the outlined box and points in the white one.

## Development

- `script.js`: Phaser scene, physics and input. `tennis.js`: scoring rules.
- `online.js`: online connection and dialog. `protocol.js`: message rules shared with the server.
- `npm test`: scoring tests, and a check that `trashtalk.yaml` is valid.
- `npm install && npm run sprites`: rebuild `assets/` from `tools/lpc-layers/`.

Art licences and authors are in [CREDITS.md](CREDITS.md).
