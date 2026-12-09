import { DEMO_SIGNAL, newPlayer } from '../functions/domain.mjs'
import { operate, randomRoll } from '../functions/operation.mjs'
import { firestoreToken, verifyPlayer } from './auth.mjs'

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function readRequest(request) {
  if (!request.body) throw new HttpError(400, 'A game action is required.')
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 8192) {
      await reader.cancel()
      throw new HttpError(413, 'Game action is too large.')
    }
    text += decoder.decode(value, { stream: true })
  }
  try { return JSON.parse(text + decoder.decode()) } catch { throw new HttpError(400, 'Invalid game action.') }
}

function getSignals(env) {
  const lat = Number(env.SIGNAL_LAT)
  const lng = Number(env.SIGNAL_LNG)
  const field = env.SIGNAL_LAT?.trim() && env.SIGNAL_LNG?.trim() && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  return field ? { demo: DEMO_SIGNAL, field: { name: 'ITE College West Test Signal', lat, lng, demo: false } } : { demo: DEMO_SIGNAL }
}

function storedDocument(name, data, existing) {
  return {
    update: { name, fields: { state: { stringValue: JSON.stringify(data) } } },
    currentDocument: existing ? { updateTime: existing.updateTime } : { exists: false }
  }
}

export async function saveAction(input, uid, env, token, transport = fetch) {
  const root = 'projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents'
  const api = 'https://firestore.googleapis.com/v1/' + root
  const playerName = root + '/genesisPlayers/' + uid
  const eventName = root + '/genesisEvents/verdant-pulse'
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  const roll = randomRoll()
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await transport(api + ':batchGet', {
      method: 'POST', headers, body: JSON.stringify({ documents: [playerName, eventName] })
    })
    if (!res.ok) throw new Error('Firestore read failed.')
    const documents = indexDocuments(await res.json())
    const existingPlayer = documents.get(playerName)
    const existingEvent = documents.get(eventName)
    const now = Date.now()
    const player = existingPlayer ? JSON.parse(existingPlayer.fields.state.stringValue) : newPlayer(now)
    const event = existingEvent ? JSON.parse(existingEvent.fields.state.stringValue) : { total: 0 }
    const oldTotal = event.total
    const complete = Boolean(player.mission && player.mission.endsAt <= now)
    const duplicate = input?.action !== 'read' && player.operations.includes(input?.operationId)
    let result
    try {
      result = operate(player, event, input, now, roll, getSignals(env))
    } catch (error) {
      throw new HttpError(400, error.message)
    }
    if (duplicate || (input.action === 'read' && !complete)) return result
    const writes = [storedDocument(playerName, player, existingPlayer)]
    if (event.total !== oldTotal) writes.push(storedDocument(eventName, event, existingEvent))
    const commit = await transport(api + ':commit', { method: 'POST', headers, body: JSON.stringify({ writes }) })
    if (commit.ok) return result
    const conflict = (await commit.json().catch(() => null))?.error?.status
    if (!['ABORTED', 'FAILED_PRECONDITION', 'ALREADY_EXISTS'].includes(conflict)) throw new Error('Firestore commit failed.')
  }
  throw new HttpError(409, 'Your refuge changed in another session. Try again.')
}

function indexDocuments(rows) {
  const entries = new Map()
  for (const row of rows) {
    if (row.found) entries.set(row.found.name, row.found)
    else if (row.missing) entries.set(row.missing, null)
  }
  if (entries.size !== 2) throw new Error('Firestore returned incomplete results.')
  return entries
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path !== '/game') return new Response('Not found', { status: 404 })
    const origin = request.headers.get('Origin')
    if (origin !== env.APP_ORIGIN) return new Response('Origin not allowed', { status: 403 })
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin'
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed.' }, { status: 405, headers })
    const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w.-]+)$/)?.[1]
    let uid
    try { if (bearer && bearer.length <= 4096) uid = await verifyPlayer(bearer, env.FIREBASE_PROJECT_ID) } catch { /* Reject invalid tokens. */ }
    if (!uid) return Response.json({ error: 'Sign in to open your refuge.' }, { status: 401, headers })
    try {
      const input = await readRequest(request)
      const result = await saveAction(input, uid, env, await firestoreToken(env))
      return Response.json(result, { headers })
    } catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status, headers })
      return Response.json({ error: 'Cloud saves are temporarily unavailable.' }, { status: 503, headers })
    }
  }
}
