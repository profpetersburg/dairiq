/*
# Schedule subscription notification dispatcher

Adds a pg_cron job that calls the subscription-notifications edge function
every 5 minutes to process the notification outbox.
*/

SELECT cron.schedule(
  'subscription-notifications-dispatcher',
  '*/5 * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.functions_url') || '/subscription-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.service_role_key')
    ),
    body := '{}'::jsonb
  );$$
);
