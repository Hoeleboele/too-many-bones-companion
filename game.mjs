export const SAVE_VERSION = 1;

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

export function isBossPlayable(boss) {
  return typeof boss?.deck === 'string' && boss.deck.trim().length > 0;
}

export function hasTyrantEncounters(boss) {
  return Array.isArray(boss?.bossCards) && boss.bossCards.length > 0;
}

export function createGame(boss, openingCards, encounterCards, specialCards, random = Math.random, { includeTyrantEncounters = hasTyrantEncounters(boss) } = {}) {
  if (!boss || !Number.isInteger(boss.dayLimit) || boss.dayLimit < openingCards.length ||
      !Number.isInteger(boss.requiredProgress) || boss.requiredProgress < 0 || !isBossPlayable(boss) ||
      typeof includeTyrantEncounters !== 'boolean') {
    throw new Error('The selected boss has invalid settings.');
  }
  if (includeTyrantEncounters && !hasTyrantEncounters(boss)) {
    throw new Error('The selected boss has no Tyrant encounters to include.');
  }
  const tyrantCards = includeTyrantEncounters ? boss.bossCards : [];
  const needed = boss.dayLimit - openingCards.length - tyrantCards.length;
  if (needed < 0 || needed > encounterCards.length) {
    throw new Error('The selected boss does not have enough room or encounter cards for its day limit.');
  }
  const encounters = shuffle(encounterCards, random).slice(0, needed);
  return {
    version: SAVE_VERSION,
    boss: { name: boss.name, dayLimit: boss.dayLimit, requiredProgress: boss.requiredProgress },
    deck: [...openingCards, ...shuffle([...tyrantCards.map(card => ({ ...card, tyrantEncounter: true })), ...encounters], random)],
    includeTyrantEncounters,
    tyrantEncountersIdentified: true,
    openingCount: openingCards.length,
    specialCards: [...specialCards],
    day: 1,
    progress: 0,
    viewPage: 0,
    selectedOption: null,
    nextTyrantOnRoll: false,
    resolved: false,
    outcome: null,
    result: null
  };
}

function encounterData(card) {
  const { tyrantEncounter, reshuffleAfterResolution, ...data } = card;
  return JSON.stringify(data);
}

export function identifyTyrantEncounters(game, boss) {
  if (game.tyrantEncountersIdentified) return true;
  if (!Array.isArray(boss?.bossCards)) return false;
  const remaining = [...boss.bossCards];
  const matches = [];
  for (let index = game.openingCount; index < game.deck.length; index += 1) {
    const card = game.deck[index];
    const matching = remaining.findIndex(bossCard => encounterData(bossCard) === encounterData(card));
    if (matching !== -1) {
      if (game.deck.filter(candidate => encounterData(candidate) === encounterData(card)).length !==
          boss.bossCards.filter(candidate => encounterData(candidate) === encounterData(card)).length) return false;
      matches.push(index);
      remaining.splice(matching, 1);
    }
  }
  if (remaining.length) return false;
  for (const index of matches) game.deck[index].tyrantEncounter = true;
  game.tyrantEncountersIdentified = true;
  return true;
}

function returnEncounterToDeck(game, card, random) {
  const protectedEnd = Math.max(game.day, game.openingCount);
  game.deck = [
    ...game.deck.slice(0, protectedEnd),
    ...shuffle([...game.deck.slice(protectedEnd), { ...card }], random)
  ];
}

export function restoreTyrantReshuffles(game, boss, random = Math.random) {
  if (!game.tyrantEncountersIdentified || !Array.isArray(boss?.bossCards)) return false;
  let changed = false;
  for (const bossCard of boss.bossCards.filter(card => card.reshuffleAfterResolution)) {
    const matches = game.deck.flatMap((card, index) =>
      card.tyrantEncounter && encounterData(card) === encounterData(bossCard) ? [index] : []);
    const oldMatches = matches.filter(index => game.deck[index].reshuffleAfterResolution !== true);
    if (!oldMatches.length) continue;
    for (const index of oldMatches) game.deck[index].reshuffleAfterResolution = true;
    changed = true;
    const resolvedIndex = oldMatches.find(index => index < game.day - 1 || (index === game.day - 1 && game.resolved));
    if (resolvedIndex !== undefined && !matches.some(index => index >= game.day)) {
      returnEncounterToDeck(game, game.deck[resolvedIndex], random);
    }
  }
  return changed;
}

export function restoreOpeningEffects(game, openingCards) {
  for (const [index, card] of openingCards.entries()) {
    const savedCard = game.deck[index];
    if (savedCard?.title !== card.title) continue;
    for (const [optionIndex, option] of (card.options || []).entries()) {
      const { effect, ...original } = option;
      const savedOption = savedCard.options?.[optionIndex];
      if (effect === 'next-tyrant-on-roll' && savedOption &&
          JSON.stringify(savedOption) === JSON.stringify(original)) savedOption.effect = effect;
    }
  }
}

export function setNextTyrantOnRoll(game, enabled) {
  const option = game.deck[game.day - 1]?.options?.[game.selectedOption];
  if (game.result || typeof enabled !== 'boolean' || option?.effect !== 'next-tyrant-on-roll') {
    throw new Error('Select the encounter option before recording this roll.');
  }
  if (enabled && !game.tyrantEncountersIdentified) {
    throw new Error('Tyrant encounters could not be identified in this saved adventure.');
  }
  game.nextTyrantOnRoll = enabled;
}

export function resolveEncounter(game, optionIndex, success, random = Math.random) {
  const card = game.deck[game.day - 1];
  if (game.result || game.resolved || !card || !Number.isInteger(optionIndex) || !card.options?.[optionIndex]) {
    throw new Error('Choose an option on an unresolved encounter first.');
  }
  if (game.selectedOption !== optionIndex) game.nextTyrantOnRoll = false;
  game.selectedOption = optionIndex;
  game.resolved = true;
  game.outcome = success ? 'success' : 'failure';
  if (success) {
    game.progress += (Number(card.progressPoints) || 0) + (Number(card.options[optionIndex].progressPoints) || 0);
  }
  if (card.reshuffleAfterResolution) returnEncounterToDeck(game, card, random);
}

export function advanceDay(game) {
  if (game.result || !game.resolved || game.day >= game.boss.dayLimit || game.day >= game.deck.length) {
    throw new Error('The next day is not available.');
  }
  if (game.nextTyrantOnRoll) {
    const index = game.deck.findIndex((card, index) => index >= game.day && card.tyrantEncounter);
    if (index === -1) throw new Error('There is no Tyrant encounter left in the deck. Clear the roll confirmation to draw the next encounter.');
    const [card] = game.deck.splice(index, 1);
    game.deck.splice(game.day, 0, card);
  }
  game.day += 1;
  game.viewPage = 0;
  game.selectedOption = null;
  game.nextTyrantOnRoll = false;
  game.resolved = false;
  game.outcome = null;
}

export function addSpecialEncounter(game, specialIndex, random = Math.random) {
  if (game.result || !Number.isInteger(specialIndex) || !game.specialCards[specialIndex]) {
    throw new Error('This special encounter is not available.');
  }
  const [card] = game.specialCards.splice(specialIndex, 1);
  const protectedEnd = Math.max(game.day, game.openingCount);
  game.deck = [
    ...game.deck.slice(0, protectedEnd),
    ...shuffle([...game.deck.slice(protectedEnd), card], random)
  ];
}

export function bossAvailable(game) {
  return !game.result && game.resolved && game.day <= game.boss.dayLimit && game.progress >= game.boss.requiredProgress;
}