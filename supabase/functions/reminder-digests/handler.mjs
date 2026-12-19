import { runReminderDigests, sendAuthorizedDigest } from './delivery.mjs'

function deliveryConfig(env) {
  const environment = env('REMINDER_ENVIRONMENT')
  const apiKey = env('REMINDER_RESEND_API_KEY')?.trim()
  const sender = env('REMINDER_FROM')?.trim()
  const app = URL.parse(env('REMINDER_APP_ORIGIN') ?? '')
  const allowlist = (env('REMINDER_ALLOWED_RECIPIENTS') ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)

  if (
    !apiKey ||
    !sender ||
    app?.protocol !== 'https:' ||
    app.username ||
    app.password ||
    app.pathname !== '/' ||
    app.search ||
    app.hash ||
    (environment !== 'production' && environment !== 'staging') ||
    (environment === 'staging' && allowlist.length === 0)
  ) {
    return null
  }

  return { apiKey, sender, appOrigin: app.origin, allowlist: allowlist.length ? allowlist : null }
}

export async function handleReminderJob(request, supabaseAdmin, env) {
  if (request.method !== 'POST') {
    return Response.json(
      { status: 'method_not_allowed' },
      { status: 405, headers: { Allow: 'POST' } },
    )
  }
  if (env('REMINDER_DIGESTS_ENABLED') !== 'true') {
    return Response.json({ status: 'paused' })
  }
  const config = deliveryConfig(env)
  if (!config) {
    return Response.json({ status: 'configuration_required' }, { status: 503 })
  }

  const parameters = {
    p_sender: config.sender,
    p_app_origin: config.appOrigin,
    p_allowed_recipients: config.allowlist,
  }

  try {
    const outcomes = await runReminderDigests({
      async claim() {
        const { data, error } = await supabaseAdmin.rpc('claim_reminder_digest', parameters)
        if (error) throw new Error('reminder_claim_failed')
        return data
      },
      async authorize(lease) {
        const { data, error } = await supabaseAdmin.rpc('authorize_reminder_digest', {
          ...parameters,
          p_id: lease.id,
          p_attempt_id: lease.attemptId,
        })
        if (error) throw new Error('reminder_authorize_failed')
        return data
      },
      async finish(lease, result) {
        const { data, error } = await supabaseAdmin.rpc('finish_reminder_digest', {
          p_id: lease.id,
          p_attempt_id: lease.attemptId,
          p_result: result.result,
          p_outcome: result.outcome,
          p_provider_id: result.providerId ?? null,
          p_acceptance_uncertain: result.acceptanceUncertain ?? false,
        })
        if (error) throw new Error('reminder_finish_failed')
        return data
      },
      send: (delivery) => sendAuthorizedDigest(delivery, config.apiKey),
    })
    console.info('Reminder digest outcomes', outcomes)
    return Response.json(outcomes)
  } catch (error) {
    console.error('Reminder digest job failed', error instanceof Error ? error.message : 'unknown')
    return Response.json({ status: 'job_failed' }, { status: 503 })
  }
}
