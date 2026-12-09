import { apply, view } from './domain.mjs'

export const randomRoll = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296

export function operate(player, event, request, now, roll, availableSignals) {
  const { action, args = {}, operationId } = request ?? {}
  if (typeof action !== 'string' || !args || typeof args !== 'object') throw new Error('Invalid action.')
  if (action !== 'read' && (typeof operationId !== 'string' || !/^[a-f0-9-]{36}$/i.test(operationId))) {
    throw new Error('Invalid operation identifier.')
  }
  let collection
  if (action === 'read' || !player.operations.includes(operationId)) {
    collection = apply(player, event, action, args, now, roll, availableSignals)
    if (action !== 'read') player.operations = [...player.operations.slice(-199), operationId]
  }
  return { ...view(player, event, now, availableSignals), ...(collection?.length ? { collection } : {}) }
}
