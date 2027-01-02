import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addSpecialEncounter, advanceDay, applyEncounterEffect, battleReminders, bossAvailable, completeReminderBattles, createGame, dismissReminder, expiringReminders, identifyTyrantEncounters, isBossPlayable, performGameAction, resolveEncounter, restoreOpeningEffects, restoreTyrantReshuffles, rewardChecklist, selectOpeningCards, setNextTyrantOnRoll, undoGameAction } from './game.mjs';

const card = (title, progressPoints = 1, optionProgress = 0) => ({
  title, description: title, progressPoints,
  options: [{ title: 'Choose', description: 'Choose', progressPoints: optionProgress }]
});
const opening = [card('First'), card('Second'), card('Third')];
const boss = { name: 'Boss', deck: 'data/decks/base-set.json', dayLimit: 6, requiredProgress: 3, bossCards: [card('Boss card')] };
const makeGame = () => createGame(boss, opening, [card('A'), card('B'), card('C')], [card('Special')], () => 0);
const effectGame = () => JSON.parse(JSON.stringify(makeGame()));

test('undo restores the exact state before outcomes, reminder removal, and randomized placement', () => {
  const game = effectGame();
  game.selectedOption = 0;
  game.reminders = [{ id: 'cave', kind: 'status', duration: 'encounters', remaining: 1, originDay: 0 }];
  for (const action of [
    draft => resolveEncounter(draft, 0, true, () => 0),
    draft => dismissReminder(draft, 'cave'),
    draft => addSpecialEncounter(draft, 0, () => 0, 'top-four')
  ]) {
    const changed = performGameAction(game, 'test', action);
    assert.deepEqual(undoGameAction(JSON.parse(JSON.stringify(changed))), game);
    assert.deepEqual(game.reminders, [{ id: 'cave', kind: 'status', duration: 'encounters', remaining: 1, originDay: 0 }]);
  }
  assert.throws(() => performGameAction(game, 'bad', draft => addSpecialEncounter(draft, 42)), /not available/);
  assert.throws(() => undoGameAction(game), /no action to undo/i);
});

test('undo stores only one snapshot and preserves the prior action when a later action fails', () => {
  const first = performGameAction(makeGame(), 'placement', draft => addSpecialEncounter(draft, 0, () => 0));
  assert.throws(() => performGameAction(first, 'invalid', draft => dismissReminder(draft, 'missing')));
  const second = performGameAction(first, 'outcome', draft => resolveEncounter(draft, 0, false));
  assert.equal(second.undo.label, 'outcome');
  assert.equal(second.undo.game.undo, undefined);
  const { undo, ...beforeOutcome } = first;
  assert.deepEqual(undoGameAction(second), beforeOutcome);
});

test('contextual reminders match resolution countdown and keep battle effects separate', () => {
  const game = effectGame();
  game.day = 3;
  game.reminders = [
    { id: 'expiring', kind: 'status', duration: 'encounters', remaining: 1, originDay: 2 },
    { id: 'day', kind: 'status', duration: 'days', remaining: 1, originDay: 2 },
    { id: 'new', kind: 'status', duration: 'days', remaining: 1, originDay: 3 },
    { id: 'later', kind: 'status', duration: 'encounters', remaining: 2, originDay: 1 },
    { id: 'battle', kind: 'status', duration: 'battle', remaining: 1, originDay: 3 },
    { id: 'title', kind: 'title', duration: 'days', remaining: 1, originDay: 1 }
  ];
  assert.deepEqual(expiringReminders(game).map(item => item.id), ['expiring', 'day']);
  assert.deepEqual(battleReminders(game).map(item => item.id), ['battle']);
});

test('reward checklist lists card and selected option rewards for players to assess', () => {
  const game = effectGame();
  game.deck[0].reward = 'Card loot';
  game.deck[0].options[0].reward = 'Option loot';
  assert.deepEqual(rewardChecklist(game), []);
  resolveEncounter(game, 0, true);
  assert.deepEqual(rewardChecklist(game), [{ id: 'card', label: 'Card loot' }, { id: 'option', label: 'Option loot' }]);
  game.rewardChecks.card = true;
  advanceDay(game);
  assert.deepEqual(game.rewardChecks, {});
  resolveEncounter(game, 0, false);
  assert.deepEqual(rewardChecklist(game), []);
  game.deck[1].reward = 'Conditional reward';
  assert.deepEqual(rewardChecklist(game), [{ id: 'card', label: 'Conditional reward' }]);
});

test('builds a full deck with ordered opening and boss encounter', () => {
  const game = makeGame();
  assert.equal(game.deck.length, 6);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
  assert.equal(game.deck.filter(item => item.title === 'Boss card').length, 1);
});

test('selects one independent card from each opening pool while preserving fixed openings', () => {
  const pools = { pools: [
    [card('1A'), card('1B'), card('1C'), card('1D')],
    [card('2A'), card('2B'), card('2C'), card('2D')]
  ] };
  const rolls = [0, 0.999];
  assert.deepEqual(selectOpeningCards(pools, () => rolls.shift()).map(item => item.title), ['1A', '2D']);
  for (let index = 0; index < 4; index += 1) {
    assert.deepEqual(selectOpeningCards(pools, () => (index + 0.5) / 4).map(item => item.title),
      [`1${'ABCD'[index]}`, `2${'ABCD'[index]}`]);
  }
  assert.deepEqual(selectOpeningCards({ cards: opening }, () => { throw new Error('Fixed openings must not be randomized'); }), opening);
  for (const invalid of [{}, { cards: [] }, { pools: [[], [card('2')]] }, { cards: opening, pools: [] }]) {
    assert.throws(() => selectOpeningCards(invalid), /opening encounter data is invalid/);
  }
  assert.throws(() => selectOpeningCards(pools, () => 1), /random value is invalid/);
});

test('saved opening cards with the old manual flag award their own progress', () => {
  const game = effectGame();
  game.deck[0].options[0].progressPoints = 2;
  game.deck[0].manualProgress = true;
  resolveEncounter(game, 0, true);
  assert.equal(game.progress, 3);
  const failed = effectGame();
  failed.deck[0].manualProgress = true;
  resolveEncounter(failed, 0, false);
  assert.equal(failed.progress, 0);
});

test('all Undertow starting options award card and option progress only on success', async () => {
  const data = JSON.parse(await readFile(new URL('data/undertow-opening.json', import.meta.url), 'utf8'));
  for (const starter of data.pools.flat()) {
    for (const [optionIndex, option] of starter.options.entries()) {
      for (const success of [true, false]) {
        const game = effectGame();
        game.deck[0] = structuredClone(starter);
        resolveEncounter(game, optionIndex, success);
        assert.equal(game.progress, success ? (Number(starter.progressPoints) || 0) + (Number(option.progressPoints) || 0) : 0, starter.title);
      }
    }
  }
});

test('preserves the selected encounter set in saved adventures', () => {
  const game = createGame(boss, opening, [card('A'), card('B'), card('C')], [], () => 0, { deckName: ' Undertow ' });
  assert.equal(JSON.parse(JSON.stringify(game)).boss.deckName, 'Undertow');
  const unnamed = createGame(boss, opening, [card('A'), card('B'), card('C')], [], () => 0, { deckName: null });
  assert.equal(JSON.parse(JSON.stringify(unnamed)).boss.deckName, null);
  assert.throws(() => createGame(boss, opening, [card('A'), card('B'), card('C')], [], () => 0, { deckName: '  ' }), /invalid settings/);
});

test('excluding Tyrant encounters replaces each one with a random linked-deck card', () => {
  const multiBoss = { ...boss, dayLimit: 7, bossCards: [card('Boss A'), card('Boss B')] };
  const encounters = [card('A'), card('B'), card('C'), card('D'), card('E')];
  const create = random => createGame(multiBoss, opening, encounters, [], random, { includeTyrantEncounters: false });
  const game = create(() => 0);
  const otherGame = create(() => 0.99);
  assert.equal(game.deck.length, multiBoss.dayLimit);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
  assert.equal(game.includeTyrantEncounters, false);
  assert.equal(game.deck.some(item => item.tyrantEncounter), false);
  assert.ok(game.deck.slice(3).every(item => encounters.includes(item)));
  assert.equal(new Set(game.deck.slice(3)).size, 4);
  assert.notDeepEqual(game.deck.slice(3).map(item => item.title).sort(), otherGame.deck.slice(3).map(item => item.title).sort());
  assert.equal(JSON.parse(JSON.stringify(game)).includeTyrantEncounters, false);
  assert.equal(restoreTyrantReshuffles(game, multiBoss), false);
});

test('excluding Tyrant encounters reports when there are not enough replacement cards', () => {
  assert.throws(() => createGame(boss, opening, [card('A'), card('B')], [], () => 0, { includeTyrantEncounters: false }), /not have enough room or encounter cards/);
  assert.throws(() => createGame(boss, opening, [], [], () => 0, { includeTyrantEncounters: 'false' }), /invalid settings/);
});

test('adds only selected special card after protected openings without advancing the day', () => {
  const game = makeGame();
  addSpecialEncounter(game, 0, () => 0);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
  assert.equal(game.deck.length, 7);
  assert.equal(game.deck.filter(item => item.title === 'Special').length, 1);
  assert.equal(game.specialCards.length, 0);
  assert.equal(game.day, 1);
});

test('awards progress once on success, never on failure, and enforces the deadline', () => {
  const game = makeGame();
  game.deck[0] = card('First', 1, 2);
  resolveEncounter(game, 0, true);
  assert.equal(game.progress, 3);
  assert.equal(bossAvailable(game), true);
  assert.throws(() => resolveEncounter(game, 0, true));
  advanceDay(game);
  resolveEncounter(game, 0, false);
  assert.equal(game.progress, 3);
  while (game.day < boss.dayLimit) {
    advanceDay(game);
    resolveEncounter(game, 0, false);
  }
  assert.equal(bossAvailable(game), true);
  assert.throws(() => advanceDay(game));
});

test('a confirmed qualifying roll draws the first remaining Tyrant encounter after shuffling', () => {
  const game = makeGame();
  game.deck[0] = { ...game.deck[0], options: [{ ...game.deck[0].options[0], effect: 'next-tyrant-on-roll' }] };
  game.selectedOption = 0;
  setNextTyrantOnRoll(game, true);
  resolveEncounter(game, 0, false);
  addSpecialEncounter(game, 0, () => 0);
  const remaining = game.deck.slice(1);
  const firstTyrant = remaining.find(item => item.tyrantEncounter);
  advanceDay(game);
  assert.equal(game.deck[1], firstTyrant);
  assert.deepEqual(game.deck.slice(2), remaining.filter(item => item !== firstTyrant));
  assert.equal(game.nextTyrantOnRoll, false);
});

test('the roll effect requires confirmation and reports when no Tyrant encounter remains', () => {
  const game = makeGame();
  game.deck[0] = { ...game.deck[0], options: [{ ...game.deck[0].options[0], effect: 'next-tyrant-on-roll' }] };
  assert.throws(() => setNextTyrantOnRoll(game, true));
  game.selectedOption = 0;
  resolveEncounter(game, 0, true);
  const next = game.deck[1];
  advanceDay(game);
  assert.equal(game.deck[1], next);

  game.deck[1] = { ...game.deck[1], options: [{ ...game.deck[1].options[0], effect: 'next-tyrant-on-roll' }] };
  game.selectedOption = 0;
  resolveEncounter(game, 0, false);
  setNextTyrantOnRoll(game, true);
  game.deck = game.deck.filter((item, index) => index < game.day || !item.tyrantEncounter);
  assert.throws(() => advanceDay(game), /no Tyrant encounter left/);
  setNextTyrantOnRoll(game, false);
  advanceDay(game);
  assert.equal(game.day, 3);
});

test('identifies Tyrant cards in legacy saves only when the match is unambiguous', () => {
  const game = makeGame();
  delete game.tyrantEncountersIdentified;
  for (const encounter of game.deck) delete encounter.tyrantEncounter;
  assert.equal(identifyTyrantEncounters(game, boss), true);
  assert.equal(game.deck.filter(encounter => encounter.tyrantEncounter).length, 1);
  const ambiguous = makeGame();
  delete ambiguous.tyrantEncountersIdentified;
  for (const encounter of ambiguous.deck) delete encounter.tyrantEncounter;
  ambiguous.deck.push({ ...boss.bossCards[0] });
  assert.equal(identifyTyrantEncounters(ambiguous, boss), false);
  assert.equal(ambiguous.deck.some(encounter => encounter.tyrantEncounter), false);
});

test('restores the new effect to matching saved opening options without changing older cards', () => {
  const game = JSON.parse(JSON.stringify(makeGame()));
  const updatedOpening = JSON.parse(JSON.stringify(opening));
  updatedOpening[0].options[0].effect = 'next-tyrant-on-roll';
  updatedOpening[1].options[0].effect = 'next-tyrant-on-roll';
  updatedOpening[1].options[0].description = 'Changed description';
  restoreOpeningEffects(game, updatedOpening);
  assert.equal(game.deck[0].options[0].effect, 'next-tyrant-on-roll');
  assert.equal(game.deck[1].options[0].effect, undefined);
});

test('a recurring Tyrant encounter is shuffled into the undrawn deck after each outcome', () => {
  const recurringBoss = { ...boss, dayLimit: 7, bossCards: [{ ...card('Returning'), reshuffleAfterResolution: true }] };
  const game = createGame(recurringBoss, opening, [card('A'), card('B'), card('C')], [], () => 0);
  const encounter = game.deck.find(item => item.tyrantEncounter);
  game.deck = [...game.deck.slice(0, 3), encounter, ...game.deck.slice(3).filter(item => item !== encounter)];
  for (let day = 0; day < 3; day += 1) {
    resolveEncounter(game, 0, true);
    advanceDay(game);
  }
  const undrawn = game.deck.slice(game.day);
  resolveEncounter(game, 0, false, () => 0);
  assert.equal(game.deck[game.day - 1], encounter);
  assert.equal(game.deck.length, 8);
  assert.deepEqual(game.deck.slice(game.day).map(item => item.title).sort(), [...undrawn.map(item => item.title), 'Returning'].sort());
  assert.equal(game.deck.slice(game.day).filter(item => item.tyrantEncounter).length, 1);
  assert.throws(() => resolveEncounter(game, 0, true), /unresolved encounter/);

  const restored = JSON.parse(JSON.stringify(game));
  while (restored.deck[restored.day - 1].title !== 'Returning' || restored.resolved) {
    if (!restored.resolved) resolveEncounter(restored, 0, true);
    advanceDay(restored);
  }
  resolveEncounter(restored, 0, true, () => 0);
  assert.equal(restored.deck.slice(restored.day).filter(item => item.tyrantEncounter).length, 1);
  assert.equal(restored.deck.length, 9);
});

test('upgrades matching saved recurring encounters without adding duplicates on reload', () => {
  const recurringBoss = { ...boss, bossCards: [{ ...card('Returning'), reshuffleAfterResolution: true }] };
  const game = createGame(recurringBoss, opening, [card('A'), card('B')], [], () => 0);
  const encounter = game.deck.find(item => item.tyrantEncounter);
  delete encounter.reshuffleAfterResolution;
  delete encounter.tyrantEncounter;
  delete game.tyrantEncountersIdentified;
  assert.equal(identifyTyrantEncounters(game, recurringBoss), true);
  assert.equal(restoreTyrantReshuffles(game, recurringBoss, () => 0), true);
  assert.equal(encounter.reshuffleAfterResolution, true);
  assert.equal(game.deck.length, 6);

  game.deck = [...game.deck.slice(0, 3), encounter, ...game.deck.slice(3).filter(item => item !== encounter)];
  game.day = 4;
  game.resolved = true;
  delete encounter.reshuffleAfterResolution;
  assert.equal(restoreTyrantReshuffles(game, recurringBoss, () => 0), true);
  assert.equal(game.deck.slice(4).filter(item => item.tyrantEncounter).length, 1);
  assert.equal(restoreTyrantReshuffles(game, recurringBoss, () => 0), false);
  assert.equal(game.deck.slice(4).filter(item => item.tyrantEncounter).length, 1);
});

test('rejects impossible boss configurations', () => {
  assert.throws(() => createGame({ ...boss, dayLimit: 10 }, opening, [], []));
  assert.throws(() => createGame({ ...boss, dayLimit: 3 }, opening, [], []));
});

test('a linked deck is required regardless of Tyrant encounter cards', () => {
  assert.equal(isBossPlayable(boss), true);
  for (const deck of [undefined, '', '  ']) {
    const unlinked = { ...boss, deck };
    assert.equal(isBossPlayable(unlinked), false);
    assert.throws(() => createGame(unlinked, opening, [card('A'), card('B'), card('C')], []), /invalid settings/);
  }
});

test('bosses with a deck but no Tyrant encounters play without them', () => {
  for (const bossCards of [[], undefined]) {
    const cardlessBoss = { ...boss, bossCards };
    const encounters = [card('A'), card('B'), card('C')];
    assert.equal(isBossPlayable(cardlessBoss), true);
    for (const settings of [undefined, { includeTyrantEncounters: false }]) {
      const game = createGame(cardlessBoss, opening, encounters, [], () => 0, settings);
      assert.equal(game.includeTyrantEncounters, false);
      assert.equal(game.deck.length, boss.dayLimit);
      assert.ok(game.deck.slice(opening.length).every(item => encounters.includes(item)));
    }
    assert.throws(() => createGame(cardlessBoss, opening, encounters, [], () => 0, { includeTyrantEncounters: true }), /no Tyrant encounters/);
  }
});

test('bundled adventure data produces playable decks for every boss', async () => {
  const load = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const bosses = (await load('data/bosses.json')).bosses;
  const specialCards = (await load('data/special-encounters.json')).cards;
  assert.equal(new Set(bosses.map(item => item.portrait)).size, bosses.length);
  for (const configuredBoss of bosses) {
    assert.ok(Number.isInteger(configuredBoss.portrait) && configuredBoss.portrait >= 0 && configuredBoss.portrait <= 11);
    if (!isBossPlayable(configuredBoss)) continue;
    const deck = await load(configuredBoss.deck);
    const openingData = await load(deck.opening);
    const openingCards = selectOpeningCards(openingData);
    if (deck.name === 'Undertow') {
      assert.deepEqual(openingData.pools.map(pool => pool.length), [4, 4]);
      assert.equal(openingCards.length, 2);
    } else if (deck.name === 'Base set') {
      assert.equal(openingCards.length, 3);
    }
    const encounters = deck.cards;
    const game = createGame(configuredBoss, openingCards, encounters, specialCards);
    assert.equal(game.deck.length, configuredBoss.dayLimit);
    assert.equal(game.openingCount, openingCards.length);
    assert.deepEqual(JSON.parse(JSON.stringify(game)).deck.slice(0, openingCards.length).map(item => item.title), openingCards.map(item => item.title));
    assert.equal(game.deck.filter(encounter => encounter.tyrantEncounter).length, configuredBoss.bossCards?.length || 0);
    const withoutTyrant = createGame(configuredBoss, openingCards, encounters, specialCards, Math.random, { includeTyrantEncounters: false });
    assert.equal(withoutTyrant.deck.length, configuredBoss.dayLimit);
    assert.equal(withoutTyrant.deck.filter(encounter => encounter.tyrantEncounter).length, 0);
    assert.ok(withoutTyrant.deck.slice(openingCards.length).every(encounter => encounters.includes(encounter)));
    for (const encounter of [...game.deck, ...game.specialCards]) {
      assert.ok(encounter.title && encounter.description && encounter.options?.length);
      assert.ok(encounter.options.every(option => option.title && option.description));
    }
  }
});

test('top placement overrides protected openings and later shuffles preserve them', () => {
  const game = makeGame();
  game.specialCards = [card('Top'), card('Shuffled')];
  addSpecialEncounter(game, 0, () => 0, 'top');
  assert.deepEqual(game.deck.slice(0, 4).map(item => item.title), ['First', 'Top', 'Second', 'Third']);
  addSpecialEncounter(game, 0, () => 0, 'shuffle');
  assert.deepEqual(game.deck.slice(0, 4).map(item => item.title), ['First', 'Top', 'Second', 'Third']);
  assert.equal(game.boss.dayLimit, 6);
  assert.throws(() => addSpecialEncounter(game, 0, () => 0, 'top'), /not available/);
});

test('shuffle with next four includes only those cards and handles a short deck', () => {
  const game = makeGame();
  const before = game.deck.slice(1).map(item => item.title);
  addSpecialEncounter(game, 0, () => 0, 'top-four');
  assert.deepEqual(game.deck.slice(1, 6).map(item => item.title).sort(), [...before.slice(0, 4), 'Special'].sort());
  assert.deepEqual(game.deck.slice(6).map(item => item.title), before.slice(4));
  const short = makeGame();
  short.deck = short.deck.slice(0, 2);
  addSpecialEncounter(short, 0, () => 0, 'top-four');
  assert.deepEqual(short.deck.slice(1).map(item => item.title).sort(), ['Second', 'Special']);
});

test('Horror factory replaces the current encounter from the pool or the undrawn deck', () => {
  for (const inDeck of [false, true]) {
    const game = effectGame();
    const horror = card('Horror factory', 2);
    game.deck[0].options[0].effects = [{ id: 'horror', kind: 'special', card: horror.title, placement: 'replace' }];
    if (inDeck) game.deck.push(horror); else game.specialCards.push(horror);
    game.selectedOption = 0;
    const original = game.deck[0];
    applyEncounterEffect(game, 0);
    assert.equal(game.day, 1);
    assert.equal(game.progress, 0);
    assert.equal(game.deck[0].title, horror.title);
    assert.equal(game.replacedEncounters[0].card, original);
    assert.equal(game.deck.filter(item => item.title === horror.title).length, 1);
    assert.equal(game.specialCards.some(item => item.title === horror.title), false);
    assert.equal(game.selectedOption, null);
    resolveEncounter(game, 0, true);
    assert.equal(game.progress, 2);
  }
});

test('special effects reject missing cards and resolved replacements without mutating state', () => {
  const game = effectGame();
  game.deck[0].options[0].effects = [{ id: 'missing', kind: 'special', card: 'Missing', placement: 'replace' }];
  game.selectedOption = 0;
  const before = JSON.stringify(game);
  assert.throws(() => applyEncounterEffect(game, 0), /not available/);
  assert.equal(JSON.stringify(game), before);
  game.specialCards.push(card('Missing'));
  resolveEncounter(game, 0, true);
  const resolved = JSON.stringify(game);
  assert.throws(() => applyEncounterEffect(game, 0), /before recording/);
  assert.equal(JSON.stringify(game), resolved);
});

test('titles and temporary reminders persist, count only future encounters, and can be removed', () => {
  let game = effectGame();
  game.deck[0].options[0].effects = [
    { id: 'title', kind: 'title', name: 'Shepherd', description: 'Goats stay.' },
    { id: 'cave', kind: 'status', name: 'Cave', description: 'Extra points.', duration: 'encounters', count: 2 },
    { id: 'weight', kind: 'status', name: 'Weight', description: 'Weight limit.', duration: 'days', count: 1 }
  ];
  game.selectedOption = 0;
  for (let index = 0; index < 3; index += 1) applyEncounterEffect(game, index);
  assert.throws(() => applyEncounterEffect(game, 0), /already been applied/);
  resolveEncounter(game, 0, true);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(game.reminders.find(item => item.id === 'cave').remaining, 2);
  advanceDay(game);
  resolveEncounter(game, 0, false);
  assert.equal(game.reminders.find(item => item.id === 'cave').remaining, 1);
  assert.equal(game.reminders.some(item => item.id === 'weight'), false);
  advanceDay(game);
  resolveEncounter(game, 0, true);
  assert.deepEqual(game.reminders.map(item => item.id), ['title']);
  dismissReminder(game, 'title');
  assert.deepEqual(game.reminders, []);
});

test('next-battle reminders require explicit battle confirmation and support same-day Tyrant fights', () => {
  const game = effectGame();
  game.deck[0].options[0].effects = [{ id: 'poison', kind: 'status', name: 'Poisoned', description: 'Poison.', duration: 'battle', count: 1 }];
  game.selectedOption = 0;
  applyEncounterEffect(game, 0);
  resolveEncounter(game, 0, true, () => 0, { battleCompleted: true });
  assert.equal(game.reminders.length, 1);
  advanceDay(game);
  resolveEncounter(game, 0, true);
  assert.equal(game.reminders.length, 1);
  advanceDay(game);
  resolveEncounter(game, 0, false, () => 0, { battleCompleted: true });
  assert.equal(game.reminders.length, 0);

  const bossFight = effectGame();
  bossFight.deck[0].options[0].effects = [{ id: 'bot', kind: 'status', name: 'Bot', description: 'Friendly bot.', duration: 'battle', count: 1 }];
  bossFight.selectedOption = 0;
  applyEncounterEffect(bossFight, 0);
  completeReminderBattles(bossFight);
  assert.equal(bossFight.reminders.length, 0);
});

test('existing saved games retain their original special controls and cannot apply new effects', () => {
  const game = effectGame();
  delete game.undertowEffects;
  delete game.reminders;
  delete game.appliedEffects;
  delete game.replacedEncounters;
  game.deck[0].options[0].effects = [{ id: 'title', kind: 'title', name: 'Title' }];
  game.selectedOption = 0;
  assert.throws(() => applyEncounterEffect(game, 0), /available effect/);
  assert.throws(() => addSpecialEncounter(game, 0, () => 0, 'top'), /not available/);
  addSpecialEncounter(game, 0, () => 0);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
});

test('Undertow effect references point to available special cards and retain conditional prompts', async () => {
  const undertow = JSON.parse(await readFile(new URL('data/decks/Undertow.json', import.meta.url), 'utf8'));
  const specials = JSON.parse(await readFile(new URL('data/special-encounters.json', import.meta.url), 'utf8')).cards;
  const effects = undertow.cards.flatMap(item => item.options.flatMap(option => option.effects || []));
  for (const effect of effects.filter(item => item.kind === 'special')) {
    assert.ok(specials.some(item => item.title === effect.card), effect.card);
  }
  assert.ok(effects.find(item => item.id === 'good-shepherd').condition);
  assert.ok(effects.find(item => item.id === 'built-bot').condition);
});

test('bundled Undertow options apply their specific deck and status effects', async () => {
  const undertow = JSON.parse(await readFile(new URL('data/decks/Undertow.json', import.meta.url), 'utf8'));
  const specials = JSON.parse(await readFile(new URL('data/special-encounters.json', import.meta.url), 'utf8')).cards;
  const cave = effectGame();
  cave.specialCards = structuredClone(specials);
  cave.deck[0] = structuredClone(undertow.cards.find(item => item.title === 'Right down the middle'));
  cave.selectedOption = 0;
  const next = cave.deck.slice(1, 5).map(item => item.title);
  applyEncounterEffect(cave, 0, () => 0);
  applyEncounterEffect(cave, 1);
  assert.deepEqual(cave.deck.slice(1, 6).map(item => item.title).sort(), [...next, 'Ebonite Doorway'].sort());
  assert.equal(cave.reminders[0].remaining, 2);
  assert.throws(() => applyEncounterEffect(cave, 0), /already been applied/);

  const siren = effectGame();
  siren.specialCards = structuredClone(specials);
  siren.deck[0] = structuredClone(undertow.cards.find(item => item.title === 'Unsettling origin'));
  siren.selectedOption = 1;
  applyEncounterEffect(siren, 0);
  assert.equal(siren.deck[1].title, 'Research and Development');
  assert.equal(siren.deck[2].title, 'Second');
});