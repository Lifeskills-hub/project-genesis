import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { newPlayer } from './domain.mjs'
import { operate, randomRoll } from './operation.mjs'

initializeApp()
const db = getFirestore()

export const game = onCall({ region: 'asia-southeast1', maxInstances: 5 }, async ({ auth, data }) => {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in to open your refuge.')
  const playerRef = db.doc('players/' + auth.uid)
  const eventRef = db.doc('events/verdant-pulse')
  const now = Date.now()
  const roll = randomRoll()
  return db.runTransaction(async transaction => {
    const [playerDoc, eventDoc] = await transaction.getAll(playerRef, eventRef)
    const player = playerDoc.data() ?? newPlayer(now)
    const event = eventDoc.data() ?? { total: 0 }
    const previousTotal = event.total
    let result
    try {
      result = operate(player, event, data, now, roll)
    } catch (error) {
      throw new HttpsError('failed-precondition', error.message)
    }
    transaction.set(playerRef, player)
    if (event.total !== previousTotal) transaction.set(eventRef, event)
    return result
  })
})
