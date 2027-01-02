export const SAVE_VERSION = 1;

export function performGameAction(game, label, action) {
  const { undo, ...current } = game;
  const before = structuredClone(current);
  const next = structuredClone(current);
  action(next);
  next.undo = { label, game: before };
  return next;
}

export function undoGameAction(game) {
  if (!game.undo?.game) throw new Error('There is no action to undo.');
  return structuredClone(game.undo.game);
}

export function expiringReminders(game) {
  return (game.reminders || []).filter(reminder =>
    reminder.kind === 'status' && reminder.originDay < game.day &&
    (reminder.duration === 'encounters' || reminder.duration === 'days') && reminder.remaining <= 1);
}

export function battleReminders(game) {
  return (game.reminders || []).filter(reminder => reminder.duration === 'battle');
}

export function rewardChecklist(game) {
  if (!game.resolved) return [];
  const card = game.deck[game.day - 1];
  const option = card?.options?.[game.selectedOption];
  return [
    ...(card?.reward ? [{ id: 'card', label: card.reward }] : []),
    ...(option?.reward ? [{ id: 'option', label: option.reward }] : [])
  ];
}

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

export function selectOpeningCards(data, random = Math.random) {
  const validCard = card => card && typeof card.title === 'string' && card.title.trim() &&
    typeof card.description === 'string' && Array.isArray(card.options) && card.options.length > 0 &&
    card.options.every(option => option && typeof option.title === 'string' && option.title.trim() && typeof option.description === 'string');
  if (Array.isArray(data?.cards) && data.pools === undefined && data.cards.length && data.cards.every(validCard)) {
    return [...data.cards];
  }
  if (Array.isArray(data?.pools) && data.cards === undefined && data.pools.length &&
      data.pools.every(pool => Array.isArray(pool) && pool.length && pool.every(validCard))) {
    return data.pools.map(pool => {
      const value = random();
      if (typeof value !== 'number' || value < 0 || value >= 1 || !Number.isFinite(value)) {
        throw new Error('The opening card random value is invalid.');
      }
      return pool[Math.floor(value * pool.length)];
    });
  }
  throw new Error('The opening encounter data is invalid.');
}

export function createGame(boss, openingCards, encounterCards, specialCards, random = Math.random, { includeTyrantEncounters = hasTyrantEncounters(boss), deckName } = {}) {
  if (!boss || !Number.isInteger(boss.dayLimit) || boss.dayLimit < openingCards.length ||
      !Number.isInteger(boss.requiredProgress) || boss.requiredProgress < 0 || !isBossPlayable(boss) ||
      typeof includeTyrantEncounters !== 'boolean' || (deckName !== undefined && deckName !== null && (typeof deckName !== 'string' || !deckName.trim()))) {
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
    boss: { name: boss.name, dayLimit: boss.dayLimit, requiredProgress: boss.requiredProgress, ...(deckName !== undefined ? { deckName: deckName === null ? null : deckName.trim() } : {}) },
    deck: [...openingCards.map(card => ({ ...card, openingEncounter: true })), ...shuffle([...tyrantCards.map(card => ({ ...card, tyrantEncounter: true })), ...encounters], random)],
    includeTyrantEncounters,
    tyrantEncountersIdentified: true,
    openingCount: openingCards.length,
    specialCards: [...specialCards],
    undertowEffects: true,
    reminders: [],
    appliedEffects: [],
    replacedEncounters: [],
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
  const protectedEnd = protectedOpeningEnd(game);
  game.deck = [
    ...game.deck.slice(0, protectedEnd),
    ...shuffle([...game.deck.slice(protectedEnd), { ...card }], random)
  ];
}

function protectedOpeningEnd(game) {
  if (!game.undertowEffects) return Math.max(game.day, game.openingCount);
  const lastOpening = game.deck.reduce((last, card, index) =>
    index >= game.day && card.openingEncounter ? index + 1 : last, game.day);
  return lastOpening;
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

export function resolveEncounter(game, optionIndex, success, random = Math.random, { battleCompleted = false } = {}) {
  const card = game.deck[game.day - 1];
  if (game.result || game.resolved || !card || !Number.isInteger(optionIndex) || !card.options?.[optionIndex] ||
      typeof battleCompleted !== 'boolean') {
    throw new Error('Choose an option on an unresolved encounter first.');
  }
  if (game.selectedOption !== optionIndex) game.nextTyrantOnRoll = false;
  game.selectedOption = optionIndex;
  game.resolved = true;
  game.outcome = success ? 'success' : 'failure';
  game.rewardChecks = {};
  if (success) {
    game.progress += (Number(card.progressPoints) || 0) + (Number(card.options[optionIndex].progressPoints) || 0);
  }
  if (game.undertowEffects) {
    game.reminders = game.reminders.filter(reminder => {
      if (reminder.originDay >= game.day || reminder.kind !== 'status') return true;
      if (reminder.duration === 'encounters' || reminder.duration === 'days' ||
          (reminder.duration === 'battle' && battleCompleted)) reminder.remaining -= 1;
      return reminder.remaining > 0;
    });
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
  game.rewardChecks = {};
}

export function addSpecialEncounter(game, specialIndex, random = Math.random, placement = 'shuffle') {
  if (game.result || !Number.isInteger(specialIndex) || !game.specialCards[specialIndex]) {
    throw new Error('This special encounter is not available.');
  }
  if (!['shuffle', 'top', 'top-four'].includes(placement) || (!game.undertowEffects && placement !== 'shuffle')) {
    throw new Error('This placement is not available.');
  }
  const [card] = game.specialCards.splice(specialIndex, 1);
  insertSpecialEncounter(game, card, placement, random);
}

function insertSpecialEncounter(game, card, placement, random) {
  if (placement === 'top') {
    game.deck.splice(game.day, 0, card);
  } else if (placement === 'top-four') {
    game.deck.splice(game.day, 4, ...shuffle([card, ...game.deck.slice(game.day, game.day + 4)], random));
  } else {
    const protectedEnd = protectedOpeningEnd(game);
    game.deck = [...game.deck.slice(0, protectedEnd), ...shuffle([...game.deck.slice(protectedEnd), card], random)];
  }
}

export function applyEncounterEffect(game, effectIndex, random = Math.random) {
  const card = game.deck[game.day - 1];
  const option = card?.options?.[game.selectedOption];
  const effect = option?.effects?.[effectIndex];
  if (!game.undertowEffects || game.result || !Number.isInteger(effectIndex) || !effect) {
    throw new Error('Select an encounter option with an available effect first.');
  }
  const key = `${game.day}:${effect.id}`;
  if (game.appliedEffects.includes(key)) throw new Error('This effect has already been applied.');
  if (effect.kind === 'title' || effect.kind === 'status') {
    if (game.reminders.some(reminder => reminder.id === effect.id)) throw new Error('This reminder is already active.');
    game.reminders.push({ ...effect, originDay: game.day, remaining: effect.count });
  } else if (effect.kind === 'special') {
    if (!['shuffle', 'top', 'top-four', 'replace'].includes(effect.placement)) throw new Error('This special encounter placement is invalid.');
    if (effect.placement === 'replace' && game.resolved) throw new Error('Replace this encounter before recording its outcome.');
    const deckIndex = game.deck.findIndex((candidate, index) => index >= game.day && candidate.title === effect.card);
    const poolIndex = game.specialCards.findIndex(candidate => candidate.title === effect.card);
    if (deckIndex === -1 && poolIndex === -1) throw new Error(`${effect.card} is not available in the undrawn deck or special pool.`);
    const [special] = deckIndex !== -1 ? game.deck.splice(deckIndex, 1) : game.specialCards.splice(poolIndex, 1);
    if (effect.placement === 'replace') {
      game.replacedEncounters.push({ day: game.day, card, selectedOption: game.selectedOption });
      game.deck[game.day - 1] = special;
      game.selectedOption = null;
      game.viewPage = 0;
      game.nextTyrantOnRoll = false;
    } else {
      insertSpecialEncounter(game, special, effect.placement, random);
    }
  } else {
    throw new Error('This encounter effect is invalid.');
  }
  game.appliedEffects.push(key);
}

export function dismissReminder(game, id) {
  if (!game.undertowEffects || game.result) throw new Error('Reminders are not available.');
  const index = game.reminders.findIndex(reminder => reminder.id === id);
  if (index === -1) throw new Error('This reminder is not active.');
  game.reminders.splice(index, 1);
}

export function completeReminderBattles(game) {
  if (!game.undertowEffects || game.result) throw new Error('Reminders are not available.');
  const eligible = game.reminders.some(reminder => reminder.duration === 'battle');
  if (!eligible) throw new Error('There are no next-battle reminders ready to complete.');
  game.reminders = game.reminders.filter(reminder => reminder.duration !== 'battle');
}

export function bossAvailable(game) {
  return !game.result && game.resolved && game.day <= game.boss.dayLimit && game.progress >= game.boss.requiredProgress;
}