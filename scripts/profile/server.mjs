// Loaded only by the disposable benchmark's next start process.
import { subscribe } from 'node:diagnostics_channel'
import { appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { trace } = createRequire(import.meta.url)('next/dist/compiled/@opentelemetry/api')
const file = process.env.PROFILE_FILE
const origin = process.env.SUPABASE_TEST_URL
if (!file || new URL(origin).hostname !== '127.0.0.1') throw Error('Local profiling only')

function begin(name) {
  const start = performance.now()
  return () => appendFileSync(file, JSON.stringify([name, start, performance.now()]) + '\n')
}

subscribe('http.server.request.start', ({ request, response }) => {
  if (!/^\/(inventory|shopping-list)(\?|$)/.test(request.url)) return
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
    return span
  },
  startActiveSpan(name, options, ...args) {
    return args.at(-1)(this.startSpan(name, options))
  },
}
trace.setGlobalTracerProvider({ getTracer: () => tracer })

const calls = new WeakMap()
const operations = new Set([
  'household_session_is_valid',
  'create_product_with_stock',
  'edit_product_with_stock',
  'record_stock_movement',
  'latest_pantry_action',
  'products',
  'members',
  'shopping_list',
  'categories',
  'stock_history',
  'list_household_members',
  'reminder_settings',
])
subscribe('undici:request:create', ({ request }) => {
  if (request.origin !== origin) return
  const path = request.path.split('?')[0]
  const rpc = path.split('/').at(-1)
  const name = operations.has(rpc) ? rpc : path.startsWith('/auth/') ? 'auth' : 'read'
  calls.set(request, begin(name))
})
subscribe('undici:request:trailers', ({ request }) => calls.get(request)?.())
