import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addSpecialEncounter, advanceDay, bossAvailable, createGame, identifyTyrantEncounters, isBossPlayable, resolveEncounter, restoreOpeningEffects, restoreTyrantReshuffles, setNextTyrantOnRoll } from './game.mjs';

const card = (title, progressPoints = 1, optionProgress = 0) => ({
  title, description: title, progressPoints,
  options: [{ title: 'Choose', description: 'Choose', progressPoints: optionProgress }]
});
const opening = [card('First'), card('Second'), card('Third')];
const boss = { name: 'Boss', deck: 'data/decks/base-set.json', dayLimit: 6, requiredProgress: 3, bossCards: [card('Boss card')] };
const makeGame = () => createGame(boss, opening, [card('A'), card('B'), card('C')], [card('Special')], () => 0);

test('builds a full deck with ordered opening and boss encounter', () => {
  const game = makeGame();
  assert.equal(game.deck.length, 6);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
  assert.equal(game.deck.filter(item => item.title === 'Boss card').length, 1);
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
  const openingCards = (await load('data/opening.json')).cards;
  const specialCards = (await load('data/special-encounters.json')).cards;
  assert.equal(openingCards.length, 3);
  assert.equal(new Set(bosses.map(item => item.portrait)).size, bosses.length);
  const kingIndex = bosses.findIndex(item => item.id === 'Goblin King');
  assert.notEqual(kingIndex, -1);
  assert.equal(bosses[kingIndex + 1]?.id, 'Goblin Queen');
  assert.equal(bosses[kingIndex + 1].deck, bosses[kingIndex].deck);
  for (const configuredBoss of bosses) {
    assert.ok(Number.isInteger(configuredBoss.portrait) && configuredBoss.portrait >= 0 && configuredBoss.portrait <= 11);
    if (!isBossPlayable(configuredBoss)) continue;
    const encounters = (await load(configuredBoss.deck)).cards;
    const game = createGame(configuredBoss, openingCards, encounters, specialCards);
    assert.equal(game.deck.length, configuredBoss.dayLimit);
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