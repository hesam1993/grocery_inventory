import 'server-only'
import { supabaseConfig } from '@/src/lib/supabase/config'

export function googleOrigin() {
  const value = process.env.GOOGLE_AUTH_ORIGIN
  if (!value) return
  const url = URL.parse(value)
  if (url?.origin !== value) return
  if (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return value
}

export async function googleEnabled() {
  if (!googleOrigin()) return false
  try {
    const response = await fetch(supabaseConfig.url + '/auth/v1/settings', {
      headers: { apikey: supabaseConfig.publishableKey },
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    })
    return response.ok && (await response.json()).external?.google === true
  } catch {
    console.warn('Google sign-in settings unavailable.')
    return false
  }
}
