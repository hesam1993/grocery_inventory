import { withSupabase } from 'npm:@supabase/server@1'

import { runReminderDigests, sendDigest } from './delivery.mjs'

function deliveryConfig() {
  const environment = Deno.env.get('REMINDER_ENVIRONMENT')
  const apiKey = Deno.env.get('REMINDER_RESEND_API_KEY')?.trim()
  const sender = Deno.env.get('REMINDER_FROM')?.trim()
  const app = URL.parse(Deno.env.get('REMINDER_APP_ORIGIN') ?? '')
  const allowlist = (Deno.env.get('REMINDER_ALLOWED_RECIPIENTS') ?? '')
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

const reminderDigests = {
  fetch: withSupabase({ auth: 'secret:reminder-cron' }, async (request, { supabaseAdmin }) => {
    if (request.method !== 'POST') {
      return Response.json(
        { status: 'method_not_allowed' },
        { status: 405, headers: { Allow: 'POST' } },
      )
    }
    if (Deno.env.get('REMINDER_DIGESTS_ENABLED') !== 'true') {
      return Response.json({ status: 'paused' })
    }
    const config = deliveryConfig()
    if (!config) {
      return Response.json({ status: 'configuration_required' }, { status: 503 })
    }

    try {
      const outcomes = await runReminderDigests({
        async claim() {
          const { data, error } = await supabaseAdmin.rpc('claim_reminder_digest', {
            p_sender: config.sender,
            p_app_origin: config.appOrigin,
            p_allowed_recipients: config.allowlist,
          })
          if (error) throw new Error('reminder_claim_failed')
          return data
        },
        async finish(delivery, result) {
          const { data, error } = await supabaseAdmin.rpc('finish_reminder_digest', {
            p_id: delivery.id,
            p_attempt_id: delivery.attemptId,
            p_result: result.result,
            p_outcome: result.outcome,
            p_provider_id: result.providerId ?? null,
            p_acceptance_uncertain: result.acceptanceUncertain ?? false,
          })
          if (error) throw new Error('reminder_finish_failed')
          return data
        },
        send: (delivery) =>
          Date.parse(delivery.expiresAt) <= Date.now()
            ? { result: 'skipped', outcome: 'day_expired' }
            : sendDigest(delivery, config.apiKey),
      })
      console.info('Reminder digest outcomes', outcomes)
      return Response.json(outcomes)
    } catch (error) {
      console.error(
        'Reminder digest job failed',
        error instanceof Error ? error.message : 'unknown',
      )
      return Response.json({ status: 'job_failed' }, { status: 503 })
    }
  }),
}

export default reminderDigests
