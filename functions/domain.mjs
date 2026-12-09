const HOUR = 3_600_000
export const STARTERS = {
  Mossling: { branches: ['Thornback', 'Canopywing'], stats: [7, 8, 9, 14, 12] },
  Glimmerfin: { branches: ['Prismfin', 'Tidewhisper'], stats: [5, 12, 15, 7, 11] },
  Pebblit: { branches: ['Bastion', 'Flintstride'], stats: [14, 6, 8, 15, 7] }
}
export const MISSIONS = {
  tutorial: { name: 'First Signal', minutes: 1, energy: 0, stat: 4, difficulty: 0 },
  survey: { name: 'Nearby Survey', minutes: 15, energy: 15, stat: 4, difficulty: .02 },
  supply: { name: 'Resource Run', minutes: 60, energy: 25, stat: 0, difficulty: .07 }
}
export const BUILDINGS = {
  habitat: { name: 'Heart Habitat', cost: 45, rate: 0 },
  grove: { name: 'Gatherer Grove', cost: 35, rate: 10, resource: 'biomass' },
  nook: { name: 'Research Nook', cost: 55, rate: 4, resource: 'insight' }
}
export const EVENT_TARGET = 12
export const DEMO_SIGNAL = { name: 'The Moss Gate', lat: 1.378, lng: 103.757, demo: true }
export const FOCUS = ['Wind', 'Root', 'Light']
export const mutationPercent = focus => focus === 'Light' ? 12 : 8

export function newPlayer(now) {
  return {
    version: 1, name: '', createdAt: now, lastSettledAt: now, balances: { biomass: 100, insight: 20, crystal: 0, influence: 0 },
    buildings: [{ id: 1, type: 'habitat', x: 5, y: 5, level: 1, readyAt: now, stored: 0 },
      { id: 2, type: 'grove', x: 7, y: 5, level: 1, readyAt: now, stored: 0 }],
    creature: null, mission: null, journal: [], tutorialDone: false, discovered: [], eventReward: false,
    eventContributions: 0, lastClaimAt: 0, operations: []
  }
}

export function settle(player, now) {
  for (const building of player.buildings) {
    const rate = BUILDINGS[building.type].rate * building.level
    const elapsed = Math.max(0, now - Math.max(player.lastSettledAt, building.readyAt))
    building.stored = Math.min(rate * 8, building.stored + rate * elapsed / HOUR)
  }
  const creature = player.creature
  if (creature && !player.mission) {
    creature.energy = Math.min(100, creature.energy + Math.max(0, now - player.lastSettledAt) * 15 / HOUR)
  }
  player.lastSettledAt = Math.max(player.lastSettledAt, now)
}

function journal(player, now, kind, title, detail) {
  player.journal.unshift({ id: player.nextJournalId ?? 1, at: now, kind, title, detail, read: false })
  player.nextJournalId = player.journal[0].id + 1
  player.journal = player.journal.slice(0, 60)
}

export function distance(a, b) {
  const rad = Math.PI / 180
  const hav = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(hav)))
}

export function signals() {
  const { SIGNAL_LAT, SIGNAL_LNG } = process.env
  const live = SIGNAL_LAT?.trim() && SIGNAL_LNG?.trim() && Number.isFinite(+SIGNAL_LAT) && Number.isFinite(+SIGNAL_LNG)
  return live ? { demo: DEMO_SIGNAL, field: { name: 'ITE College West Test Signal', lat: +SIGNAL_LAT, lng: +SIGNAL_LNG, demo: false } } : { demo: DEMO_SIGNAL }
}

function resolve(player, event, now) {
  const mission = player.mission
  if (!mission || mission.endsAt > now) return
  const tutorial = mission.type === 'tutorial'
  const success = tutorial || mission.roll < mission.chance
  const reward = tutorial ? 20 : success ? (mission.type === 'supply' ? 45 : 25) : 8
  player.balances.biomass += reward
  player.balances.insight += tutorial ? 8 : success ? 5 : 2
  if (tutorial) player.tutorialDone = true
  if (mission.contribute && event.total < EVENT_TARGET) {
    event.total++
    player.eventContributions++
  }
  player.mission = null
  journal(player, now, 'Expedition', MISSIONS[mission.type].name + (success ? ' complete' : ' returned early'),
    '+' + reward + ' Biomass. ' + (tutorial ? 'Choose a focus gene in Echoforms.' : success ? 'Your Echoform followed a faint Pulse trail.' : 'Your Echoform recovered a clue on the way home.'))
}

export function apply(player, event, action, args, now, random, availableSignals = signals()) {
  const fail = (message) => { throw new Error(message) }
  settle(player, now)
  resolve(player, event, now)
  if (action !== 'read' && action !== 'start' && !player.creature) fail('Choose your starter first.')
  switch (action) {
    case 'read': break
    case 'start': {
      if (player.creature) break
      const starter = Object.hasOwn(STARTERS, args.species) ? STARTERS[args.species] : null
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 24) : ''
      if (!starter || !name) fail('Enter a Keeper name and choose an Echoform.')
      player.name = name
      player.creature = { id: 'starter', species: args.species, form: args.species, energy: 100, stats: [...starter.stats], traits: [], focus: null, appearanceSeed: Math.floor(random * 1e9) }
      journal(player, now, 'Discovery', 'The first Echoform', args.species + ' joined your refuge.')
      break
    }
    case 'collect': {
      let collected = 0
      const sources = []
      for (const building of player.buildings) {
        if (args.id !== undefined && args.id !== building.id) continue
        const resource = BUILDINGS[building.type].resource
        if (!resource) continue
        const amount = Math.floor(building.stored)
        player.balances[resource] += amount
        building.stored -= amount
        collected += amount
        if (amount > 0) sources.push({ buildingId: building.id, resource, amount })
      }
      if (collected) journal(player, now, 'Colony', 'Production collected', collected + ' resources transferred to storage.')
      return sources
    }
    case 'build': {
      const { x, y, type } = args
      const spec = Object.hasOwn(BUILDINGS, type) ? BUILDINGS[type] : null
      if (!spec || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 11 || y < 0 || y > 11) fail('Choose a valid plot and structure.')
      if (player.buildings.some(b => b.x === x && b.y === y)) fail('That plot is occupied.')
      if (player.buildings.length >= 18 || (type === 'habitat' && player.buildings.some(b => b.type === type))) fail('This structure limit has been reached.')
      if (player.balances.biomass < spec.cost) fail('You need more Biomass.')
      player.balances.biomass -= spec.cost
      player.buildings.push({ id: player.buildings.length + 1, type, x, y, readyAt: now + 20_000, level: 1, stored: 0 })
      journal(player, now, 'Colony', 'Construction started', spec.name + ' will be ready in 20 seconds.')
      break
    }
    case 'upgrade': {
      const b = player.buildings.find(item => item.id === args.id)
      if (!b || b.readyAt > now || b.level >= 3) fail('That structure cannot be upgraded right now.')
      const cost = 20 * b.level
      if (player.balances.biomass < cost) fail('You need more Biomass.')
      player.balances.biomass -= cost
      b.level++
      b.readyAt = now + 15_000
      journal(player, now, 'Colony', 'Upgrade started', BUILDINGS[b.type].name + ' is upgrading to level ' + b.level + '.')
      break
    }
    case 'dispatch': {
      const type = args.type
      const spec = Object.hasOwn(MISSIONS, type) ? MISSIONS[type] : null
      if (!spec || player.mission || (type === 'tutorial' && player.tutorialDone)) fail('This expedition is unavailable.')
      if (player.creature.energy < spec.energy) fail('Your Echoform needs time to recover energy.')
      player.creature.energy -= spec.energy
      player.mission = { type, startedAt: now, endsAt: now + spec.minutes * 60_000, roll: random,
        chance: Math.min(.95, Math.max(.1, .45 + .015 * (player.creature.stats[spec.stat] - 10) - spec.difficulty)),
        contribute: args.contribute === true }
      break
    }
    case 'focus': {
      if (!player.tutorialDone || player.creature.focus || !FOCUS.includes(args.focus)) fail('Complete First Signal to choose a focus gene.')
      player.creature.focus = args.focus
      journal(player, now, 'Genetics', args.focus + ' focus chosen', 'Your focus changes the mutation odds at evolution.')
      break
    }
    case 'evolve': {
      const c = player.creature
      const branch = STARTERS[c.species].branches.indexOf(args.branch)
      if (!c.focus || c.form !== c.species || branch < 0 || player.balances.insight < 25 || now - player.createdAt < 20 * 60_000) fail('Evolution requires a focus gene, 25 Insight and 20 minutes of refuge age.')
      player.balances.insight -= 25
      c.form = args.branch
      const stat = branch === 0 ? 0 : 1
      c.stats[stat] = Math.min(20, c.stats[stat] + 3)
      const rare = mutationPercent(c.focus) / 100
      if (random < rare) c.traits.push('Luminous Fronds')
      else if (random < rare + .30) c.traits.push(c.focus + ' Affinity')
      journal(player, now, 'Genetics', 'Evolution observed', c.species + ' evolved into ' + c.form + '.')
      break
    }
    case 'discover': {
      const id = args.signal
      const signal = Object.hasOwn(availableSignals, id) ? availableSignals[id] : null
      if (!signal || player.discovered.includes(id)) fail('This signal is unavailable or already recorded.')
      if (!signal.demo) {
        const p = args.position
        if (!p || ![p.lat, p.lng, p.accuracy].every(Number.isFinite) || p.accuracy < 0 || p.accuracy > 50 ||
          Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) fail('Wait for GPS accuracy of 50 m or better.')
        if (distance(p, signal) > 75) fail('Move within 75 m of the signal.')
        if (now - player.lastClaimAt < 60_000) fail('Wait a minute between location claims.')
        player.lastClaimAt = now
      }
      player.discovered.push(id)
      player.balances.insight += 5
      if (!signal.demo) player.balances.influence++
      journal(player, now, signal.demo ? 'Demo' : 'Discovery', signal.name, '+5 Insight. A Pulse fragment has been added to your record.')
      break
    }
    case 'eventReward':
      if (event.total < EVENT_TARGET || !player.eventContributions || player.eventReward) fail('Take part in the completed event to claim a reward.')
      player.eventReward = true
      player.balances.crystal += 2
      journal(player, now, 'Regional event', 'The Verdant Pulse stabilized', '+2 Crystal for your contribution.')
      break
    case 'ack':
      for (const entry of player.journal) if (entry.id <= args.through) entry.read = true
      break
    default: fail('Unknown action.')
  }
}

export function view(player, event, now, availableSignals = signals()) {
  const mission = player.mission && { type: player.mission.type, endsAt: player.mission.endsAt, chance: player.mission.chance, contribute: player.mission.contribute }
  const { operations, lastClaimAt, ...state } = player
  return { player: { ...state, mission }, event: { total: event.total, target: EVENT_TARGET }, now, signals: availableSignals }
}
