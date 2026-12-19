'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import type { ReactNode } from 'react'

type RefreshState =
  | { status: 'idle' | 'paused' | 'offline' | 'checking' | 'failed' }
  | { status: 'refreshing'; previous: string; scope: string }

export function HouseholdView({
  children,
  scope,
  version,
}: {
  children: ReactNode
  scope: string | null
  version: string
}) {
  const router = useRouter()
  const content = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const current = useRef({ scope, version })
  const [state, setState] = useState<RefreshState>({ status: 'idle' })
  const [pending, startTransition] = useTransition()
  const refreshed =
    state.status === 'refreshing' && state.previous !== version && state.scope === scope && !pending
  const visible = scope !== null && (state.status === 'idle' || refreshed)

  useLayoutEffect(() => {
    current.current = { scope, version }
  }, [scope, version])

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
        window.location.replace('/login')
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
  }, [hide, router])

  useLayoutEffect(() => {
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') {
        hide('paused')
      } else {
        void refresh()
      }
    }
    const offline = () => hide('offline')
    const pageHidden = () => hide('paused')
    const pageShown = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh()
    }

    if (!navigator.onLine) offline()
    else if (document.visibilityState === 'hidden') pageHidden()

    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('offline', offline)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('pagehide', pageHidden)
    window.addEventListener('pageshow', pageShown)
    return () => {
      request.current?.abort()
      request.current = null
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pagehide', pageHidden)
      window.removeEventListener('pageshow', pageShown)
    }
  }, [hide, refresh])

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
      {visible ? (
        <div className="mx-auto w-full max-w-lg px-6 pt-3">
          <button type="button" className="text-sm underline" onClick={refresh}>
            Refresh household
          </button>
        </div>
      ) : (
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
      <div key={scope} ref={content} hidden={!visible}>
        {children}
      </div>
    </>
  )
}
