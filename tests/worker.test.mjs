import test from 'node:test'
import assert from 'node:assert/strict'
import { newPlayer } from '../functions/domain.mjs'
import worker, { saveAction } from '../worker/index.mjs'

const env = { FIREBASE_PROJECT_ID: 'test', APP_ORIGIN: 'https://example.com' }
const project = 'projects/test/databases/(default)/documents'
const active = project + '/genesisPlayers/keeper'
const event = project + '/genesisEvents/verdant-pulse'
const uid = 'keeper'
const action = (name, args) => ({ action: name, args, operationId: crypto.randomUUID() })

function fakeFirestore() {
  const docs = new Map()
  const calls = []
  const mock = {
    docs, calls, conflict: false,
    async fetch(url, { body }) {
      const input = JSON.parse(body)
      if (url.endsWith(':batchGet')) {
        calls.push('read')
        return Response.json(input.documents.map(name => docs.has(name) ? { found: docs.get(name) } : { missing: name }))
      }
      calls.push('commit')
      if (mock.conflict) {
        mock.conflict = false
        return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 })
      }
      for (const write of input.writes) {
        const previous = docs.get(write.update.name)
        assert.deepEqual(write.currentDocument, previous ? { updateTime: previous.updateTime } : { exists: false })
        docs.set(write.update.name, { ...write.update, updateTime: 'version-' + calls.length })
      }
      return Response.json({})
    }
  }
  return mock
}

test('anonymous and unexpected-origin requests are rejected before storage', async () => {
  const game = new URL('/game', 'https://worker.example.com')
  const denied = await worker.fetch(new Request(game, { method: 'POST', headers: { Origin: 'https://other.example.com' } }), env)
  assert.equal(denied.status, 403)
  const rejected = await worker.fetch(new Request(game, { method: 'POST', headers: { Origin: env.APP_ORIGIN } }), env)
  assert.equal(rejected.status, 401)
  assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), env.APP_ORIGIN)
})

test('ordinary reads preserve quota and duplicate mutations write once', async () => {
  const db = fakeFirestore()
  const start = action('start', { name: 'Fern', species: 'Mossling' })
  const call = input => saveAction(input, uid, env, 'mock', db.fetch)
  await call({ action: 'read' })
  await call(start)
  await call(start)
  await call({ action: 'read' })
  assert.deepEqual(db.calls, ['read', 'read', 'commit', 'read', 'read'])
  assert.equal(JSON.parse(db.docs.get(active).fields.state.stringValue).name, 'Fern')
  const isolated = await saveAction({ action: 'read' }, 'other-player', env, 'mock', db.fetch)
  assert.equal(isolated.player.creature, null)
})

test('a finished expedition and its contribution commit together after a conflict', async () => {
  const db = fakeFirestore()
  const now = Date.now()
  const player = newPlayer(now - 65_000)
  player.creature = { species: 'Mossling', energy: 100 }
  player.mission = { type: 'tutorial', startedAt: now - 61_000, endsAt: now - 1000, chance: 1, roll: .1, contribute: true }
  db.docs.set(active, { name: active, fields: { state: { stringValue: JSON.stringify(player) } }, updateTime: 'initial' })
  db.conflict = true
  const first = await saveAction({ action: 'read' }, uid, env, 'mock', db.fetch)
  assert.equal(first.player.balances.biomass, 120)
  assert.equal(first.event.total, 1)
  assert.equal(first.player.mission, null)
  const second = await saveAction({ action: 'read' }, uid, env, 'mock', db.fetch)
  assert.equal(second.player.balances.biomass, 120)
  assert.equal(second.event.total, 1)
  assert.ok(db.docs.has(event))
  assert.deepEqual(db.calls, ['read', 'commit', 'read', 'commit', 'read'])
})
