'use client'

import { useRouter } from 'next/navigation'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from 'react'
import type { ReactNode } from 'react'

import styles from './pantry.module.css'

export const HouseholdVisible = createContext(true)
export const RecheckOnArrival = createContext<React.RefObject<boolean> | null>(null)

// The loading boundary and the verified page must respond to the same events.
export function watchHouseholdAccess(
  hide: (status: 'paused' | 'offline') => void,
  refresh: () => void,
) {
  if (!navigator.onLine) hide('offline')
  else if (document.visibilityState === 'hidden') hide('paused')

  const events = new AbortController()
  const options = { signal: events.signal }
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') hide('paused')
      else refresh()
    },
    options,
  )
  window.addEventListener('offline', () => hide('offline'), options)
  window.addEventListener('online', refresh, options)
  window.addEventListener('focus', refresh, options)
  window.addEventListener('pagehide', () => hide('paused'), options)
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) refresh()
    },
    options,
  )
  return () => events.abort()
}

type RefreshState =
  | { status: 'idle' | 'paused' | 'offline' | 'checking' | 'failed' }
  | { status: 'refreshing'; previous: string; scope: string }

export function HouseholdView({
  loginPath,
  children,
  scope,
  version,
}: {
  loginPath: string
  children: ReactNode
  scope: string | null
  version: string
}) {
  const router = useRouter()
  const recheckRef = useContext(RecheckOnArrival)
  const content = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const current = useRef({ scope, version, visible: false })
  const [retained, setRetained] = useState({ scope, children })
  const [state, setState] = useState<RefreshState>({ status: 'idle' })
  const [pending, startTransition] = useTransition()
  const refreshed =
    state.status === 'refreshing' && state.previous !== version && state.scope === scope && !pending
  const visible = scope !== null && (state.status === 'idle' || refreshed)

  // Keep the open form mounted, and hidden, if the route refresh cannot verify access.
  if (scope !== null && (retained.scope !== scope || retained.children !== children)) {
    setRetained({ scope, children })
  }
  if (refreshed) setState({ status: 'idle' })

  useLayoutEffect(() => {
    current.current = { scope: scope ?? retained.scope, version, visible }
  }, [retained.scope, scope, version, visible])

  const hide = useCallback((status: 'paused' | 'offline') => {
    request.current?.abort()
    request.current = null
    if (content.current) content.current.hidden = true
    setState({ status })
  }, [])

  const refresh = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    if (!navigator.onLine) {
      hide('offline')
      return
    }

    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    if (content.current) content.current.hidden = true
    setState({ status: 'checking' })

    const timeout = window.setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch('/household-access', {
        cache: 'no-store',
        signal: controller.signal,
      })

      if (request.current !== controller) return
      if (response.status === 401) {
        window.location.replace(loginPath)
        return
      }
      if (!response.ok) throw new Error('Household verification failed')

      const access: { scope?: string; hasMembership?: boolean } = await response.json()
      if (request.current !== controller) return
      if (typeof access.scope !== 'string' || typeof access.hasMembership !== 'boolean') {
        throw new Error('Household verification failed')
      }

      const previous = current.current
      if (
        (previous.scope !== null && previous.scope !== access.scope) ||
        (!access.hasMembership && window.location.pathname !== '/')
      ) {
        window.location.replace('/')
        return
      }

      setState({ status: 'refreshing', previous: previous.version, scope: access.scope })
      startTransition(() => router.refresh())
    } catch {
      if (request.current === controller) {
        setState({ status: navigator.onLine ? 'failed' : 'offline' })
      }
    } finally {
      window.clearTimeout(timeout)
      if (request.current === controller) request.current = null
    }
  }, [hide, loginPath, router])

  useLayoutEffect(() => {
    const stop = watchHouseholdAccess(hide, refresh)
    if (recheckRef?.current && navigator.onLine && document.visibilityState === 'visible') {
      recheckRef.current = false
      void refresh()
    }

    return () => {
      // Navigation can replace this page mid-check, before a loading boundary
      // ever mounted. The incoming page must finish verifying access.
      if (recheckRef && (request.current || !current.current.visible)) recheckRef.current = true
      request.current?.abort()
      request.current = null
      stop()
    }
  }, [hide, refresh, recheckRef])

  useEffect(() => {
    if (state.status !== 'refreshing' || !pending) return
    const timeout = window.setTimeout(() => setState({ status: 'failed' }), 10_000)
    return () => window.clearTimeout(timeout)
  }, [pending, state])

  const checking =
    state.status === 'paused' ||
    state.status === 'checking' ||
    (state.status === 'refreshing' && pending)

  return (
    <>
      {!visible && (
        <section className="mx-auto w-full max-w-lg space-y-3 p-6">
          <p role="status">
            {checking
              ? 'Checking household access…'
              : state.status === 'offline'
                ? 'You’re offline. Reconnect to see your household.'
                : 'Unable to verify household access.'}
          </p>
          {!checking && (
            <button type="button" className="underline" onClick={refresh}>
              Retry
            </button>
          )}
        </section>
      )}
      <div key={retained.scope} ref={content} hidden={!visible}>
        <HouseholdVisible value={visible}>{retained.children}</HouseholdVisible>
        <div className={styles.refresh}>
          <button
            type="button"
            className="min-h-11 cursor-pointer text-sm underline"
            onClick={refresh}
          >
            Refresh household
          </button>
        </div>
      </div>
    </>
  )
}
