# PICKLEPONG rooms

The Cloudflare Worker `pong-rooms`. It pairs two players by game code, relays
their paddles and hits, and owns the score and who serves first. Each code is one
Durable Object. It is plain JavaScript, like the other ClarityPath Workers, so
it can share `scoring.js` and `protocol.js` with the game.

Each browser judges only its own paddle, so your own hits never lag. That means
a player who edits the code could cheat; fine between friends.

It stores the score while a game is open and deletes it when the host leaves.
Player names are passed along, never stored. There are no secrets.

## Run locally

From the repo folder, in two terminals:

```zsh
python3 -m http.server 8000 --directory .
wrangler dev -c worker/wrangler.toml --port 8787
```

A page opened on `localhost` or `127.0.0.1` uses the local Worker. If you serve
on another port, add `--var ALLOWED_ORIGINS:http://localhost:<port>`.

## Deploy

```zsh
cd worker
wrangler deploy --dry-run
wrangler deploy
```

Pushing `main` updates the game but not this Worker. After changing `scoring.js`,
`protocol.js` or anything here, deploy the Worker too, or the two will disagree.
