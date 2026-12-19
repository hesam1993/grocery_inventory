create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule('grocery-reminder-digests', '*/5 * * * *', $job$
  select net.http_post(
    url := rtrim(project.decrypted_secret, '/') || '/functions/v1/reminder-digests',
    headers := jsonb_build_object('apikey', credential.decrypted_secret),
    timeout_milliseconds := 90000
  )
  from vault.decrypted_secrets as project
  cross join vault.decrypted_secrets as credential
  where project.name = 'grocery_reminder_project_url'
    and credential.name = 'grocery_reminder_cron_key'
    and project.decrypted_secret <> ''
    and credential.decrypted_secret <> '';
$job$);
