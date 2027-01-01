// Loaded only by the disposable benchmark's next start process.
import { subscribe } from 'node:diagnostics_channel'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dataApiOperations } from './metrics.mjs'

const { trace } = createRequire(import.meta.url)('next/dist/compiled/@opentelemetry/api')
const file = process.env.PROFILE_FILE
const origin = process.env.SUPABASE_TEST_URL
if (!file || new URL(origin).hostname !== '127.0.0.1') throw Error('Local profiling only')

// Shared local clock for the browser frame and the last write response.
const offset = performance.timeOrigin - Number(process.env.PROFILE_START)
function begin(name, call) {
  const start = offset + performance.now()
  return () =>
    appendFileSync(
      file,
      JSON.stringify([name, start, offset + performance.now(), call?.rows]) + '\n',
    )
}

if (process.env.PROFILE_NAVIGATION === '1') {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!['claims', 'proxyClaims'].includes(entry.name)) continue
      const start = offset + entry.startTime
      appendFileSync(file, JSON.stringify([entry.name, start, start + entry.duration]) + '\n')
    }
  }).observe({ entryTypes: ['measure'] })
}

subscribe('http.server.request.start', ({ request, response }) => {
  if (
    process.env.PROFILE_ACTIONS === '1' &&
    request.method === 'POST' &&
    (request.url.startsWith('/invitations/') || request.url === '/reminders/unsubscribe/confirm')
  ) {
    response.once('finish', begin('action'))
    return
  }
  if (!/^\/(inventory|shopping-list|activity|household-access)?(\?|$)/.test(request.url)) return
  response.once('finish', begin(request.method === 'POST' ? 'action' : 'navigation'))
})

// Consume only Next's fixed operation type. Span names may include full URLs.
const tracer = {
  startSpan(_name, options) {
    const span = trace.wrapSpanContext({
      traceId: '0'.repeat(32),
      spanId: '0'.repeat(16),
      traceFlags: 0,
    })
    const type = options?.attributes?.['next.span_type']
    if (type === 'Middleware.execute') span.end = begin('proxy')
    if (
      type === 'BaseServer.renderToResponseWithComponents' &&
      process.env.PROFILE_NAVIGATION === '1'
    )
      span.end = begin('render')
    return span
  },
  startActiveSpan(name, options, ...args) {
    return args.at(-1)(this.startSpan(name, options))
  },
}
trace.setGlobalTracerProvider({ getTracer: () => tracer })

const calls = new WeakMap()
subscribe('undici:request:create', ({ request }) => {
  if (request.origin !== origin) return
  const path = request.path.split('?')[0]
  const rpc = path.split('/').at(-1)
  const name = dataApiOperations.has(rpc) ? rpc : path.startsWith('/auth/') ? 'auth' : 'read'
  const call = { name }
  call.end = begin(name, call)
  calls.set(request, call)
})
subscribe('undici:request:headers', ({ request, response }) => {
  const call = calls.get(request)
  if (request.method === 'HEAD' || !call || !['products', 'shopping_list'].includes(call.name))
    return
  const headers = response.headers
  for (let i = 0; i < headers.length; i += 2) {
    if (headers[i].toString().toLowerCase() !== 'content-range') continue
    const range = /^(\d+)-(\d+)\//.exec(headers[i + 1].toString())
    call.rows = range ? Number(range[2]) - Number(range[1]) + 1 : 0
  }
})
subscribe('undici:request:trailers', ({ request }) => {
  calls.get(request)?.end()
})

// Fault injection is confined to the disposable loopback profiler.
if (process.env.PROFILE_DASHBOARD === '1' || process.env.PROFILE_AUTHORIZATION === '1') {
  const request = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const matches = (marker) =>
      url.origin === origin &&
      existsSync(file + marker) &&
      url.pathname.endsWith('/' + readFileSync(file + marker, 'utf8'))
    if (matches('.unavailable'))
      return Response.json(
        { message: 'Unavailable' },
        { status: 503, headers: { 'Retry-After': '0' } },
      )
    if (matches('.hold')) {
      // Release only after Chrome has interacted with the pending page.
      const deadline = Date.now() + 10000
      while (existsSync(file + '.hold') && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25))
      return Response.json({ message: 'Unavailable' }, { status: 403 })
    }
    return request(input, init)
  }
}
