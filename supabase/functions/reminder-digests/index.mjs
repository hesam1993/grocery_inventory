import { withSupabase } from 'npm:@supabase/server@1'

import { handleReminderJob } from './handler.mjs'

const reminderDigests = {
  fetch: withSupabase({ auth: 'secret:reminder_cron' }, (request, { supabaseAdmin }) =>
    handleReminderJob(request, supabaseAdmin, (name) => Deno.env.get(name)),
  ),
}

export default reminderDigests
