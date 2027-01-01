# Encounter Companion

A static Too Many Bones encounter companion. Run `node serve.mjs` from the repository root and open `http://127.0.0.1:8765/`. Set the `PORT` environment variable to use a different port. JavaScript modules and JSON loading do not work reliably when opening the HTML file directly.

Choose a Tyrant from the setup screen, then use the arrows beside an encounter to read its story and options. On touchscreens, you can also swipe across the story text to turn pages. Select an option and confirm it to record success or failure. The journey map shows current progress and lets you draw the next card after resolving the encounter; you can also return to the current encounter from the map.

The map's gear nodes use the supplied `UI.png` sprite sheet. The scalable panel, button, and progress-bar pieces in `assets/ui/` are crops of that sheet; keep both the sheet and those assets when publishing the app.

## Editing adventure data

- `data/bosses.json` contains boss names, portrait indexes, day limits, required progress, paths to their encounter decks, and boss encounter cards. Bosses without a linked deck appear as coming soon; bosses with a deck but no Tyrant encounter cards can be played without those cards. The `portrait` index selects a portrait from `Bosses2.png` using the positions defined in `styles.css`; index 11 uses `GoblinQueen.png`. Set `reshuffleAfterResolution` to `true` on a boss card that must return to the encounter deck after resolution.
- `data/opening.json` contains exactly three opening cards, in their fixed draw order. The included cards are temporary.
- `data/special-encounters.json` contains the special encounters available to add during play. The included cards are temporary. A selected card is removed from this pool for the current adventure.
- `data/decks/base-set.json` is a copy of the supplied base deck. Replace or update this copy when the deck changes. Add other deck JSON files to this directory and refer to them from a boss's `deck` field.

Deck files use the same `name` and `cards` format as the desktop deck editor. A card and its chosen option award their progress together only when the encounter succeeds. Reward descriptions are shown for the players to apply themselves. A boss's day limit determines the initial deck size: three opening cards, its boss cards, and enough randomly selected cards from its linked deck to fill the remaining days. At setup, you can exclude the boss cards; each is replaced by another random card from the linked deck. Special encounters added later do not extend the deadline.

Mulmesh's encounter is shuffled into the undrawn deck after either outcome and can appear again. This does not extend the day limit. Matching Mulmesh cards in existing saved adventures also receive this rule.

Adventures already saved retain their original encounter cards; updated opening cards appear in new adventures. For older saved adventures with the "Sneak through it" option, roll physical dice and check the confirmation if a player rolls 1–2. The first remaining Tyrant encounter is drawn next, regardless of the encounter outcome. If none remains, clear the confirmation to continue.

An adventure is saved in browser local storage on the current device. It is not synchronized across browsers or devices. Starting a new adventure clears that saved game.

## GitHub Pages

Set **Settings > Pages > Build and deployment > Source** to **GitHub Actions**. The workflow publishes the app on pushes to `main` and can also be started manually. Change the branch in `.github/workflows/deploy-web.yml` if the default branch has a different name.

Run the game logic tests with `node --test game.test.mjs`.