import type { Metadata } from 'next'
import { Suspense } from 'react'
import { z } from 'zod'

export const metadata: Metadata = {
  title: 'Unsubscribe from grocery reminders',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
}

export default function UnsubscribePage({ searchParams }: PageProps<'/reminders/unsubscribe'>) {
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Low-stock email reminders</h1>
      <Suspense fallback={<p>Loading unsubscribe form…</p>}>
        <UnsubscribeForm searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

async function UnsubscribeForm({
  searchParams,
}: Pick<PageProps<'/reminders/unsubscribe'>, 'searchParams'>) {
  const params = await searchParams
  if (params.done === '1') return <p>Your unsubscribe request has been processed.</p>

  const token = z.uuid().safeParse(params.token)
  if (!token.success) return <p>This unsubscribe link is unavailable.</p>

  return (
    <form action="/reminders/unsubscribe/confirm" method="post" className="space-y-3">
      {params.retry === '1' && <p role="alert">Unable to unsubscribe. Try again.</p>}
      <input type="hidden" name="token" value={token.data} />
      <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-white">
        Unsubscribe from reminders
      </button>
    </form>
  )
}
