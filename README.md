# Derby Chess

Spurs v Arsenal chess against the computer, for iPhone. A plain web page: no build step, works offline once opened.

- Play it here: `python3 -m http.server 8123`, then open http://localhost:8123
- Put it online: upload everything except `test/` to any static host with https
- After changing any file, raise `VERSION` in `sw.js` or phones keep the old copy
- Tests: `node test/rules.js`, and `node test/levels.js 4` (levels play each other)

Difficulty settings are the `LEVELS` table in `engine.js`. Artwork is in `pieces.js`.
