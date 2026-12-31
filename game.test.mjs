import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addSpecialEncounter, advanceDay, bossAvailable, createGame, resolveEncounter } from './game.mjs';

const card = (title, progressPoints = 1, optionProgress = 0) => ({
  title, description: title, progressPoints,
  options: [{ title: 'Choose', description: 'Choose', progressPoints: optionProgress }]
});
const opening = [card('First'), card('Second'), card('Third')];
const boss = { name: 'Boss', dayLimit: 6, requiredProgress: 3, bossCards: [card('Boss card')] };
const makeGame = () => createGame(boss, opening, [card('A'), card('B'), card('C')], [card('Special')], () => 0);

test('builds a full deck with ordered opening and boss encounter', () => {
  const game = makeGame();
  assert.equal(game.deck.length, 6);
  assert.deepEqual(game.deck.slice(0, 3).map(item => item.title), ['First', 'Second', 'Third']);
  assert.equal(game.deck.filter(item => item.title === 'Boss card').length, 1);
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

test('rejects impossible boss configurations', () => {
  assert.throws(() => createGame({ ...boss, dayLimit: 10 }, opening, [], []));
  assert.throws(() => createGame({ ...boss, dayLimit: 3 }, opening, [], []));
});

test('bundled adventure data produces playable decks for every boss', async () => {
  const load = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const bosses = (await load('data/bosses.json')).bosses;
  const openingCards = (await load('data/opening.json')).cards;
  const specialCards = (await load('data/special-encounters.json')).cards;
  assert.equal(openingCards.length, 3);
  for (const configuredBoss of bosses) {
    const encounters = (await load(configuredBoss.deck)).cards;
    const game = createGame(configuredBoss, openingCards, encounters, specialCards);
    assert.equal(game.deck.length, configuredBoss.dayLimit);
    for (const encounter of [...game.deck, ...game.specialCards]) {
      assert.ok(encounter.title && encounter.description && encounter.options?.length);
      assert.ok(encounter.options.every(option => option.title && option.description));
    }
  }
});