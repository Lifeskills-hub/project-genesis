import { createServer } from 'node:http'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createServer as viteServer } from 'vite'
import { newPlayer } from './functions/domain.mjs'
import { operate, randomRoll } from './functions/operation.mjs'

const savePath = process.env.GENESIS_SAVE_PATH || '.genesis/save.json'
const apiPort = Number(process.env.GENESIS_API_PORT || 8787)
let state = { players: {}, event: { total: 0 } }
mkdirSync('.genesis', { recursive: true })
try {
  state = JSON.parse(readFileSync(savePath, 'utf8'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const api = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.url !== '/api/game' || req.method !== 'POST') {
      res.writeHead(404).end('{}')
      return
    }
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 8192) throw new Error('Request is too large.')
    }
    const request = JSON.parse(body)
    const supplied = req.headers.cookie?.match(/(?:^|; )genesis_session=([a-f0-9]{64})(?:;|$)/)?.[1]
    const token = supplied && Object.hasOwn(state.players, supplied) ? supplied : randomBytes(32).toString('hex')
    const now = Date.now()
    const player = structuredClone(state.players[token] ?? newPlayer(now))
    const event = { ...state.event }
    const response = operate(player, event, request, now, randomRoll())
    const next = { players: { ...state.players, [token]: player }, event }
    writeFileSync(savePath + '.tmp', JSON.stringify(next))
    renameSync(savePath + '.tmp', savePath)
    state = next
    if (token !== supplied) res.setHeader('Set-Cookie', 'genesis_session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000')
    res.end(JSON.stringify(response))
  } catch (error) {
    res.writeHead(400).end(JSON.stringify({ error: error.message }))
  }
})

await new Promise((resolve, reject) => api.once('error', reject).listen(apiPort, '127.0.0.1', resolve))
try {
  const vite = await viteServer()
  await vite.listen()
  vite.printUrls()
} catch (error) {
  api.close()
  throw error
}
