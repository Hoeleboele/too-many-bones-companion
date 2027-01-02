# Encounter Companion

A static Too Many Bones encounter companion. Run `node serve.mjs` from the repository root and open `http://127.0.0.1:8765/`. Set the `PORT` environment variable to use a different port. JavaScript modules and JSON loading do not work reliably when opening the HTML file directly.

Choose a Tyrant from the setup screen. Each day shows the encounter story with its options underneath. Tap the option you are playing to open its text and select it, then tap **Succeeded** or **Failed** in the bar at the bottom. Expiring reminders, next-battle effects, and any roll or battle confirmations appear just above those buttons.

The results screen lists the encounter's rewards, any player-applied option effects, and the recovery steps (tap a step to read it). Apply only the physical rewards the group earns; progress is recorded automatically. Conditional effects still require player confirmation, and an effect that replaces the current encounter must be applied before recording its outcome. Tap **Next day** to continue; the app asks first if effects are unapplied. The app does not track loot, health, dice, or baddie stacks.

The **Menu** at the top shows the Tyrant, day and progress meters, reminders, the journey map, special encounters, and **New adventure**.

The latest outcome, next day, reminder removal or completion, special encounter placement, applied effect, or Tyrant result can be undone using the button beneath the adventure status. Undoing an outcome takes one tap; other undos ask first. Undo restores the previous app state, including deck order and reminders; players must reverse physical changes themselves. Only the latest such action is retained, including across reloads.

During an adventure the app asks the browser to keep the screen awake. This needs a browser with Screen Wake Lock support and an HTTPS or localhost address.

The Tyrant selection shows each boss's linked encounter set, day limit, and required progress. The adventure menu shows the set saved when the adventure began; older saves show the boss's currently configured set.

The map's gear nodes use the supplied `UI.png` sprite sheet; keep it alongside `styles.css` when publishing the app.

## Editing adventure data

- `data/bosses.json` contains boss names, portrait indexes, day limits, required progress, paths to their encounter decks, and boss encounter cards. Bosses without a linked deck appear as coming soon; bosses with a deck but no Tyrant encounter cards can be played without those cards. The `portrait` index selects a portrait from `Bosses2.png` using the positions defined in `styles.css`; index 11 uses `GoblinQueen.png`. Set `reshuffleAfterResolution` to `true` on a boss card that must return to the encounter deck after resolution.
- `data/opening.json` contains the base set's three fixed opening cards. `data/undertow-opening.json` contains two pools of four Undertow opening cards.
- `data/special-encounters.json` contains the special encounters available to add during play. The included cards are temporary. A selected card is removed from this pool for the current adventure.
- `data/decks/base-set.json` is a copy of the supplied base deck. Replace or update this copy when the deck changes. Add other deck JSON files to this directory and refer to them from a boss's `deck` field.

Deck files use the same `name` and `cards` format as the desktop deck editor, plus an `opening` path to their opening data. Opening data can contain fixed `cards` in draw order or `pools` of alternatives; one card is selected independently from each pool. Base set adventures use fixed cards 1, 2 and 3. Undertow adventures use one random day 1 and one random day 2 card.

A card and its chosen option award their progress together only when the encounter succeeds. Reward descriptions are shown for the players to apply themselves. A boss's day limit determines the initial deck size: its selected opening cards, boss cards, and enough randomly selected cards from its linked deck to fill the remaining days. At setup, you can exclude the boss cards; each is replaced by another random card from the linked deck. Special encounters added later do not extend the deadline.

New adventures support Undertow's special-encounter and lasting-effect controls. Select an option to see its player-applied effects, then use the buttons to add earned titles or reminders and move the specified special encounter. Conditional results must be confirmed by the players; the app does not resolve combat, loot, or health changes. Hearing voices must be replaced before recording its outcome. Missing special encounters are labeled placeholders: use the physical cards to resolve them.

The special-encounter menu can shuffle a card into the remaining deck, place it on top, or shuffle it together with the next four cards. Placing on top can put a card before the remaining opening encounters; ordinary shuffles still protect them. Titles remain until removed. Cave and weight-limit reminders count down when future encounters are resolved. Next-battle reminders remain until players confirm a battle was completed when resolving an encounter, or use **Mark next battle completed**, including for a Tyrant battle. Reminders can also be removed manually.

These controls apply to new adventures only; existing saved adventures retain their original cards and special-encounter behavior.

Mulmesh's encounter is shuffled into the undrawn deck after either outcome and can appear again. This does not extend the day limit. Matching Mulmesh cards in existing saved adventures also receive this rule.

Adventures already saved retain their original encounter cards; updated opening cards appear in new adventures. Earlier Undertow placeholders without card data require starting a new adventure to use the updated opening cards. For older saved adventures with the "Sneak through it" option, roll physical dice and check the confirmation if a player rolls 1–2. The first remaining Tyrant encounter is drawn next, regardless of the encounter outcome. If none remains, clear the confirmation to continue.

An adventure is saved in browser local storage on the current device. It is not synchronized across browsers or devices. Starting a new adventure clears that saved game.

## GitHub Pages

Set **Settings > Pages > Build and deployment > Source** to **GitHub Actions**. The workflow publishes the app on pushes to `main` and can also be started manually. Change the branch in `.github/workflows/deploy-web.yml` if the default branch has a different name.

Run the game logic tests with `node --test game.test.mjs`.