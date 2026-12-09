import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './style.css'
import './game-shell.css'
import { account, cloudWorker, continueWithGoogle, googleEnabled, googleProfile, mode, request, solo } from './api'
import { BUILDINGS, EVENT_TARGET, FOCUS, MISSIONS, STARTERS, distance, mutationPercent } from '../functions/domain.mjs'

type Tab = 'Colony' | 'World' | 'Echoforms' | 'Multiplayer' | 'Journal'
const tabs: Tab[] = ['World', 'Colony', 'Echoforms', 'Multiplayer', 'Journal']
const icons = { World: '◈', Colony: '⌂', Echoforms: '♧', Multiplayer: '◎', Journal: '▤' }
const glyphs = { habitat: '⌂', grove: '♠', nook: '✦' }
const resourceGlyphs: Record<string, string> = { biomass: '◆', insight: '✦', crystal: '◇' }
const app = document.querySelector<HTMLDivElement>('#app')!
let tab: Tab = 'Colony'
const cacheKey = 'genesis.snapshot.' + (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'local')
let state: any
try {
  state = JSON.parse(sessionStorage.getItem(cacheKey) || 'null')
} catch { /* Storage may be unavailable in private browsing. */ }
let selected = [8, 7]
let starter = 'Mossling'
let busy = false
let message = ''
let disconnected = !navigator.onLine
let map: L.Map | undefined
let position: { lat: number; lng: number; accuracy: number; capturedAt: number } | undefined
let chosenSignal = 'demo'
let contribute = false
let modal = ''
let googlePending = false
let serverOffset = 0
let pending: { action: string; args: object; id: string | undefined } | undefined
const player = () => state.player
const now = () => Date.now() + serverOffset
const escape = (v: unknown) => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const mins = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
const btn = (action: string, label: string, val = '', classes = '', disabled = false) =>
  `<button type="button" class="button ${classes}" data-action="${action}" data-value="${escape(val)}" ${action === 'account' ? 'aria-label="Keeper account"' : ''} ${disabled ? 'disabled' : ''}>${label}</button>`

function scene() {
  const p = state?.player
  const tiles = []
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const b = p?.buildings.find((item: any) => item.x === x && item.y === y)
    const active = x === selected[0] && y === selected[1]
    const edge = x === 11 || y === 11
    const path = x === 6 || y === 6 || (x === 7 && y === 5)
    const variant = (x * 13 + y * 17 + x * y) % 7
    const name = b ? BUILDINGS[b.type].name : 'Empty plot'
    tiles.push(`<div class="iso-item" style="--x:${x - y};--y:${x + y};z-index:${x + y + 1}">
      ${edge ? '<i class="cliff"></i>' : ''}
      <button type="button" class="tile tone${variant} ${path ? 'path' : ''} ${active ? 'selected' : ''}" data-action="tile" data-value="${x},${y}" aria-label="${name}, row ${y + 1}, column ${x + 1}" aria-pressed="${active}" tabindex="${active ? 0 : -1}"></button>
      ${b ? `<span data-building="${b.id}" class="structure ${b.type} ${b.readyAt > now() ? 'under-construction' : ''}"><i></i><b></b><em></em></span>` : (!path && !active && variant === 2 && x * y % 4 !== 0 ? '<span class="tree"><i></i></span>' : !path && variant === 5 ? '<span class="sprout">✦</span>' : '')}
      ${b?.stored >= 1 && BUILDINGS[b.type].resource ? `<button type="button" class="resource-token ${BUILDINGS[b.type].resource}" data-action="collect" data-value="${b.id}" aria-label="Collect ${Math.floor(b.stored)} ${BUILDINGS[b.type].resource} from ${name}"><span aria-hidden="true">${resourceGlyphs[BUILDINGS[b.type].resource]} <b>${Math.floor(b.stored)}</b></span></button>` : ''}
      ${x === 6 && y === 7 && p?.creature && !p.mission ? '<span class="worker"><i></i></span>' : ''}
    </div>`)
  }
  return `<div class="scene" aria-label="Isometric refuge, 12 by 12 plots">
    <div class="scene-glow"></div><span class="compass">✧<small>N</small></span>
    <span class="scene-tag"><i></i> REFUGE ONLINE</span>
    <div class="island">${tiles.join('')}</div><span class="scene-coordinate">REFUGE 01 <b>·</b> 12 × 12</span>
  </div>`
}

function colony() {
  const p = state?.player
  const b = p?.buildings.find((item: any) => item.x === selected[0] && item.y === selected[1])
  const uncollected = p?.buildings.reduce((sum: number, item: any) => sum + Math.floor(item.stored), 0) ?? 0
  return `<section class="heading"><div><h1>Your Colony</h1><p>Verdant Clearing</p></div></section>
  <div class="colony-layout"><div class="scene-card">${scene()}<div class="scene-footer"><small>Tap a plot to build or upgrade</small></div></div>
  <aside class="colony-side">
    <section class="card plot"><div class="eyebrow"><span></span> SELECTED PLOT</div><h2>${b ? BUILDINGS[b.type].name : 'Open ground'}</h2><p>${b ? 'Level ' + b.level + (b.readyAt > now() ? ' · Construction underway' : ' · Active') : 'Grid ' + (selected[0] + 1) + ' / ' + (selected[1] + 1)}</p>
    ${b ? btn('upgrade', b.level >= 3 ? 'Max level' : 'Upgrade · ' + 20 * b.level + ' Biomass', b.id, 'primary wide', b.level >= 3 || b.readyAt > now()) :
      Object.entries(BUILDINGS).filter(([key]) => key !== 'habitat').map(([key, def]) => `<button type="button" class="build-option" data-action="build" data-value="${key}"><span class="structure-icon ${key}">${glyphs[key]}</span><span><strong>${def.name}</strong><small>${def.rate}/h ${def.resource}</small></span><em>${def.cost} ◇</em></button>`).join('')}</section>
    <section class="card production"><div class="card-heading"><h2>Production</h2><span class="tiny">8H CAP</span></div>
      ${p?.buildings.filter((item: any) => BUILDINGS[item.type].rate).map((item: any) => `<div class="production-row"><span>${escape(BUILDINGS[item.type].name)}</span><strong>${Math.floor(item.stored)} / ${BUILDINGS[item.type].rate * item.level * 8}</strong></div>`).join('') || '<p>Establish your refuge to start production.</p>'}
      ${btn('collect', 'Collect production', '', 'wide', !uncollected)}</section>
  </aside></div>
  ${p?.creature ? `<section class="card next"><span class="next-icon">✧</span><div><div class="eyebrow">NEXT STEP</div><strong>${!p.tutorialDone ? 'Follow the First Signal' : !p.creature.focus ? 'Choose your Echoform’s focus' : 'Explore the Pulse'}</strong></div>${btn('tab', 'View ' + (p.tutorialDone && !p.creature.focus ? 'Echoforms' : 'expeditions') + ' →', p.tutorialDone && !p.creature.focus ? 'Echoforms' : 'World')}</section>` : ''}`
}

function page(title: string, kicker: string, detail: string, content: string) {
  return `<section class="heading"><div><div class="eyebrow"><span></span> ${kicker}</div><h1>${title}</h1><p>${detail}</p></div></section>${content}`
}

function world() {
  const p = player()
  const signal = state.signals[chosenSignal] ?? state.signals.demo
  const dist = position && !signal.demo ? Math.round(distance(position, signal)) : null
  return page('World Map', 'SINGAPORE', 'Follow the Pulse beyond your refuge.', `<div class="world-layout"><section class="card map-card"><div id="map" aria-label="Map of Singapore"></div><div class="map-tools"><span>${position ? 'GPS ±' + Math.round(position.accuracy) + ' m' : 'GPS paused'}</span>${btn(position ? 'pause' : 'locate', position ? 'Pause GPS' : 'Use my location')}</div></section>
  <section class="card signal"><div class="eyebrow"><span></span> ${signal.demo ? 'DEMO SIGNAL' : 'FIELD SIGNAL'}</div><h2>${escape(signal.name)}</h2><p>${signal.demo ? 'A simulated discovery. No location permission needed.' : dist === null ? 'Use your location to see the distance.' : dist + ' m away · within 75 m to claim'}</p>
  ${Object.entries(state.signals).map(([id, s]: [string, any]) => btn('signal', 'Show ' + escape(s.name) + ' on map', id, 'wide ' + (id === chosenSignal ? 'current' : ''))).join('')}
  ${btn('discover', p.discovered.includes(chosenSignal) ? 'Recorded' : 'Record discovery', '', 'primary wide', p.discovered.includes(chosenSignal) || (!signal.demo && (!position || position.accuracy > 50 || (dist ?? Infinity) > 75)))}</section></div>
  <section class="card expeditions"><div class="card-heading"><h2>Expeditions</h2><span class="tiny">VIRTUAL EXPLORATION</span></div>
    ${p.mission ? `<p><strong>${MISSIONS[p.mission.type].name}</strong> is underway · <span data-deadline="${p.mission.endsAt}">${mins(p.mission.endsAt - now())}</span></p>` : `<div class="mission-list">${Object.entries(MISSIONS).filter(([key]) => key !== 'tutorial' || !p.tutorialDone).map(([key, m]) => {
      const chance = Math.round(100 * Math.min(.95, Math.max(.1, .45 + .015 * (p.creature.stats[m.stat] - 10) - m.difficulty)))
      return `<div class="mission"><div><strong>${m.name}</strong><small>${m.minutes} min · ${m.energy} energy · ${key === 'tutorial' ? 100 : chance}% success</small></div>${btn('dispatch', 'Dispatch', key, key === 'tutorial' ? 'primary' : '', p.creature.energy < m.energy)}</div>`
    }).join('')}</div>${solo ? '' : `<label class="check"><input type="checkbox" id="contribute" ${contribute ? 'checked' : ''}> Contribute expedition to The Verdant Pulse</label>`}`}</section>`)
}

function creatures() {
  const c = player().creature
  const evolved = c.species !== c.form
  return page('Echoforms', 'FIELD GUIDE', 'Every creature leaves its own mark.', `<div class="creature-layout"><section class="card portrait ${c.species.toLowerCase()} ${evolved ? 'evolved' : ''}"><div class="creature-art"><i></i><b></b></div><div class="eyebrow">${escape(c.species.toUpperCase())} LINEAGE</div><h2>${escape(c.form)}</h2><p>${Math.floor(c.energy)} / 100 energy</p></section><section class="card stats"><h2>Attributes</h2>${['Power', 'Agility', 'Mind', 'Resilience', 'Curiosity'].map((stat, i) => `<div class="stat"><span>${stat}</span><meter min="0" max="20" value="${c.stats[i]}"></meter><strong>${c.stats[i]}</strong></div>`).join('')}</section></div>
  <section class="card genetics"><h2>Genetics</h2>${c.focus ? `<p>${escape(c.focus)} focus${c.traits.length ? ' · ' + escape(c.traits.join(', ')) : ''}</p>` : player().tutorialDone ? '<p>Choose the gene that guides your Echoform’s first evolution.</p><div class="choices">' + FOCUS.map(f => btn('focus', f, f)).join('') + '</div>' : '<p>Complete First Signal to choose a focus gene.</p>'}
  ${c.focus && !evolved ? `<p>25 Insight · Evolution opens 20 minutes after your refuge begins.</p><p>Mutation odds: ${mutationPercent(c.focus)}% Luminous Fronds, 30% focused affinity, ${70 - mutationPercent(c.focus)}% no mutation.</p><div class="choices">${STARTERS[c.species].branches.map((branch: string, i: number) => btn('evolve', branch + ' · +3 ' + (i ? 'Agility' : 'Power'), branch, '', now() < player().createdAt + 1_200_000 || player().balances.insight < 25)).join('')}</div>` : ''}</section>`)
}

function multiplayer() {
  if (solo) return page('Multiplayer', 'SOLO PREVIEW', 'Shared regional events are unavailable in this edition.', '<section class="card event"><h2>The Verdant Pulse</h2><p>Your colony, discoveries, and expeditions are saved in this browser. Shared objectives and cross-device saves require the hosted game backend.</p></section>')
  const e = state.event
  const p = player()
  return page('Multiplayer', 'REGIONAL CO-OP', 'Keepers across Singapore can answer the same call.', `<section class="card event"><div class="pulse">✧</div><div class="eyebrow">REGIONAL ANOMALY</div><h2>The Verdant Pulse</h2><p>Send Echoforms on expeditions to gather readings. Every marked expedition adds one reading to the shared objective.</p><progress value="${e.total}" max="${EVENT_TARGET}"></progress><div class="production-row"><strong>${e.total} / ${e.target} readings</strong><span>Your readings · ${p.eventContributions}</span></div><div class="choices">${btn('join', 'Contribute an expedition →', '', 'primary', e.total >= e.target)}${btn('eventReward', p.eventReward ? 'Reward claimed' : 'Claim 2 Crystal', '', '', e.total < e.target || !p.eventContributions || p.eventReward)}</div></section>`)
}

function journal() {
  const entries = player().journal
  const unread = entries.filter((entry: any) => !entry.read)
  const ready = player().buildings.reduce((total: number, b: any) => total + Math.floor(b.stored), 0)
  return page('Journal', 'KEEPER RECORD', 'Every discovery has a story.', `<section class="card digest"><div class="card-heading"><h2>While you were away</h2>${btn('ack', 'Mark as read', unread[0]?.id, '', !unread.length)}</div><p>${unread.length} unread ${unread.length === 1 ? 'entry' : 'entries'} · ${ready} resources ready to collect</p></section>
  <div class="journal-list">${entries.map((entry: any) => `<article class="card entry"><span class="eyebrow">${escape(entry.kind)}${entry.read ? '' : ' · NEW'}</span><h2>${escape(entry.title)}</h2><p>${escape(entry.detail)}</p><time datetime="${new Date(entry.at).toISOString()}">${new Date(entry.at).toLocaleString()}</time></article>`).join('')}</div>`)
}

function googleAvatar(profile: NonNullable<ReturnType<typeof googleProfile>>) {
  return profile.photo
    ? `<img class="google-avatar" src="${escape(profile.photo)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="google-avatar avatar-initial" aria-hidden="true">${escape(Array.from(profile.name)[0] || 'G')}</span>`
}

function googleControl(intent: 'signin' | 'link') {
  if (!googleEnabled || googleProfile()) return ''
  return btn('google', '<span class="google-letter" aria-hidden="true">G</span> Continue with Google', intent, 'google-button wide', googlePending)
}

function googleIdentity(profile: NonNullable<ReturnType<typeof googleProfile>>) {
  return `<div class="google-profile">${googleAvatar(profile)}<div><small>Signed in with Google</small><strong>${escape(profile.name)}</strong>${profile.email ? `<span>${escape(profile.email)}</span>` : ''}</div></div>`
}

function dialogs() {
  if (modal === 'account' && solo) return `<div class="backdrop"><section class="card dialog" role="dialog" aria-modal="true" aria-labelledby="account-title"><div class="card-heading"><h2 id="account-title">Solo preview</h2>${btn('close', 'Close')}</div><p>Your refuge is saved in this browser. Clearing site data will erase this save.</p></section></div>`
  if (modal === 'account') {
    const profile = googleProfile()
    return `<div class="backdrop"><section class="card dialog" role="dialog" aria-modal="true" aria-labelledby="account-title"><div class="card-heading"><h2 id="account-title">Keeper account</h2>${btn('close', 'Close')}</div>
      ${profile ? googleIdentity(profile) + '<p>Your cloud refuge is linked to this Google account.</p>' :
        `<p>${mode === 'Local playtest' ? 'This local refuge is saved in this browser. Configure Firebase to enable cross-device sign-in.' : 'Link a sign-in method to keep this refuge across devices, or open a refuge you already linked.'}</p>
          ${googleControl('link')}
          ${googleEnabled ? btn('google', 'Open an existing Google refuge', 'signin', 'wide', googlePending) : ''}
          ${mode === 'Local playtest' ? '' : '<form id="account-form"><label>Email<input name="email" type="email" required autocomplete="email"></label><label>Password<input name="password" type="password" minlength="6" required autocomplete="current-password"></label><div class="choices"><button class="button primary" name="intent" value="link">Link this refuge</button><button class="button" name="intent" value="signin">Sign in</button></div></form>'}`}
    </section></div>`
  }
  if (!state || state.player.creature) return ''
  const profile = googleProfile()
  return `<div class="backdrop"><section class="card dialog onboarding" role="dialog" aria-modal="true" aria-labelledby="intro-title"><div class="eyebrow"><span></span> PROLOGUE · FIRST SIGNAL</div><h2 id="intro-title">The Pulse has awakened.</h2><p>Small lifeforms are stirring beneath familiar places. Name your Keeper and welcome the first Echoform to your refuge.</p>${profile ? googleIdentity(profile) : googleControl('signin')}<form id="start-form"><label>Keeper name<input name="keeper" required maxlength="24" autocomplete="nickname" placeholder="Enter your name"></label><fieldset><legend>Choose your Echoform</legend><div class="starter-options">${Object.keys(STARTERS).map((s, i) => `<label class="starter"><input type="radio" name="starter" value="${s}" ${s === starter ? 'checked' : ''}><span><i>${['♧', '✦', '◆'][i]}</i><strong>${s}</strong><small>${['Forager', 'Scout', 'Defender'][i]}</small></span></label>`).join('')}</div></fieldset><button class="button primary wide" type="submit">Establish refuge →</button><small class="permission-note">Play without GPS. Location is optional and requested only on the World tab.</small></form></section></div>`
}

function render() {
  const oldMapElement = map?.getContainer()
  const oldMain = app.querySelector('main')
  const oldFocus = document.activeElement as HTMLElement | null
  const focusAction = oldFocus?.dataset.action
  const focusValue = oldFocus?.dataset.value
  const oldForm = app.querySelector<HTMLFormElement>('#start-form')
  const draftName = oldForm ? new FormData(oldForm).get('keeper') : null
  const unread = state?.player.journal.filter((entry: any) => !entry.read).length ?? 0
  if (tab !== 'World' || !state?.player.creature) { map?.remove(); map = undefined }
  const content = !state ? '<section class="card boot"><h2>Opening your refuge</h2><p>' + (disconnected ? 'The server could not be reached.' : 'Connecting to the Pulse…') + '</p>' + (disconnected ? btn('refresh', 'Retry connection') : '') + '</section>' : !state.player.creature || tab === 'Colony' ? colony() : ({ World: world, Echoforms: creatures, Multiplayer: multiplayer, Journal: journal })[tab]()
  const profile = googleProfile()
  app.innerHTML = `<header class="top"><div class="top-inner"><a class="brand" href="#" aria-label="Project Genesis, Colony" data-action="tab" data-value="Colony"><span class="brand-mark">✧</span><span><span class="brand-prefix">PROJECT </span><b>GENESIS</b></span></a><div class="resources" aria-label="Resources"><span title="Biomass"><i>◆</i> ${state?.player.balances.biomass ?? '–'}</span><span title="Insight"><i>✦</i> ${state?.player.balances.insight ?? '–'}</span><span title="Crystal"><i>◇</i> ${state?.player.balances.crystal ?? '–'}</span></div>${btn('account', profile ? googleAvatar(profile) + '<span class="keeper-name">' + escape(profile.name) + '</span>' : '◉ <span>Keeper</span>', '', 'account')}</div></header>
  <div class="shell"><aside class="navigation"><div class="nav-label">REFUGE</div><nav aria-label="Game screens">${tabs.map(name => `<button type="button" data-action="tab" data-value="${name}" ${name === tab ? 'aria-current="page"' : ''}><i aria-hidden="true">${icons[name]}</i><span>${name}</span>${name === 'Journal' && unread ? '<b>' + unread + '</b>' : ''}</button>`).join('')}</nav><div class="sync"><i class="${disconnected ? 'offline' : ''}"></i><span>${disconnected ? 'Offline' : mode}<small>${busy ? 'Syncing…' : disconnected ? 'Read-only state' : 'Refuge synced'}</small></span></div></aside><main id="main" ${modal || (state && !state.player.creature) ? 'inert' : ''}>${content}</main></div>
  ${dialogs()}<div class="toast ${message ? 'visible' : ''}" role="status">${escape(message)}</div>`
  const keeperInput = app.querySelector<HTMLInputElement>('[name="keeper"]')
  if (draftName && keeperInput) keeperInput.value = String(draftName)
  if (state?.player.creature && tab === 'World') {
    if (oldMapElement && map) app.querySelector('#map')?.replaceWith(oldMapElement)
    drawMap()
  }
  if (focusAction) {
    const controls = Array.from(app.querySelectorAll<HTMLElement>('[data-action]'))
    controls.find(el => el.dataset.action === focusAction && el.dataset.value === focusValue)?.focus({ preventScroll: true })
  } else if (oldMain && oldFocus?.matches('[name="keeper"]')) app.querySelector<HTMLInputElement>('[name="keeper"]')?.focus()
}

let overlays: L.LayerGroup | undefined
function drawMap() {
  if (!map) {
    map = L.map('map', { scrollWheelZoom: false }).setView([1.378, 103.757], 12)
    L.tileLayer(import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map)
    overlays = L.layerGroup().addTo(map)
  }
  overlays!.clearLayers()
  for (const [id, s] of Object.entries(state.signals) as [string, any][]) {
    const marker = L.circleMarker([s.lat, s.lng], { radius: id === chosenSignal ? 10 : 7, color: '#153e34', fillColor: id === 'demo' ? '#f7cf76' : '#82efb6', fillOpacity: 1 }).addTo(overlays!)
    marker.bindTooltip(s.name)
    marker.on('click', () => { chosenSignal = id; render() })
  }
  if (position) {
    L.circle([position.lat, position.lng], { radius: position.accuracy, color: '#427dd2', fillOpacity: .18 }).addTo(overlays!)
    L.circleMarker([position.lat, position.lng], { radius: 5, color: '#2357ad' }).addTo(overlays!)
  }
  requestAnimationFrame(() => map?.invalidateSize())
}

function notify(copy: string) {
  message = copy
  const toast = app.querySelector('.toast')
  if (toast) { toast.textContent = copy; toast.classList.add('visible') }
  setTimeout(() => {
    if (message !== copy) return
    message = ''
    app.querySelector('.toast')?.classList.remove('visible')
  }, 4500)
}

function clearRefugeSnapshot() {
  try { sessionStorage.removeItem(cacheKey) } catch { /* A snapshot is optional. */ }
  state = null
  position = undefined
  pending = undefined
}

async function googleSignIn(intent: string) {
  if (googlePending || busy) return
  googlePending = true
  try {
    const switched = await continueWithGoogle(intent === 'link')
    if (switched) {
      clearRefugeSnapshot()
      modal = ''
    }
    await run()
    const profile = googleProfile()
    if (profile) notify('Signed in with Google as ' + profile.name + '.')
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return
    if (code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential') {
      notify('That email already belongs to a refuge. Open the existing Google refuge or sign in with its original method.')
    } else if (code === 'auth/popup-blocked') {
      notify('Your browser blocked the sign-in window. Allow pop-ups for Project Genesis and try again.')
    } else {
      notify('Google sign-in was unavailable. Try again or use email and password.')
    }
  } finally {
    googlePending = false
    render()
  }
}

async function run(action = 'read', args: object = {}) {
  if (busy) return
  if (action !== 'read' && disconnected && !solo) { notify('Reconnect before making changes.'); return }
  busy = true
  const same = pending?.action === action && JSON.stringify(pending.args) === JSON.stringify(args)
  if (action !== 'read' && !same) pending = { action, args, id: globalThis.crypto.randomUUID?.() }
  try {
    state = await request(action, args, action === 'read' ? undefined : pending?.id)
    try { sessionStorage.setItem(cacheKey, JSON.stringify(state)) } catch { /* Live saves are unaffected. */ }
    serverOffset = state.now - Date.now()
    disconnected = false
    if (action !== 'read') pending = undefined
    if (action === 'start') notify('Your refuge has been established.')
    if (action === 'dispatch') notify('Expedition dispatched.')
    if (action === 'discover') notify('Discovery added to your journal.')
  } catch (error) {
    if (action === 'read' || !navigator.onLine) disconnected = true
    notify((error as Error).message)
  } finally {
    busy = false
    render()
  }
  if (action === 'collect' && !pending && state?.collection) animateCollection(state.collection)
}

function animateCollection(sources: { buildingId: number; resource: string; amount: number }[]) {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const { buildingId, resource, amount } of sources) {
    const destination = app.querySelector<HTMLElement>('.resources [title="' + resource[0].toUpperCase() + resource.slice(1) + '"]')
    if (!destination) continue
    const source = app.querySelector('[data-building="' + buildingId + '"]')?.getBoundingClientRect()
    const end = destination.getBoundingClientRect()
    const highlight = () => {
      destination.classList.add('reward-highlight')
      setTimeout(() => destination.classList.remove('reward-highlight'), 460)
    }
    if (!source || reduceMotion) { highlight(); continue }
    const x = source.left + source.width / 2
    const y = source.top + source.height / 4
    const dx = end.left + end.width / 2 - x
    const dy = end.top + end.height / 2 - y
    const token = document.createElement('span')
    token.className = 'flying-token ' + resource
    token.setAttribute('aria-hidden', 'true')
    token.textContent = resourceGlyphs[resource] + ' +' + amount
    token.style.left = x + 'px'
    token.style.top = y + 'px'
    document.body.append(token)
    const flight = token.animate([
      { transform: 'translate(-50%, -50%) scale(.65)', opacity: 0, offset: 0 },
      { transform: 'translate(-50%, calc(-50% - 26px)) scale(1.1)', opacity: 1, offset: .3 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.45)`, opacity: .2 }
    ], { duration: 740, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both' })
    void flight.finished.then(() => { token.remove(); highlight() }, () => token.remove())
  }
  notify('Collected ' + Object.entries(sources.reduce<Record<string, number>>((totals, item) => {
    totals[item.resource] = (totals[item.resource] || 0) + item.amount
    return totals
  }, {})).map(([resource, amount]) => amount + ' ' + resource).join(' and ') + '.')
}

app.addEventListener('click', e => {
  const control = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
  if (!control) return
  const { action, value = '' } = control.dataset
  e.preventDefault()
  if (action === 'tab') { tab = value as Tab; render(); return }
  if (action === 'tile') { selected = value.split(',').map(Number); render(); return }
  if (action === 'close' || action === 'account') { modal = action === 'account' ? 'account' : ''; render(); return }
  if (action === 'google') { void googleSignIn(value); return }
  if (action === 'signal') {
    const signal = state?.signals[value]
    if (!signal) return
    chosenSignal = value
    render()
    map?.setView([signal.lat, signal.lng], 15)
    return
  }
  if (action === 'join') { contribute = true; tab = 'World'; render(); return }
  if (action === 'pause') { position = undefined; render(); return }
  if (action === 'locate') {
    if (!navigator.geolocation) { notify('Location is unavailable. Use an HTTPS page or try the demo signal.'); return }
    notify('Looking for your location…')
    navigator.geolocation.getCurrentPosition(fix => {
      position = { lat: fix.coords.latitude, lng: fix.coords.longitude, accuracy: fix.coords.accuracy, capturedAt: Date.now() }
      if (state.signals.field) chosenSignal = 'field'
      render()
      map?.setView([position.lat, position.lng], 16)
    }, err => notify(err.code === 1 ? 'Location permission was denied. Demo signals and expeditions are available.' : 'Could not get a GPS fix. Try again outdoors.'), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 })
    return
  }
  if (action === 'discover' && chosenSignal !== 'demo' && position && Date.now() - position.capturedAt > 60_000) {
    position = undefined
    render()
    notify('Refresh your location before recording this signal.')
    return
  }
  const args: Record<string, object> = {
    collect: value ? { id: Number(value) } : {},
    build: { x: selected[0], y: selected[1], type: value }, upgrade: { id: Number(value) },
    dispatch: { type: value, contribute }, focus: { focus: value }, evolve: { branch: value },
    discover: { signal: chosenSignal, position: chosenSignal === 'demo' ? undefined : position },
    ack: { through: Number(value) }
  }
  void run(action === 'refresh' ? 'read' : action, args[action!] ?? {})
})

app.addEventListener('keydown', e => {
  if (!(e.target as HTMLElement).matches('.tile')) return
  const movement: Record<string, number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const delta = movement[e.key]
  if (!delta) return
  e.preventDefault()
  selected = selected.map((x, i) => Math.min(11, Math.max(0, x + delta[i])))
  render()
  app.querySelector<HTMLButtonElement>('.tile.selected')?.focus()
})

app.addEventListener('change', e => {
  const input = e.target as HTMLInputElement
  if (input.id === 'contribute') contribute = input.checked
  if (input.name === 'starter') starter = input.value
})

app.addEventListener('submit', async e => {
  e.preventDefault()
  if (googlePending) return
  const form = e.target as HTMLFormElement
  const values = new FormData(form)
  if (form.id === 'start-form') await run('start', { name: values.get('keeper'), species: values.get('starter') })
  if (form.id === 'account-form') {
    try {
      await account(String(values.get('email')), String(values.get('password')), (e as SubmitEvent).submitter?.getAttribute('value') ?? '')
      if ((e as SubmitEvent).submitter?.getAttribute('value') === 'signin') {
        clearRefugeSnapshot()
      }
      modal = ''
      await run()
    } catch (error) { notify((error as Error).message) }
  }
})

window.addEventListener('online', () => void run())
window.addEventListener('offline', () => { disconnected = true; render() })
document.addEventListener('visibilitychange', () => { if (!document.hidden && state?.player.creature) void run() })
setInterval(() => {
  document.querySelectorAll<HTMLElement>('[data-deadline]').forEach(el => { el.textContent = mins(Number(el.dataset.deadline) - now()) })
  if (state?.player.mission?.endsAt <= now() && !disconnected && !document.hidden && !modal) void run()
}, 1000)
setInterval(() => {
  if (state?.player.creature && !modal && !document.hidden && navigator.onLine) void run()
}, cloudWorker ? 120_000 : 30_000)
render()
void run()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {})
}
