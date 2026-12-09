import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { apply, newPlayer, view } from '../functions/domain.mjs'
import { operate } from '../functions/operation.mjs'

const origin = 1_800_000_000_000
const hour = 3_600_000
function fixture() {
  const player = newPlayer(origin)
  const event = { total: 0 }
  apply(player, event, 'start', { name: 'Keeper', species: 'Mossling' }, origin, .1)
  return { player, event }
}

test('four hours of offline production and eight-hour storage cap', () => {
  const { player, event } = fixture()
  apply(player, event, 'read', {}, origin + 4 * hour, .1)
  assert.equal(player.buildings[1].stored, 40)
  apply(player, event, 'read', {}, origin + hour, .1)
  assert.equal(player.buildings[1].stored, 40)
  apply(player, event, 'collect', {}, origin + 20 * hour, .1)
  assert.equal(player.balances.biomass, 180)
  apply(player, event, 'collect', {}, origin + 20 * hour, .1)
  assert.equal(player.balances.biomass, 180)
})

test('mission retry, single completion and shared contribution', () => {
  const { player, event } = fixture()
  const input = { action: 'dispatch', args: { type: 'tutorial', contribute: true }, operationId: randomUUID() }
  operate(player, event, input, origin, .7)
  operate(player, event, input, origin + 1, .2)
  assert.equal(player.mission.roll, .7)
  assert.equal(view(player, event, origin).player.mission.roll, undefined)
  assert.throws(() => apply(player, event, 'dispatch', { type: 'survey' }, origin + 100, .1), /unavailable/)
  apply(player, event, 'read', {}, origin + 60_000, .1)
  apply(player, event, 'read', {}, origin + 60_000, .1)
  assert.equal(player.balances.biomass, 120)
  assert.equal(event.total, 1)
  assert.equal(player.journal.filter(item => item.kind === 'Expedition').length, 1)
})

test('compatible evolution branches and bounded mutation', () => {
  const { player, event } = fixture()
  assert.throws(() => apply(player, event, 'focus', { focus: 'Wind' }, origin, 0), /Complete First Signal/)
  apply(player, event, 'dispatch', { type: 'tutorial' }, origin, 0)
  apply(player, event, 'focus', { focus: 'Wind' }, origin + 60_000, 0)
  const now = origin + 1_200_000
  assert.throws(() => apply(player, event, 'evolve', { branch: 'Bastion' }, now, 0), /Evolution requires/)
  apply(player, event, 'evolve', { branch: 'Canopywing' }, now, .01)
  assert.deepEqual(player.creature.traits, ['Luminous Fronds'])
  assert.equal(player.creature.stats[1], 11)
  assert.throws(() => apply(player, event, 'evolve', { branch: 'Thornback' }, now, 0), /Evolution requires/)
})

test('field discovery requires accurate proximity and does not store coordinates', () => {
  const { player, event } = fixture()
  const field = { name: 'Field trial', lat: 1.38, lng: 103.75, demo: false }
  const discover = position => apply(player, event, 'discover', { signal: 'field', position }, origin, 0, { field })
  assert.throws(() => discover({ ...field, accuracy: 51 }), /GPS accuracy/)
  assert.throws(() => discover({ lat: 1.48, lng: 103.75, accuracy: 10 }), /within 75/)
  discover({ ...field, accuracy: 15 })
  assert.equal(player.balances.influence, 1)
  assert.throws(() => discover({ ...field, accuracy: 15 }), /already recorded/)
  assert.equal(JSON.stringify(player).includes('103.75'), false)
})

test('building retries cannot spend twice or overlap a plot', () => {
  const { player, event } = fixture()
  const build = { action: 'build', args: { type: 'nook', x: 8, y: 7 }, operationId: randomUUID() }
  operate(player, event, build, origin, .1)
  operate(player, event, build, origin, .1)
  assert.throws(() => operate(player, event, { ...build, operationId: randomUUID() }, origin, .1), /occupied/)
  assert.equal(player.balances.biomass, 45)
  assert.equal(player.buildings.length, 3)
})

test('collecting one building reports its award and leaves other production ready', () => {
  const { player, event } = fixture()
  apply(player, event, 'build', { type: 'nook', x: 8, y: 7 }, origin, 0)
  const request = { action: 'collect', args: { id: 2 }, operationId: randomUUID() }
  const now = origin + 2 * hour
  const result = operate(player, event, request, now, .1)
  assert.deepEqual(result.collection, [{ buildingId: 2, resource: 'biomass', amount: 20 }])
  assert.equal(result.player.buildings[1].stored, 0)
  assert.ok(result.player.buildings[2].stored > 1)
  assert.equal(operate(player, event, request, now, .1).collection, undefined)
})
