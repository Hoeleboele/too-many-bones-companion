export const SAVE_VERSION = 1;

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

export function createGame(boss, openingCards, encounterCards, specialCards, random = Math.random) {
  if (!boss || !Number.isInteger(boss.dayLimit) || boss.dayLimit < openingCards.length ||
      !Number.isInteger(boss.requiredProgress) || boss.requiredProgress < 0 || !Array.isArray(boss.bossCards)) {
    throw new Error('The selected boss has invalid settings.');
  }
  const needed = boss.dayLimit - openingCards.length - boss.bossCards.length;
  if (needed < 0 || needed > encounterCards.length) {
    throw new Error('The selected boss does not have enough room or encounter cards for its day limit.');
  }
  const encounters = shuffle(encounterCards, random).slice(0, needed);
  return {
    version: SAVE_VERSION,
    boss: { name: boss.name, dayLimit: boss.dayLimit, requiredProgress: boss.requiredProgress },
    deck: [...openingCards, ...shuffle([...boss.bossCards, ...encounters], random)],
    openingCount: openingCards.length,
    specialCards: [...specialCards],
    day: 1,
    progress: 0,
    viewPage: 0,
    selectedOption: null,
    resolved: false,
    outcome: null,
    result: null
  };
}

export function resolveEncounter(game, optionIndex, success) {
  const card = game.deck[game.day - 1];
  if (game.result || game.resolved || !card || !Number.isInteger(optionIndex) || !card.options?.[optionIndex]) {
    throw new Error('Choose an option on an unresolved encounter first.');
  }
  game.selectedOption = optionIndex;
  game.resolved = true;
  game.outcome = success ? 'success' : 'failure';
  if (success) {
    game.progress += (Number(card.progressPoints) || 0) + (Number(card.options[optionIndex].progressPoints) || 0);
  }
}

export function advanceDay(game) {
  if (game.result || !game.resolved || game.day >= game.boss.dayLimit || game.day >= game.deck.length) {
    throw new Error('The next day is not available.');
  }
  game.day += 1;
  game.viewPage = 0;
  game.selectedOption = null;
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