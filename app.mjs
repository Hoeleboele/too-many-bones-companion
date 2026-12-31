import { SAVE_VERSION, addSpecialEncounter, advanceDay, bossAvailable, createGame, identifyTyrantEncounters, isBossPlayable, resolveEncounter, restoreOpeningEffects, restoreTyrantReshuffles, setNextTyrantOnRoll } from './game.mjs';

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

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const plural = (number, singular, pluralForm = `${singular}s`) => `${number} ${number === 1 ? singular : pluralForm}`;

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
    }
  } catch {
    showNotice('The saved adventure could not be loaded.');
  }
}

function renderSetup() {
  const firstPlayable = bosses.findIndex(isBossPlayable);
  root.innerHTML = `
    <div class="section-heading"><div><div class="eyebrow"><span></span> A NEW ADVENTURE</div><h1>CHOOSE YOUR TYRANT<span class="heading-dot">.</span></h1><p>Every journey starts with a worthy adversary.</p></div><div class="heading-index">01 <span>/</span> THE SETUP</div></div>
    <section class="setup-layout">
      <div class="setup-main">
        <div class="panel-label"><span>THE ADVERSARY</span><span>${plural(bosses.length, 'TYRANT', 'TYRANTS')}</span></div>
        <div class="setup-title-row"><div><div class="overline">CHOOSE WHO AWAITS</div><h2>Choose a boss</h2></div><span class="emblem">${icon('swords')}</span></div>
        <fieldset class="boss-selection"><legend class="field-label">TYRANT</legend><div class="boss-grid">${bosses.map((boss, index) => {
          const available = isBossPlayable(boss);
          const portrait = Number.isInteger(boss.portrait) && boss.portrait >= 0 && boss.portrait <= 10 ? ` data-portrait="${boss.portrait}"` : '';
          return `<label class="boss-tile${available ? '' : ' unavailable'}"><input type="radio" name="boss" value="${index}" ${index === firstPlayable ? 'checked' : ''} ${available ? '' : 'disabled'}><span class="boss-tile-content"><span class="boss-portrait"${portrait} aria-hidden="true"></span><span class="boss-tile-info"><strong>${escape(boss.name)}</strong><small>${available ? 'AVAILABLE' : 'COMING SOON'}</small></span></span></label>`;
        }).join('')}</div></fieldset>
        <div id="boss-details"></div>
        <label class="setup-deck-option"><input id="include-tyrant-encounters" type="checkbox" checked><span><strong>Include Tyrant encounters</strong><small>When unchecked, replace them with random encounters from this Tyrant's deck.</small></span></label>
        <button class="button primary wide" data-action="start" ${firstPlayable === -1 ? 'disabled' : ''}>BEGIN ADVENTURE ${icon('arrow-right')}</button>
      </div>
      <aside class="setup-aside"><div class="aside-number">01</div><div class="overline">THE LONG ROAD</div><h2>One day.<br>One encounter.</h2><p>Build your party, follow the trail, and collect enough progress to face your Tyrant.</p><div class="aside-rule"></div><span>THE STORY IS YOURS TO TELL</span></aside>
    </section>`;
  root.querySelector('.boss-selection').addEventListener('change', updateBossDetails);
  updateBossDetails();
}

function updateBossDetails() {
  const selection = root.querySelector('input[name="boss"]:checked');
  if (!selection) {
    root.querySelector('#boss-details').innerHTML = '<p class="boss-subtitle">No Tyrants are available yet.</p>';
    return;
  }
  const boss = bosses[Number(selection.value)];
  root.querySelector('#boss-details').innerHTML = `<p class="boss-subtitle">${escape(boss.subtitle || 'Your next adversary')}</p><div class="setup-stats"><div><span>TIME LIMIT</span><strong>${escape(boss.dayLimit)} <small>DAYS</small></strong></div><div><span>PROGRESS NEEDED</span><strong>${escape(boss.requiredProgress)} <small>POINTS</small></strong></div></div>`;
}

function renderGame() {
  const card = game.deck[game.day - 1];
  const options = card.options || [];
  page = Math.max(0, Math.min(page, options.length));
  const option = page > 0 ? options[page - 1] : null;
  const chosen = selectedOption !== null ? options[selectedOption] : null;
  const rewardPreview = option || chosen;
  const ready = bossAvailable(game);
  const deadline = game.resolved && game.day >= game.boss.dayLimit;
  const percentage = game.boss.requiredProgress ? Math.min(100, game.progress / game.boss.requiredProgress * 100) : 100;
  const label = game.result === 'victory' ? 'TYRANT DEFEATED' : game.result === 'defeat' ? 'ADVENTURE ENDED' : deadline && !ready ? 'TIME HAS RUN OUT' : ready ? 'TYRANT AVAILABLE' : 'ADVENTURE IN PROGRESS';
  root.innerHTML = `
    <div class="section-heading game-heading"><div><div class="eyebrow"><span></span> YOUR ADVENTURE</div><h1>THE ENCOUNTER<span class="heading-dot">.</span></h1></div><button class="button text-button" data-action="reset">${icon('rotate-ccw')} New adventure</button></div>
    <section class="status-strip" aria-label="Adventure status">
      <div class="status-boss"><span class="status-icon">${icon('swords')}</span><div><span>YOUR TYRANT</span><strong>${escape(game.boss.name)}</strong></div></div>
      <div class="status-day"><span>DAY</span><strong>${game.day}<small> / ${game.boss.dayLimit}</small></strong></div>
      <div class="status-progress"><div class="progress-label"><span>PROGRESS</span><strong>${game.progress} <small>/ ${game.boss.requiredProgress}</small></strong></div><div class="progress-track"><div style="width:${percentage}%"></div></div></div>
    </section>
    <div class="adventure-layout">
      <section class="encounter-panel" aria-label="Current encounter">
        <div class="panel-label"><span>${icon('layers-2')} DAY ${String(game.day).padStart(2, '0')} <b>/</b> ENCOUNTER</span><span>${String(page + 1).padStart(2, '0')} / ${String(options.length + 1).padStart(2, '0')}</span></div>
        <div class="encounter-body">
          <div class="card-kicker"><span>${page === 0 ? 'THE ENCOUNTER' : `OPTION ${String(page).padStart(2, '0')}`}</span><span>${option ? escape(option.type || 'Encounter').toUpperCase() : 'THE STORY'}</span></div>
          <h2>${escape(option ? option.title : card.title)}</h2>
          ${option ? `<div class="card-parent">${escape(card.title)}</div>` : ''}
          <div class="card-divider"><span></span><i></i><span></span></div>
          <p class="card-description">${escape(option ? option.description : card.description)}</p>
          ${option ? `<div class="option-rewards" aria-label="Rewards for this option"><div><span>Progress on success</span><strong>+${(Number(card.progressPoints) || 0) + (Number(option.progressPoints) || 0)}${Number(option.progressPoints) ? ` <small>includes +${Number(option.progressPoints)} option</small>` : ''}</strong></div><div><span>Option reward</span><strong>${escape(option.reward || 'None')}</strong></div></div>` : ''}
          ${option ? `<button class="button ${selectedOption === page - 1 ? 'selected-button' : 'outline'} choose-button" data-action="select" data-index="${page - 1}" ${game.resolved || game.result ? 'disabled' : ''}>${icon(selectedOption === page - 1 ? 'check' : 'check-circle-2')} ${selectedOption === page - 1 ? 'Option selected' : 'Choose this option'}</button>` : ''}
        </div>
        <div class="card-bottom"><div class="pagination"><button class="icon-button" data-action="previous" aria-label="Previous encounter page" title="Previous" ${page === 0 ? 'disabled' : ''}>${icon('arrow-left')}<span class="icon-fallback">&#8592;</span></button><span>${page === 0 ? 'STORY' : `OPTION ${page} OF ${options.length}`}</span><button class="icon-button" data-action="next" aria-label="Next encounter page" title="Next" ${page >= options.length ? 'disabled' : ''}>${icon('arrow-right')}<span class="icon-fallback">&#8594;</span></button></div><div class="page-dots">${Array.from({ length: options.length + 1 }, (_, index) => `<span class="${index === page ? 'active' : ''}"></span>`).join('')}</div></div>
      </section>
      <aside class="game-aside">
        <section class="side-section rewards"><div class="side-heading">${icon('gem')} <span>ENCOUNTER REWARDS</span></div><div class="reward-row"><span>Progress</span><strong>+${Number(card.progressPoints) || 0}${rewardPreview && Number(rewardPreview.progressPoints) ? ` <small>+ ${Number(rewardPreview.progressPoints)} option</small>` : ''}</strong></div><div class="reward-row"><span>Reward</span><strong>${escape(card.reward || 'None')}</strong></div>${rewardPreview ? `<div class="reward-row"><span>${option ? 'Viewed option reward' : 'Option reward'}</span><strong>${escape(rewardPreview.reward || 'None')}</strong></div>` : ''}</section>
        <section class="side-section resolution"><div class="side-heading">${icon('flag')} <span>ENCOUNTER STATUS</span></div>${game.resolved ? `<div class="resolved-label">${icon(game.outcome === 'success' ? 'check-circle-2' : 'circle-x')} ${game.outcome === 'success' ? 'Encounter succeeded' : 'Encounter failed'}</div><p>${escape(options[game.selectedOption]?.title || '')}</p>` : chosen ? `<div class="selected-label">SELECTED OPTION</div><strong class="selected-title">${escape(chosen.title)}</strong><p>Record the outcome when your encounter is complete.</p><div class="outcome-buttons"><button class="button success" data-action="resolve-success">${icon('check')} Success</button><button class="button outline" data-action="resolve-failure">${icon('x')} Failed</button></div>` : '<p class="muted">Choose an option to resolve this encounter.</p>'}${chosen?.effect === 'next-tyrant-on-roll' && !game.result ? `<label class="roll-confirmation"><input type="checkbox" data-action="next-tyrant-roll" ${game.nextTyrantOnRoll ? 'checked' : ''}><span>A player rolled 1–2. Draw the first available Tyrant encounter next.</span></label>${!game.tyrantEncountersIdentified ? '<p>Tyrant encounters could not be identified in this saved adventure.</p>' : ''}` : ''}</section>
        <section class="side-section journey"><div class="side-heading">${icon('route')} <span>THE ROAD AHEAD</span></div><div class="journey-status"><span class="status-dot ${ready ? 'ready' : ''}"></span>${label}</div>${game.result ? '<p>Your journey has come to an end.</p>' : deadline && !ready ? '<p>The deadline has passed before you reached the required progress.</p>' : ready ? '<p>You have enough progress to face your Tyrant.</p>' : `<p>${plural(Math.max(0, game.boss.dayLimit - game.day), 'day')} remaining after today.</p>`}
          ${ready ? `<button class="button boss-button wide" data-action="boss">${icon('swords')} Face the Tyrant</button>` : ''}
          ${!game.result && !deadline ? `<button class="button primary wide" data-action="advance" ${!game.resolved ? 'disabled' : ''}>DRAW NEXT DAY ${icon('arrow-right')}</button>` : ''}
        </section>
      </aside>
    </div>
    <div class="bottom-bar"><div><span class="bottom-icon">${icon('shuffle')}</span><div><strong>Special encounters</strong><span>${plural(game.specialCards.length, 'card')} available</span></div></div><button class="button small-outline" data-action="special" ${game.result || !game.specialCards.length ? 'disabled' : ''}>${icon('plus')} Add encounter</button></div>
    ${renderModal()}`;
}

function renderModal() {
  if (modal === 'special') return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><div class="overline">THE ENCOUNTER DECK</div><h2 id="modal-title">Add a special encounter</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close" title="Close">${icon('x')}<span class="icon-fallback">&#215;</span></button></div><p>Choose an encounter to shuffle into the remaining deck.</p><div class="special-list">${game.specialCards.map((card, index) => `<button class="special-item" data-action="add-special" data-index="${index}"><span><strong>${escape(card.title)}</strong><small>${escape(card.description)}</small></span>${icon('plus')}</button>`).join('')}</div></section></div>`;
  if (modal === 'boss') return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><div class="overline">THE FINAL FIGHT</div><h2 id="modal-title">${escape(game.boss.name)}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close" title="Close">${icon('x')}<span class="icon-fallback">&#215;</span></button></div><p>Record the result of your Tyrant battle.</p><div class="outcome-buttons"><button class="button success" data-action="victory">${icon('trophy')} Victory</button><button class="button outline" data-action="defeat">${icon('x')} Defeat</button></div></section></div>`;
  return '';
}

function render() {
  if (game) renderGame(); else renderSetup();
  if (window.lucide) {
    window.lucide.createIcons();
    document.documentElement.classList.add('icons-loaded');
  }
  if (modal) root.querySelector('.modal button')?.focus();
}

root.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  if (action === 'close-modal' && event.target !== button && !button.closest('button')) return;
  try {
    if (action === 'start') {
      button.disabled = true;
      const selection = root.querySelector('input[name="boss"]:checked');
      const boss = selection ? bosses[Number(selection.value)] : null;
      if (!isBossPlayable(boss)) throw new Error('Choose an available Tyrant first.');
      const includeTyrantEncounters = root.querySelector('#include-tyrant-encounters').checked;
      const deck = await loadJson(boss.deck);
      game = createGame(boss, openingCards, deck.cards, specialCards, Math.random, { includeTyrantEncounters });
      page = 0;
      selectedOption = null;
      save();
    } else if (action === 'reset') {
      if (!confirm('Start a new adventure? Your current adventure will be erased.')) return;
      game = null;
      modal = null;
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
    }
    else if (action === 'resolve-success' || action === 'resolve-failure') {
      resolveEncounter(game, selectedOption, action === 'resolve-success');
      save();
    } else if (action === 'advance') {
      advanceDay(game);
      page = 0;
      selectedOption = null;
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