-- Server-originated Web Push for paid supplier orders and driver assignments.
-- VAPID and internal trigger credentials are held in Supabase Vault, not source control.
create or replace function public.get_marketplace_push_config()
returns jsonb language sql security definer set search_path = ''
as $$
  select jsonb_build_object(
    'publicKey', (select decrypted_secret from vault.decrypted_secrets where name = 'dairiq_push_vapid_public'),
    'privateKey', (select decrypted_secret from vault.decrypted_secrets where name = 'dairiq_push_vapid_private'),
    'subject', (select decrypted_secret from vault.decrypted_secrets where name = 'dairiq_push_vapid_subject'),
    'internalToken', (select decrypted_secret from vault.decrypted_secrets where name = 'dairiq_push_internal_token')
  );
$$;
revoke all on function public.get_marketplace_push_config() from public, anon, authenticated;
grant execute on function public.get_marketplace_push_config() to service_role;

create or replace function public.dispatch_marketplace_push()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  recipient_user_id uuid;
  recipient_title text;
  recipient_body text;
  target_url text;
  event_kind text;
  order_ref text;
  internal_token text;
  function_url text;
begin
  if tg_table_name = 'marketplace_orders' then
    if new.status <> 'PAID' or (tg_op = 'UPDATE' and old.status = 'PAID') then return new; end if;
    select s.user_id into recipient_user_id from public.suppliers s where s.id = new.supplier_id;
    recipient_title := 'New paid marketplace order';
    recipient_body := 'Order ' || new.order_number || ' is waiting for your response.';
    target_url := '/app/supplier/orders';
    event_kind := 'supplier_order';
    order_ref := new.id::text;
  else
    if new.status <> 'ASSIGNED' or (tg_op = 'UPDATE' and old.status = 'ASSIGNED') then return new; end if;
    select d.user_id, o.order_number into recipient_user_id, order_ref
    from public.delivery_drivers d
    join public.marketplace_orders o on o.id = new.order_id
    where d.id = new.driver_id;
    recipient_title := 'New delivery offer';
    recipient_body := 'A marketplace delivery is waiting for your response.';
    target_url := '/app/driver';
    event_kind := 'driver_assignment';
  end if;

  if recipient_user_id is null then return new; end if;
  select decrypted_secret into internal_token from vault.decrypted_secrets where name = 'dairiq_push_internal_token';
  select decrypted_secret into function_url from vault.decrypted_secrets where name = 'dairiq_push_function_url';
  if internal_token is null or function_url is null then
    raise warning 'Marketplace push not dispatched: internal token is not configured';
    return new;
  end if;

  perform net.http_post(
    url := function_url,
    body := jsonb_build_object(
      'recipientUserId', recipient_user_id,
      'title', recipient_title,
      'body', recipient_body,
      'url', target_url,
      'kind', event_kind,
      'tag', event_kind || ':' || order_ref,
      'requireInteraction', true
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dairiq-internal-token', internal_token),
    timeout_milliseconds := 5000
  );
  return new;
end;
$$;

-- Trigger functions are not callable as RPC endpoints.
revoke all on function public.dispatch_marketplace_push() from public, anon, authenticated;

drop trigger if exists marketplace_order_push_notification on public.marketplace_orders;
create trigger marketplace_order_push_notification
after insert or update of status on public.marketplace_orders
for each row execute function public.dispatch_marketplace_push();

drop trigger if exists marketplace_driver_assignment_push_notification on public.delivery_assignments;
create trigger marketplace_driver_assignment_push_notification
after insert or update of status on public.delivery_assignments
for each row execute function public.dispatch_marketplace_push();
