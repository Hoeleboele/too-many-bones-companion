import { SAVE_VERSION, addSpecialEncounter, advanceDay, bossAvailable, createGame, hasTyrantEncounters, identifyTyrantEncounters, isBossPlayable, resolveEncounter, restoreOpeningEffects, restoreTyrantReshuffles, setNextTyrantOnRoll } from './game.mjs';

const root = document.querySelector('#app');
const notice = document.querySelector('#notice');
const storageKey = 'tmb-encounter-companion-v1';
let bosses = [];
let openingCards = [];
let specialCards = [];
let game = null;
let page = 0;
let selectedOption = null;
let modal = null;
let noticeTimer;
let setupView = 'landing';
let setupBoss = null;
let includeTyrantEncounters = true;
let gameView = 'encounter';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const plural = (number, singular, pluralForm = `${singular}s`) => `${number} ${number === 1 ? singular : pluralForm}`;
const portraitAttribute = portrait => Number.isInteger(portrait) && portrait >= 0 && portrait <= 11 ? ` data-portrait="${portrait}"` : '';

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
  return response.json();
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(game));
  } catch {
    showNotice('Your browser could not save this adventure.');
  }
}

function showNotice(message) {
  notice.textContent = message;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 3500);
}

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored?.version === SAVE_VERSION && stored.boss && Array.isArray(stored.deck) &&
        Array.isArray(stored.specialCards) && Number.isInteger(stored.day) && stored.deck[stored.day - 1]) {
      game = stored;
      const boss = bosses.find(boss => boss.name === game.boss.name);
      identifyTyrantEncounters(game, boss);
      if (restoreTyrantReshuffles(game, boss)) save();
      restoreOpeningEffects(game, openingCards);
      page = Number.isInteger(game.viewPage) ? game.viewPage : 0;
      selectedOption = game.selectedOption;
      gameView = game.resolved ? 'map' : 'encounter';
    }
  } catch {
    showNotice('The saved adventure could not be loaded.');
  }
}

function renderSetup() {
  const firstPlayable = bosses.findIndex(isBossPlayable);
  if (setupBoss === null) setupBoss = firstPlayable;
  const boss = bosses[setupBoss];
  const hasCards = hasTyrantEncounters(boss);
  const portrait = portraitAttribute(boss?.portrait);
  if (setupView === 'landing') {
    root.innerHTML = `
      <section class="setup-main setup-landing">
        <div class="overline">A NEW ADVENTURE</div>
        <h1>Choose your Tyrant<span class="heading-dot">.</span></h1>
        <p class="setup-intro">Every journey starts with a worthy adversary.</p>
        <div class="setup-preview">
          <span class="boss-portrait preview-portrait"${portrait} aria-hidden="true"></span>
          <div><span class="field-label">YOUR ADVERSARY</span><strong>${escape(boss?.name || 'No Tyrant available')}</strong><button class="button outline" data-action="choose-boss">Select a boss</button></div>
        </div>
        <div id="boss-details"></div>
        <div class="setup-actions">
          <label class="setup-deck-option"><input id="include-tyrant-encounters" type="checkbox" ${hasCards && includeTyrantEncounters ? 'checked' : ''} ${hasCards ? '' : 'disabled'}><span><strong>Use Tyrant cards</strong><small>${hasCards ? 'Include Tyrant encounters in the deck.' : 'No Tyrant encounters available for this boss.'}</small></span></label>
          <button class="button primary" data-action="start" ${firstPlayable === -1 ? 'disabled' : ''}>BEGIN ADVENTURE ${icon('arrow-right')}</button>
        </div>
      </section>`;
    updateBossDetails();
    return;
  }
  root.innerHTML = `
    <section class="setup-main selection-screen">
        <div class="selection-heading"><div><div class="overline">THE ADVERSARY</div><h1>Choose a boss<span class="heading-dot">.</span></h1></div><button class="button text-button" data-action="cancel-boss">Back</button></div>
        <fieldset class="boss-selection"><legend class="field-label">TYRANT</legend><div class="boss-grid">${bosses.map((boss, index) => {
          const available = isBossPlayable(boss);
          const portrait = portraitAttribute(boss.portrait);
          return `<label class="boss-tile${available ? '' : ' unavailable'}"><input type="radio" name="boss" value="${index}" ${index === setupBoss ? 'checked' : ''} ${available ? '' : 'disabled'}><span class="boss-tile-content"><span class="boss-portrait"${portrait} aria-hidden="true"></span><span class="boss-tile-info"><strong>${escape(boss.name)}</strong><small>${available ? (hasTyrantEncounters(boss) ? 'AVAILABLE' : 'AVAILABLE · NO TYRANT CARDS') : 'COMING SOON'}</small></span></span></label>`;
        }).join('')}</div></fieldset>
        <div id="boss-details"></div>
        <button class="button primary wide" data-action="confirm-boss" ${firstPlayable === -1 ? 'disabled' : ''}>CONFIRM BOSS SELECTION ${icon('arrow-right')}</button>
    </section>`;
  root.querySelector('.boss-selection').addEventListener('change', updateBossDetails);
  updateBossDetails();
}

function updateBossDetails() {
  const selection = root.querySelector('input[name="boss"]:checked');
  const boss = bosses[selection ? Number(selection.value) : setupBoss];
  if (!boss) {
    root.querySelector('#boss-details').innerHTML = '<p class="boss-subtitle">No Tyrants are available yet.</p>';
    return;
  }
  root.querySelector('#boss-details').innerHTML = `<div class="boss-lore"><strong class="boss-detail-name">${escape(boss.name)}</strong><p class="boss-subtitle">${escape(boss.subtitle || 'Your next adversary')}</p></div><div class="setup-stats"><div><span>TIME LIMIT</span><strong>${escape(boss.dayLimit)} <small>DAYS</small></strong></div><div><span>PROGRESS NEEDED</span><strong>${escape(boss.requiredProgress)} <small>POINTS</small></strong></div></div>`;
}

function renderGame() {
  const card = game.deck[game.day - 1];
  const options = card.options || [];
  page = Math.max(0, Math.min(page, options.length));
  const option = page > 0 ? options[page - 1] : null;
  const chosen = selectedOption !== null ? options[selectedOption] : null;
  const ready = bossAvailable(game);
  const deadline = game.resolved && game.day >= game.boss.dayLimit;
  const progressPercent = game.boss.requiredProgress ? Math.min(100, game.progress / game.boss.requiredProgress * 100) : 100;
  const dayPercent = Math.min(100, game.day / game.boss.dayLimit * 100);
  const label = game.result === 'victory' ? 'TYRANT DEFEATED' : game.result === 'defeat' ? 'ADVENTURE ENDED' : deadline && !ready ? 'TIME HAS RUN OUT' : ready ? 'TYRANT AVAILABLE' : 'ADVENTURE IN PROGRESS';
  const steps = Math.max(game.boss.requiredProgress, game.progress);
  const bossPortrait = bosses.find(boss => boss.name === game.boss.name)?.portrait;
  const portrait = portraitAttribute(bossPortrait);
  root.innerHTML = `
    <section class="status-strip" aria-label="Adventure status">
      <div class="status-title"><div class="status-boss"><span class="boss-portrait status-portrait"${portrait} aria-hidden="true"></span><div><span>YOUR TYRANT</span><strong>${escape(game.boss.name)}</strong></div></div><button class="button text-button" data-action="reset">${icon('rotate-ccw')} New adventure</button></div>
      <div class="status-meters">
        <div><div class="progress-label"><span>DAY</span><strong>${game.day} <small>/ ${game.boss.dayLimit}</small></strong></div><div class="progress-track"><div style="width:${dayPercent}%"></div></div></div>
        <div><div class="progress-label"><span>PROGRESS</span><strong>${game.progress} <small>/ ${game.boss.requiredProgress}</small></strong></div><div class="progress-track"><div style="width:${progressPercent}%"></div></div></div>
      </div>
      <div class="status-rewards"><span>ENCOUNTER REWARDS</span><strong>+${Number(card.progressPoints) || 0} progress · ${escape(card.reward || 'No card reward')}</strong>${chosen ? `<strong>Selected: ${escape(chosen.title)} · +${Number(chosen.progressPoints) || 0} progress · ${escape(chosen.reward || 'No option reward')}</strong>` : ''}</div>
    </section>
    ${gameView === 'map' ? `
      <section class="map-panel" aria-label="Journey progress">
        <div class="map-heading"><div><div class="overline">THE ROAD AHEAD</div><h2>Journey progress</h2></div><button class="button text-button" data-action="show-encounter">View encounter</button></div>
        <div class="journey-status"><span class="status-dot ${ready ? 'ready' : ''}"></span>${label}</div>
        <div class="map-scroll" tabindex="0" aria-label="Progress path">
          <div class="map-path">${Array.from({ length: steps + 1 }, (_, index) => {
            const step = steps - index;
            return `<div class="map-row"><span class="map-node${step === game.progress ? ' current' : ''}${step < game.progress ? ' completed' : ''}" ${step === game.progress ? 'aria-current="step"' : ''}>${step}</span></div>`;
          }).join('')}</div>
        </div>
        <div class="map-actions">
          ${game.resolved ? `<p class="map-outcome">${game.outcome === 'success' ? 'Encounter succeeded' : 'Encounter failed'} · ${escape(chosen?.title || '')}</p>` : '<p class="map-outcome">Resolve the current encounter to continue.</p>'}
          ${ready ? `<button class="button boss-button wide" data-action="boss">${icon('swords')} Face the Tyrant</button>` : ''}
          ${!game.result && !deadline ? `<button class="button primary wide" data-action="advance" ${!game.resolved ? 'disabled' : ''}>DRAW NEXT CARD ${icon('arrow-right')}</button>` : ''}
        </div>
      </section>` : `
      <section class="encounter-panel" aria-label="Current encounter">
        <div class="panel-label"><span>DAY ${String(game.day).padStart(2, '0')} <b>/</b> ${page === 0 ? 'THE STORY' : `OPTION ${page} OF ${options.length}`}</span><button class="button text-button" data-action="show-map">View journey</button></div>
        <div class="encounter-body">
          <div class="card-kicker"><span>${page === 0 ? 'THE ENCOUNTER' : `OPTION ${String(page).padStart(2, '0')}`}</span><span>${option ? escape(option.type || 'Encounter').toUpperCase() : 'THE STORY'}</span></div>
          <h2>${escape(card.title)}</h2>
          ${option ? `<div class="option-title">${escape(option.title)}</div>` : ''}
          <div class="card-divider"><span></span><i></i><span></span></div>
          <div class="reading-area">
            <button class="page-arrow previous-arrow" data-action="previous" aria-label="Previous encounter page" ${page === 0 ? 'disabled' : ''}><span aria-hidden="true">&#8592;</span></button>
            <p class="card-description">${escape(option ? option.description : card.description)}</p>
            <button class="page-arrow next-arrow" data-action="next" aria-label="Next encounter page" ${page >= options.length ? 'disabled' : ''}><span aria-hidden="true">&#8594;</span></button>
          </div>
          ${option ? `<div class="viewed-reward">OPTION REWARD · +${Number(option.progressPoints) || 0} PROGRESS · ${escape(option.reward || 'NONE')}</div>` : ''}
        </div>
        <div class="encounter-footer"><div class="page-dots" aria-label="Page ${page + 1} of ${options.length + 1}">${Array.from({ length: options.length + 1 }, (_, index) => `<span class="${index === page ? 'active' : ''}"></span>`).join('')}</div>
          ${option && !game.resolved && !game.result ? `<div class="encounter-actions"><button class="button ${selectedOption === page - 1 ? 'selected-button' : 'outline'}" data-action="select" data-index="${page - 1}" aria-pressed="${selectedOption === page - 1}">${selectedOption === page - 1 ? 'Selected' : 'Select option'}</button><button class="button primary" data-action="confirm-option" ${selectedOption !== page - 1 ? 'disabled' : ''}>Confirm selection</button></div>` : ''}
          ${!option && chosen && !game.resolved && !game.result ? `<button class="button primary wide" data-action="confirm-option">Confirm ${escape(chosen.title)}</button>` : ''}
          ${game.resolved ? `<button class="button primary wide" data-action="show-map">View journey</button>` : ''}
        </div>
      </section>`}
    <div class="bottom-bar"><div><span class="bottom-icon">${icon('shuffle')}</span><div><strong>Special encounters</strong><span>${plural(game.specialCards.length, 'card')} available</span></div></div><button class="button small-outline" data-action="special" ${game.result || !game.specialCards.length ? 'disabled' : ''}>${icon('plus')} Add encounter</button></div>
    ${renderModal()}`;
}

function renderModal() {
  if (modal === 'resolution') {
    const chosen = game.deck[game.day - 1].options[selectedOption];
    return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><div class="overline">SELECTED OPTION</div><h2 id="modal-title">${escape(chosen.title)}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close" title="Close">${icon('x')}<span class="icon-fallback">&#215;</span></button></div><p>Record the outcome when your encounter is complete.</p>${chosen.effect === 'next-tyrant-on-roll' ? `<label class="roll-confirmation"><input type="checkbox" data-action="next-tyrant-roll" ${game.nextTyrantOnRoll ? 'checked' : ''}><span>A player rolled 1–2. Draw the first available Tyrant encounter next.</span></label>${!game.tyrantEncountersIdentified ? '<p>Tyrant encounters could not be identified in this saved adventure.</p>' : ''}` : ''}<div class="outcome-buttons"><button class="button success" data-action="resolve-success">${icon('check')} Success</button><button class="button failure" data-action="resolve-failure">${icon('x')} Failed</button></div></section></div>`;
  }
  if (modal === 'special') return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><div class="overline">THE ENCOUNTER DECK</div><h2 id="modal-title">Add a special encounter</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close" title="Close">${icon('x')}<span class="icon-fallback">&#215;</span></button></div><p>Choose an encounter to shuffle into the remaining deck.</p><div class="special-list">${game.specialCards.map((card, index) => `<button class="special-item" data-action="add-special" data-index="${index}"><span><strong>${escape(card.title)}</strong><small>${escape(card.description)}</small></span>${icon('plus')}</button>`).join('')}</div></section></div>`;
  if (modal === 'boss') return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><div class="overline">THE FINAL FIGHT</div><h2 id="modal-title">${escape(game.boss.name)}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close" title="Close">${icon('x')}<span class="icon-fallback">&#215;</span></button></div><p>Record the result of your Tyrant battle.</p><div class="outcome-buttons"><button class="button success" data-action="victory">${icon('trophy')} Victory</button><button class="button outline" data-action="defeat">${icon('x')} Defeat</button></div></section></div>`;
  return '';
}

function render() {
  document.body.classList.toggle('in-game', !!game);
  document.body.classList.toggle('viewing-map', !!game && gameView === 'map');
  document.body.classList.toggle('selecting-boss', !game && setupView === 'selection');
  if (game) renderGame(); else renderSetup();
  if (window.lucide) {
    window.lucide.createIcons();
    document.documentElement.classList.add('icons-loaded');
  }
  if (modal) root.querySelector('.modal button')?.focus();
  if (game && gameView === 'map') {
    const scroller = root.querySelector('.map-scroll');
    const current = scroller.querySelector('.map-node.current');
    if (current) {
      scroller.scrollTop += current.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        - scroller.clientHeight / 2 + current.clientHeight / 2;
    }
  }
}

root.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  if (action === 'close-modal' && event.target !== button && !button.closest('button')) return;
  try {
    if (action === 'choose-boss') {
      const checkbox = root.querySelector('#include-tyrant-encounters');
      if (!checkbox.disabled) includeTyrantEncounters = checkbox.checked;
      setupView = 'selection';
    } else if (action === 'cancel-boss') {
      setupView = 'landing';
    } else if (action === 'confirm-boss') {
      const selection = root.querySelector('input[name="boss"]:checked');
      if (!selection || !isBossPlayable(bosses[Number(selection.value)])) throw new Error('Choose an available Tyrant first.');
      setupBoss = Number(selection.value);
      setupView = 'landing';
    } else if (action === 'start') {
      button.disabled = true;
      const boss = bosses[setupBoss];
      if (!isBossPlayable(boss)) throw new Error('Choose an available Tyrant first.');
      includeTyrantEncounters = root.querySelector('#include-tyrant-encounters').checked;
      const deck = await loadJson(boss.deck);
      game = createGame(boss, openingCards, deck.cards, specialCards, Math.random, { includeTyrantEncounters });
      page = 0;
      selectedOption = null;
      gameView = 'encounter';
      save();
    } else if (action === 'reset') {
      if (!confirm('Start a new adventure? Your current adventure will be erased.')) return;
      game = null;
      modal = null;
      setupView = 'landing';
      try { localStorage.removeItem(storageKey); } catch { showNotice('Could not clear the saved adventure.'); }
    } else if (action === 'previous' || action === 'next') {
      page += action === 'previous' ? -1 : 1;
      game.viewPage = page;
      save();
    } else if (action === 'select') {
      const nextOption = Number(button.dataset.index);
      if (selectedOption !== nextOption) game.nextTyrantOnRoll = false;
      selectedOption = nextOption;
      game.selectedOption = selectedOption;
      save();
    } else if (action === 'next-tyrant-roll') {
      setNextTyrantOnRoll(game, button.checked);
      save();
    } else if (action === 'confirm-option') {
      if (selectedOption === null) throw new Error('Choose an option first.');
      modal = 'resolution';
    } else if (action === 'show-map') {
      gameView = 'map';
    } else if (action === 'show-encounter') {
      gameView = 'encounter';
    } else if (action === 'resolve-success' || action === 'resolve-failure') {
      resolveEncounter(game, selectedOption, action === 'resolve-success');
      modal = null;
      gameView = 'map';
      save();
    } else if (action === 'advance') {
      advanceDay(game);
      page = 0;
      selectedOption = null;
      gameView = 'encounter';
      save();
    } else if (action === 'special') modal = 'special';
    else if (action === 'boss') modal = 'boss';
    else if (action === 'close-modal') modal = null;
    else if (action === 'add-special') {
      const title = game.specialCards[Number(button.dataset.index)].title;
      addSpecialEncounter(game, Number(button.dataset.index));
      modal = null;
      save();
      showNotice(`${title} shuffled into the deck.`);
    } else if (action === 'victory' || action === 'defeat') {
      if (!bossAvailable(game)) throw new Error('The Tyrant fight is not available yet.');
      game.result = action;
      modal = null;
      save();
    }
    render();
  } catch (error) {
    showNotice(error.message || 'Something went wrong.');
    if (action === 'start') button.disabled = false;
    if (action === 'next-tyrant-roll') button.checked = !!game.nextTyrantOnRoll;
  }
});

let swipeStart = null;
root.addEventListener('touchstart', event => {
  swipeStart = null;
  if (event.target.closest('.reading-area') && event.touches.length === 1) {
    swipeStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }
}, { passive: true });
root.addEventListener('touchend', event => {
  if (!swipeStart || event.changedTouches.length !== 1) return;
  const dx = event.changedTouches[0].clientX - swipeStart.x;
  const dy = event.changedTouches[0].clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy)) return;
  const arrow = root.querySelector(dx < 0 ? '.next-arrow' : '.previous-arrow');
  if (arrow && !arrow.disabled) arrow.click();
}, { passive: true });
root.addEventListener('touchcancel', () => { swipeStart = null; }, { passive: true });

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && modal) {
    modal = null;
    render();
  }
});

try {
  const [bossData, openingData, specialData] = await Promise.all([
    loadJson('data/bosses.json'), loadJson('data/opening.json'), loadJson('data/special-encounters.json')
  ]);
  bosses = bossData.bosses;
  openingCards = openingData.cards;
  specialCards = specialData.cards;
  if (!Array.isArray(bosses) || !bosses.length || !Array.isArray(openingCards) || openingCards.length !== 3 || !Array.isArray(specialCards)) throw new Error('The adventure data is invalid.');
  restore();
  render();
} catch (error) {
  root.innerHTML = `<div class="error-panel"><h1>Unable to start</h1><p>${escape(error.message)}</p><p>Check that the adventure data is available, then reload the page.</p></div>`;
}