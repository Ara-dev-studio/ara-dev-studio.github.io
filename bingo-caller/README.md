# ARA Dev Bingo Caller

Offline-capable, mobile-first family Bingo Caller & interactive card PWA built in the ARA Dev Horizon HUD theme.

## Features
- **3 Game Modes**: 90-Ball UK (with all 90 traditional British bingo rhymes), 75-Ball US (`B-I-N-G-O`), and 30-Ball Speed Bingo.
- **Voice & Sound**: Built-in offline Web Speech API callouts (`Classic Rhymes`, `Short & Clear`, `Number + Digits`) + synthesized Web Audio API chimes (zero external audio files).
- **Auto-Call Timer**: Hands-free calling at 4s, 6s, 9s, or 12s intervals with a visual countdown bar.
- **Claim Verifier & Winners Log**: Instantly verify a player's claimed numbers against called balls and record session winners with confetti celebration.
- **Interactive & Printable Cards**: Play along on a dab-able card or print a 4-card sheet for paper bingo nights.

## Local Preview

```sh
python3 -m http.server 8080 --directory /Users/ara_server/ARA_ORG/_worktrees/ara-dev-studio.github.io/bingo-caller
```

Then open `http://127.0.0.1:8080/bingo-caller/`.

## Tests

```sh
node --test bingo-caller/core/*.test.mjs
```
