import { decodeProtectedHeader, importPKCS8, importX509, jwtVerify, SignJWT } from 'jose'

const certURL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
const tokenURL = 'https://oauth2.googleapis.com/token'
let certificates = { expires: 0, keys: {} }
let googleAuth

export async function verifyPlayer(token, project) {
  const { alg, kid } = decodeProtectedHeader(token)
  if (alg !== 'RS256' || typeof kid !== 'string') throw new Error('Invalid token header.')
  if (Date.now() >= certificates.expires) {
    const res = await fetch(certURL)
    if (!res.ok) throw new Error('Firebase signing keys unavailable.')
    certificates = {
      keys: await res.json(),
      expires: Date.now() + Number(res.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] ?? 300) * 1000
    }
  }
  if (!Object.hasOwn(certificates.keys, kid)) throw new Error('Unknown signing key.')
  const key = await importX509(certificates.keys[kid], 'RS256')
  const { payload } = await jwtVerify(token, key, {
    algorithms: ['RS256'], issuer: 'https://securetoken.google.com/' + project, audience: project,
    requiredClaims: ['exp', 'iat', 'auth_time', 'sub']
  })
  const now = Date.now() / 1000
  if (!Number.isFinite(payload.iat) || payload.iat > now || !Number.isFinite(payload.auth_time) ||
    payload.auth_time > now || !/^[\w-]{1,128}$/.test(payload.sub)) throw new Error('Invalid token claims.')
  return payload.sub
}

export async function firestoreToken(env) {
  if (googleAuth?.secret === env.FIRESTORE_SERVICE_ACCOUNT && googleAuth.expires > Date.now() + 60_000) return googleAuth.token
  const account = JSON.parse(env.FIRESTORE_SERVICE_ACCOUNT)
  if (account.project_id !== env.FIREBASE_PROJECT_ID) throw new Error('Firestore credential project mismatch.')
  const key = await importPKCS8(account.private_key, 'RS256')
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
    .setProtectedHeader({ alg: 'RS256', kid: account.private_key_id })
    .setIssuer(account.client_email).setAudience(tokenURL).setIssuedAt().setExpirationTime('55m').sign(key)
  const response = await fetch(tokenURL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  })
  if (!response.ok) throw new Error('Firestore credential unavailable.')
  const { access_token, expires_in } = await response.json()
  if (typeof access_token !== 'string' || !Number.isFinite(expires_in)) throw new Error('Invalid Google access token response.')
  googleAuth = { secret: env.FIRESTORE_SERVICE_ACCOUNT, token: access_token, expires: Date.now() + expires_in * 1000 }
  return access_token
}
