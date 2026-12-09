import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, createUserWithEmailAndPassword, EmailAuthProvider, getAuth, GoogleAuthProvider, linkWithCredential, linkWithPopup, signInAnonymously, signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth'
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions'
import { apply, DEMO_SIGNAL, newPlayer, view } from '../functions/domain.mjs'

const env = import.meta.env
export const solo = env.VITE_GENESIS_MODE === 'solo'
const workerURL = env.VITE_GENESIS_MODE === 'worker' ? env.VITE_GAME_API_URL : undefined
export const cloudWorker = Boolean(workerURL)
const projectId = solo ? undefined : env.VITE_FIREBASE_PROJECT_ID
const emulator = env.VITE_FIREBASE_EMULATOR_HOST
const app = projectId ? initializeApp({
  projectId, apiKey: env.VITE_FIREBASE_API_KEY || 'demo-key', authDomain: env.VITE_FIREBASE_AUTH_DOMAIN
}) : null
const auth = app && getAuth(app)
const functions = app && getFunctions(app, 'asia-southeast1')
if (auth && functions && emulator) {
  connectAuthEmulator(auth, 'http://' + emulator + ':9099', { disableWarnings: true })
  connectFunctionsEmulator(functions, emulator, 5001)
}
export const mode = solo ? 'Solo preview' : auth ? (emulator ? 'Firebase emulator' : 'Cloud save') : 'Local playtest'
export const googleEnabled = Boolean(auth)

export function googleProfile() {
  const profile = auth?.currentUser?.providerData.find(provider => provider.providerId === GoogleAuthProvider.PROVIDER_ID)
  if (!profile) return null
  let photo = ''
  if (profile.photoURL) {
    try {
      const url = new URL(profile.photoURL)
      if (url.protocol === 'https:' && /(^|\.)googleusercontent\.com$/.test(url.hostname)) photo = url.href
    } catch { /* A profile can be displayed without a photo. */ }
  }
  return { name: profile.displayName || 'Google Keeper', email: profile.email || '', photo }
}

export async function continueWithGoogle(link: boolean) {
  if (!auth) throw new Error('Google sign-in is available in the cloud edition.')
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const previous = auth.currentUser
  const result = link && previous ? await linkWithPopup(previous, provider) : await signInWithPopup(auth, provider)
  return previous?.uid !== result.user.uid
}

export async function account(email: string, password: string, intent: string) {
  if (!auth) throw new Error('Cross-device sign-in is available with Firebase configured.')
  if (intent === 'signin') await signInWithEmailAndPassword(auth, email, password)
  else if (auth.currentUser?.isAnonymous) await linkWithCredential(auth.currentUser, EmailAuthProvider.credential(email, password))
  else if (!auth.currentUser) await createUserWithEmailAndPassword(auth, email, password)
  else throw new Error('This refuge already has a linked account.')
}

export async function request(action = 'read', args: object = {}, operationId = globalThis.crypto.randomUUID?.()) {
  if (solo) {
    const key = 'project-genesis.solo.v1'
    const now = Date.now()
    const saved = localStorage.getItem(key)
    const player = saved ? JSON.parse(saved) : newPlayer(now)
    const event = { total: 0 }
    const signals = { demo: DEMO_SIGNAL }
    const collection = apply(player, event, action, { ...args, contribute: false }, now,
      crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296, signals)
    localStorage.setItem(key, JSON.stringify(player))
    return { ...view(player, event, now, signals), collection }
  }
  const data = { action, args, operationId: operationId ?? ([...crypto.getRandomValues(new Uint32Array(4))].map(x => x.toString(16).padStart(8, '0')).join('') + '----') }
  if (auth && functions) {
    await auth.authStateReady()
    if (!auth.currentUser) await signInAnonymously(auth)
    if (workerURL) {
      const response = await fetch(new URL('/game', workerURL), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser!.getIdToken() },
        body: JSON.stringify(data)
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Cloud saves are temporarily unavailable.')
      return result
    }
    return (await httpsCallable(functions, 'game')(data)).data
  }
  const res = await fetch('/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error || 'The refuge server is unavailable.')
  return result
}
