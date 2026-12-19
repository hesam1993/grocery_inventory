const RESEND_EMAILS = 'https://api.resend.com/emails'

export async function sendDigest(delivery, apiKey, request = fetch, timeout = 8_000) {
  try {
    const response = await request(RESEND_EMAILS, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': delivery.idempotencyKey,
      },
      body: JSON.stringify(delivery.payload),
    })

    if (response.ok || response.status === 409) {
      const body = await response.json().catch(() => null)
      if (response.ok) {
        return typeof body?.id === 'string' && body.id
          ? { result: 'accepted', outcome: 'provider_accepted', providerId: body.id }
          : { result: 'retry', outcome: 'unconfirmed_response', acceptanceUncertain: true }
      }
      if (body?.name === 'concurrent_idempotent_requests') {
        return { result: 'retry', outcome: 'provider_in_progress', acceptanceUncertain: true }
      }
    }

    return {
      result:
        response.status === 408 || response.status === 429 || response.status >= 500
          ? 'retry'
          : 'failed',
      outcome: `provider_${response.status}`,
      acceptanceUncertain: response.status === 408 || response.status >= 500,
    }
  } catch {
    return { result: 'retry', outcome: 'unconfirmed_response', acceptanceUncertain: true }
  }
}

export function sendAuthorizedDigest(delivery, apiKey, request = fetch, now = Date.now()) {
  const untilMidnight = Date.parse(delivery.expiresAt) - now
  const untilLeaseExpires = Date.parse(delivery.leaseUntil) - now
  if (untilMidnight <= 0) return { result: 'skipped', outcome: 'day_expired' }
  if (!(untilLeaseExpires > 0) || !Number.isFinite(untilMidnight)) {
    return { result: 'retry', outcome: 'authorization_expired' }
  }
  return sendDigest(delivery, apiKey, request, Math.min(8_000, untilMidnight, untilLeaseExpires))
}

export async function runReminderDigests({ claim, authorize, finish, send }) {
  const outcomes = { accepted: 0, retry: 0, failed: 0, skipped: 0, unrecorded: 0 }
  const deadline = Date.now() + 50_000

  for (let count = 0; count < 25 && Date.now() < deadline; count += 1) {
    const lease = await claim()
    if (!lease) break
    const delivery = lease.status === 'claimed' ? await authorize(lease) : null
    if (!delivery) {
      outcomes.skipped += 1
      continue
    }

    const result = await send(delivery)
    if (await finish(lease, result)) {
      outcomes[result.result] += 1
    } else {
      outcomes.unrecorded += 1
    }
  }

  return outcomes
}
