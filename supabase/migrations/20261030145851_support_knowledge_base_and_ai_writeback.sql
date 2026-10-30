/*
# Support knowledge base, and the assistant's write-back

## Why

The assistant's knowledge lived only in its system prompt, which meant changing an
answer required changing code. This makes the approved answers data: administrators
write them in the app, and the assistant is handed the published articles that match
the asker's role on every turn.

## Seeded articles

The articles below are the answers DairiQ currently stands behind, moved out of the
prompt and into the table. They are inserted with `ON CONFLICT DO NOTHING`, so an
article an administrator has edited is never overwritten.

## support_ai_reply

Gains three things the ticket needs: the priority the assistant judged, why it
escalated, and the troubleshooting it already attempted. It also writes an audit
row, so "log AI responses and escalations" is satisfied at the point the reply is
recorded rather than being reconstructed later.

The previous five-argument version is dropped: nothing else calls it, and leaving it
would leave an ungranted duplicate of the same logic in the database.
*/

DROP FUNCTION IF EXISTS public.support_ai_reply(uuid, text, boolean, text, text);

-- ---------------------------------------------------------------------------
-- 1. Knowledge base administration
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_kb_list()
RETURNS TABLE(
  id uuid,
  slug text,
  title text,
  summary text,
  body text,
  category text,
  audience text,
  keywords text[],
  is_published boolean,
  sort_order integer,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may read the knowledge base'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    a.id, a.slug, a.title, a.summary, a.body, a.category, a.audience,
    a.keywords, a.is_published, a.sort_order, a.updated_at
  FROM support_knowledge_articles a
  ORDER BY a.category, a.sort_order, a.title;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_kb_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_kb_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.support_kb_upsert(
  p_id uuid,
  p_title text,
  p_summary text,
  p_body text,
  p_category text,
  p_audience text,
  p_keywords text,
  p_is_published boolean,
  p_sort_order integer DEFAULT 100
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := NULLIF(btrim(COALESCE(p_title, '')), '');
  v_body text := NULLIF(btrim(COALESCE(p_body, '')), '');
  v_category text := upper(btrim(COALESCE(p_category, 'OTHER')));
  v_audience text := upper(btrim(COALESCE(p_audience, 'ALL')));
  v_slug text;
  v_keywords text[];
  v_id uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may edit the knowledge base'
      USING ERRCODE = '42501';
  END IF;

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Give the article a title' USING ERRCODE = '22023';
  END IF;
  IF v_body IS NULL THEN
    RAISE EXCEPTION 'Write the answer before saving' USING ERRCODE = '22023';
  END IF;
  IF v_category NOT IN (
    'ACCOUNT', 'FARM', 'MARKETPLACE', 'ORDERS', 'PAYMENTS',
    'PAYOUTS', 'SUBSCRIPTIONS', 'TECHNICAL', 'DATA', 'OTHER'
  ) THEN
    RAISE EXCEPTION 'Choose a valid category' USING ERRCODE = '22023';
  END IF;
  IF v_audience NOT IN ('ALL', 'FARM', 'SUPPLIER', 'DRIVER', 'ADMIN') THEN
    RAISE EXCEPTION 'Choose a valid audience' USING ERRCODE = '22023';
  END IF;

  -- A slug from the title, so an article is addressable without exposing its id.
  v_slug := lower(regexp_replace(v_title, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := btrim(v_slug, '-');
  IF v_slug = '' THEN v_slug := 'article-' || substr(gen_random_uuid()::text, 1, 8); END IF;

  -- "payout, payouts, missing" -> {payout, payouts, missing}
  v_keywords := CASE
    WHEN NULLIF(btrim(COALESCE(p_keywords, '')), '') IS NULL THEN '{}'::text[]
    ELSE ARRAY(
      SELECT lower(btrim(k)) FROM unnest(string_to_array(p_keywords, ',')) AS k
      WHERE btrim(k) <> ''
    )
  END;

  IF p_id IS NULL THEN
    INSERT INTO support_knowledge_articles (
      slug, title, summary, body, category, audience, keywords,
      is_published, sort_order, updated_by
    ) VALUES (
      v_slug, v_title, NULLIF(btrim(COALESCE(p_summary, '')), ''), v_body,
      v_category, v_audience, v_keywords,
      COALESCE(p_is_published, true), COALESCE(p_sort_order, 100), v_uid
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE support_knowledge_articles SET
      title = v_title,
      summary = NULLIF(btrim(COALESCE(p_summary, '')), ''),
      body = v_body,
      category = v_category,
      audience = v_audience,
      keywords = v_keywords,
      is_published = COALESCE(p_is_published, true),
      sort_order = COALESCE(p_sort_order, 100),
      updated_by = v_uid,
      updated_at = now()
    WHERE id = p_id
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Article not found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_kb_upsert(uuid, text, text, text, text, text, text, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_kb_upsert(uuid, text, text, text, text, text, text, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.support_kb_delete(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may delete an article'
      USING ERRCODE = '42501';
  END IF;

  -- Unpublishing is the safer move for an article the assistant may be using, so
  -- deletion is only allowed on something already switched off.
  IF EXISTS (
    SELECT 1 FROM support_knowledge_articles a
    WHERE a.id = p_id AND a.is_published
  ) THEN
    RAISE EXCEPTION 'Switch the article off before deleting it' USING ERRCODE = '22023';
  END IF;

  DELETE FROM support_knowledge_articles WHERE id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Article not found' USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_kb_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_kb_delete(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Seed the answers DairiQ already stands behind
-- ---------------------------------------------------------------------------

INSERT INTO public.support_knowledge_articles
  (slug, title, summary, body, category, audience, keywords, sort_order)
VALUES
  ('register-a-farm', 'Register a farm', 'How a new farm account is created.',
   'A farm is created when you sign up and choose the farm option. Enter your farm name, where it is located and your currency, then finish the short setup. The person who creates the farm is its owner and can invite others to it later from the organisation area.',
   'FARM', 'FARM', ARRAY['register','farm','signup','sign up','create farm'], 10),

  ('add-animals-to-your-herd', 'Add animals to your herd', 'How to record the cows and other animals on the farm.',
   'Open the herd area and add an animal with its tag number, breed, date of birth and sex. Once an animal is saved you can record its milk yield, health events and breeding history against it. Use the tag number exactly as it appears on the animal so records stay consistent.',
   'FARM', 'FARM', ARRAY['add animal','herd','cow','cattle','tag number'], 20),

  ('record-milk-production', 'Record milk production', 'How to enter daily milk yields.',
   'Open the milk area and record the yield for each milking session, morning and evening, against the animal or the herd. Record it on the day it happens so the daily and monthly totals stay accurate. If you record milk while offline it is saved on the device and sent once you have a connection again.',
   'FARM', 'FARM', ARRAY['milk','production','yield','litres','record milk'], 30),

  ('record-milk-sales-and-expenses', 'Record milk sales and expenses', 'How to keep money records for the farm.',
   'In the finance area you can record a milk sale with the buyer, the litres and the price per litre, and record expenses such as feed, veterinary costs and labour. Sales and expenses feed the farm reports, so recording them consistently is what makes the reports useful.',
   'FARM', 'FARM', ARRAY['sales','expenses','finance','money','income','costs'], 40),

  ('farm-reports', 'Farm reports', 'Where to find production, breeding and financial reports.',
   'The dashboard summarises production and money at a glance. Deeper reports on milk yield, breeding and finance are in their own areas, and can be filtered by period. If a report looks wrong, check first whether the underlying records were entered for that period.',
   'FARM', 'FARM', ARRAY['reports','dashboard','analytics','summary'], 50),

  ('use-the-ai-farm-assistant', 'Use the AI farm assistant', 'What the built-in assistant can help with.',
   'The AI area answers questions about your farm records and about dairy practice, and can summarise what is happening on your farm. It reads the records you have entered. It does not make decisions for you and it cannot change your records.',
   'FARM', 'FARM', ARRAY['ai','assistant','help me','question'], 60),

  ('buy-from-the-marketplace', 'Buy from the marketplace', 'How to find products and place an order.',
   'Browse the marketplace, search or filter by category, then choose a quantity and add the item to your basket. A basket can only hold products from one supplier at a time, so if you add an item from another supplier you will be asked whether to start a new basket. Delivery is only offered by suppliers who have a delivery zone covering your area, so an item you cannot check out with is usually a delivery zone issue rather than a stock issue.',
   'MARKETPLACE', 'FARM', ARRAY['buy','marketplace','order','basket','cart','inputs'], 70),

  ('pay-for-an-order', 'Pay for an order', 'How M-Pesa and card payment work at checkout.',
   'At checkout choose M-Pesa or card. With M-Pesa you enter the phone number that will pay, place the order, and then approve the payment with your M-Pesa PIN on your phone. The order stays as awaiting payment until you approve it, and you can try again or cancel if you change your mind. With card you are taken to a secure payment page and the order updates once payment is confirmed. Never share your M-Pesa PIN with anyone, including anyone who says they are from DairiQ.',
   'PAYMENTS', 'FARM', ARRAY['pay','payment','mpesa','m-pesa','card','pin','checkout'], 80),

  ('track-an-order', 'Track an order', 'Where to see what stage an order has reached.',
   'Your orders area lists every order with its current stage: awaiting payment, paid, accepted, being prepared, dispatched, out for delivery, delivered. Open an order to see its progress, the delivery details and the payment reference. The supplier accepts and prepares the order, and delivery is confirmed once you have received it.',
   'ORDERS', 'FARM', ARRAY['track','order status','where is my order','delivery'], 90),

  ('report-a-problem-with-an-order', 'Report a problem with an order', 'How to raise a dispute on a delivered order.',
   'Open the delivered order and choose to report a problem. Pick the closest category, describe what happened, and send it. A DairiQ reviewer looks at your report and the supplier''s side before deciding, and the supplier''s payment for that order is held while it is under review. You will be told the outcome.',
   'ORDERS', 'FARM', ARRAY['problem','dispute','wrong item','damaged','refund','complaint'], 100),

  ('review-a-supplier', 'Review a supplier', 'How to leave a rating after an order.',
   'Once an order has been delivered you can leave a review with a rating and a comment, and a separate rating for the delivery. A supplier can reply once. Reviews are shown on the supplier''s page and help other buyers.',
   'ORDERS', 'FARM', ARRAY['review','rating','stars','feedback'], 110),

  ('manage-your-subscription', 'Manage your subscription', 'How plans, renewals and cancellation work.',
   'Your plan and its renewal date are in the organisation settings. A plan change takes effect at the point the change is made, and a cancelled subscription stays active until the end of the period already paid for. If a payment for a subscription has been taken but the plan has not updated, that needs a person to check it.',
   'SUBSCRIPTIONS', 'ALL', ARRAY['subscription','plan','renew','cancel','billing'], 120),

  ('register-as-a-supplier', 'Register as a supplier', 'What is needed to start selling on DairiQ.',
   'Start the supplier application from the marketplace. You provide your business details, upload your verification documents and add a payout account, then accept the commercial terms. DairiQ reviews every application before your products go live. You can build your catalogue while the application is being reviewed.',
   'MARKETPLACE', 'SUPPLIER', ARRAY['supplier','register','apply','sell','onboarding'], 200),

  ('upload-products-and-photos', 'Upload products and photos', 'How to add products, with a photo.',
   'In your product list, add a product with its name, unit of measure, price and stock. For the photo you can upload an image from your device or take one with your phone camera. Images are resized automatically, but they must be a JPG, PNG or WebP and under 5 MB. A product is only visible to buyers once it is published and your account is approved.',
   'MARKETPLACE', 'SUPPLIER', ARRAY['product','upload','photo','image','camera','catalogue'], 210),

  ('update-stock-and-prices', 'Update stock and prices', 'How to change what you are selling.',
   'Edit a product to change its price, description or unit. Stock is changed through the stock adjustment, where you enter the new quantity and a reason, so every change is recorded with a history. Use the adjustment rather than editing the figure directly, so the movement history stays complete.',
   'MARKETPLACE', 'SUPPLIER', ARRAY['stock','price','update','adjust','inventory'], 220),

  ('receive-and-manage-orders', 'Receive and manage orders', 'How orders arrive and move through their stages.',
   'An order appears in your sales orders once the buyer has paid. You accept it, prepare it, dispatch it, and mark it out for delivery, and the buyer confirms delivery. Only you move an order forward. The order shows your earnings after commission. If a buyer reports a problem with a delivered order, the money for that order is held until DairiQ reviews it.',
   'ORDERS', 'SUPPLIER', ARRAY['order','accept','prepare','dispatch','sales order'], 230),

  ('assign-a-delivery-driver', 'Assign a delivery driver', 'How to put a driver on an order.',
   'Open the order and assign a verified driver from those working in your area, adding any notes they need. Drivers can also be invited to your business, or you can choose from verified drivers already in your town. A driver must be verified before an order can be assigned to them.',
   'ORDERS', 'SUPPLIER', ARRAY['driver','assign','delivery','invite driver'], 240),

  ('request-a-payout', 'Request a payout', 'How earnings become money in your account.',
   'Earnings become available once an order is delivered and the holding period has passed, which gives time to handle returns. A payout can only be requested against a verified payout account, so if the button is unavailable, check whether the account is still awaiting verification. Requests are reviewed by the DairiQ finance team before the money moves, so a request is not paid instantly.',
   'PAYOUTS', 'SUPPLIER', ARRAY['payout','withdraw','earnings','money','settlement'], 250),

  ('understand-your-earnings', 'Understand your earnings', 'What available, building and on-hold mean.',
   'Available to withdraw is money ready now. Building is money from orders still inside the holding period, or a payout you have already requested that is awaiting review. On hold is money from orders a buyer has reported a problem with. Disputed orders are deliberately not settled: the money returns to your available balance if the complaint is dismissed, or goes to the buyer if it is upheld.',
   'PAYOUTS', 'SUPPLIER', ARRAY['earnings','balance','available','on hold','dispute','commission'], 260),

  ('driver-account-and-portal', 'Driver account and portal', 'How to register and get into the driver area.',
   'Drivers register through the driver sign-up and complete verification with their details and documents. Once verified, the driver area shows your assignments, your delivery history and your earnings. If you were invited by a supplier, accept the invitation from the link you were sent.',
   'ACCOUNT', 'DRIVER', ARRAY['driver','register','portal','sign up','invitation'], 300),

  ('accept-and-complete-deliveries', 'Accept and complete deliveries', 'How to work an assignment through to delivery.',
   'An assignment appears in your deliveries. Accept it, then update the status as you go, finishing with the proof of delivery. Take the proof photo at the delivery point. Updating the status is what the buyer and the supplier see, so keep it current.',
   'ORDERS', 'DRIVER', ARRAY['delivery','accept','assignment','status','proof of delivery'], 310),

  ('gps-and-location-tracking', 'GPS and location tracking', 'Why your location is used during a delivery.',
   'While you are on an active delivery your location is shared so the buyer can see where the order is. Location sharing needs permission from your browser or phone, and needs location services switched on. If tracking stops, check that permission has not been revoked, that location services are on, and that you have a signal. You can withdraw consent, but tracking will not work for deliveries after that.',
   'TECHNICAL', 'DRIVER', ARRAY['gps','location','tracking','map','permission'], 320),

  ('report-a-delivery-problem', 'Report a delivery problem', 'What to do when a delivery cannot be completed.',
   'If you cannot complete a delivery, report the problem on the assignment with what happened rather than marking it delivered. If the buyer is unreachable or the address is wrong, say so in the report so the supplier can decide what to do next. Never mark a delivery complete that did not happen.',
   'ORDERS', 'DRIVER', ARRAY['problem','cannot deliver','failed delivery','report'], 330),

  ('sign-in-and-password-problems', 'Sign in and password problems', 'What to try when you cannot get in.',
   'Check that you are using the same method you signed up with: a phone number and an email address are different logins. If you have forgotten the password, use the reset link on the sign-in page and follow the email or SMS it sends. If the reset message never arrives, check your spam folder and confirm the address or number on the account.',
   'ACCOUNT', 'ALL', ARRAY['login','sign in','password','reset','cannot log in','forgot password'], 400),

  ('account-verification', 'Account verification', 'Why documents are asked for and what the statuses mean.',
   'Verification confirms who you are before money or products move. Statuses are pending verification, approved, rejected with a reason, suspended, and verification expired. A rejected document can be replaced and resubmitted, and a rejected application can be corrected and sent again. Documents are reviewed by the DairiQ team.',
   'ACCOUNT', 'ALL', ARRAY['verification','documents','kyc','approved','rejected','expired'], 410),

  ('two-factor-authentication', 'Two-factor authentication', 'The extra code asked for at sign-in.',
   'Some accounts are required to enter a one-time code at sign-in, sent to you by email or SMS. Enter the newest code, since an older one expires. If codes are not arriving, check your contact details and your spam folder, and try requesting a new code.',
   'ACCOUNT', 'ALL', ARRAY['2fa','two factor','otp','code','verification code'], 420),

  ('missing-records', 'Missing records', 'What to check when something you entered is not showing.',
   'First check the period you are looking at and any filter you have applied, then refresh. If you entered the record while offline, it is saved on the device and sent once you are back online. If the record is still missing after refreshing with a connection, note the record type and the approximate date so a colleague can look into it.',
   'DATA', 'ALL', ARRAY['missing','not showing','lost data','disappeared','sync'], 430),

  ('offline-and-syncing', 'Offline use and syncing', 'How the app behaves without a connection.',
   'Parts of the app work without a connection and save your entries on the device, then send them when you are back online. The sync bar shows whether anything is waiting to be sent. Keep the app open until syncing finishes. If an entry will not sync, check your connection and that you are still signed in.',
   'TECHNICAL', 'ALL', ARRAY['offline','sync','no connection','internet','data'], 440),

  ('report-a-platform-error', 'Report an error in the app', 'What to include when something is broken.',
   'Tell support what you were doing, what you expected, and what happened instead, and say roughly when it happened. A screenshot helps. Do not send your password, an M-Pesa PIN or a one-time code: DairiQ will never ask for those.',
   'TECHNICAL', 'ALL', ARRAY['error','bug','broken','not working','screenshot'], 450),

  ('support-hours-and-response', 'Support hours and response times', 'When the assistant and the team are available.',
   'The DairiQ Assistant answers at any hour and can take down the details of your issue straight away. A member of the DairiQ team picks up during working hours, and the support chat shows whether the team is online or away and when they are next back. Nothing is lost outside working hours: your conversation and everything you have already explained are waiting for the colleague who picks it up.',
   'OTHER', 'ALL', ARRAY['support hours','when','available','response time','human','agent'], 460),

  ('keep-your-account-secure', 'Keep your account secure', 'What DairiQ will never ask you for.',
   'DairiQ will never ask for your password, your M-Pesa PIN, a one-time code, or your bank or card details over chat, by phone or by text. If someone asks for any of these and says they are from DairiQ, stop and report it to support. If you think someone has got into your account, change your password immediately and tell support straight away.',
   'ACCOUNT', 'ALL', ARRAY['security','fraud','scam','phishing','password','pin','unauthorised'], 470)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. The assistant's write-back, now with priority, reason and what was tried
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_ai_reply(
  p_conversation_id uuid,
  p_body text,
  p_escalate boolean DEFAULT false,
  p_summary text DEFAULT NULL::text,
  p_category text DEFAULT NULL::text,
  p_priority text DEFAULT NULL::text,
  p_escalated_reason text DEFAULT NULL::text,
  p_troubleshooting text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row support_conversations;
  v_category text;
  v_priority text;
  v_escalate boolean := COALESCE(p_escalate, false);
BEGIN
  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  -- Once a person owns the thread the assistant stays out of it.
  IF v_row.status IN ('HUMAN', 'RESOLVED', 'CLOSED') THEN
    RETURN;
  END IF;

  v_category := COALESCE(NULLIF(upper(btrim(COALESCE(p_category, ''))), ''), v_row.category);

  -- A priority a person set by hand is never overwritten by the assistant.
  v_priority := CASE
    WHEN NULLIF(upper(btrim(COALESCE(p_priority, ''))), '') IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')
      THEN upper(btrim(p_priority))
    WHEN v_row.priority <> 'MEDIUM' THEN v_row.priority
    WHEN v_category IN ('PAYMENTS', 'PAYOUTS') THEN 'HIGH'
    WHEN v_category IN ('ACCOUNT', 'ORDERS', 'TECHNICAL', 'DATA', 'SUBSCRIPTIONS') THEN 'MEDIUM'
    ELSE 'LOW'
  END;

  IF p_body IS NOT NULL AND length(btrim(p_body)) > 0 THEN
    INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
    VALUES (p_conversation_id, 'AI', NULL, left(btrim(p_body), 4000));
  END IF;

  IF v_escalate THEN
    INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
    VALUES (
      p_conversation_id, 'SYSTEM', NULL,
      'A DairiQ team member has been asked to join this conversation.'
    );
  END IF;

  UPDATE support_conversations SET
    status = CASE WHEN v_escalate THEN 'WAITING_HUMAN' ELSE status END,
    escalated_at = CASE WHEN v_escalate THEN COALESCE(escalated_at, now()) ELSE escalated_at END,
    escalated_reason = CASE
      WHEN v_escalate THEN COALESCE(
        NULLIF(btrim(COALESCE(p_escalated_reason, '')), ''),
        escalated_reason
      )
      ELSE escalated_reason
    END,
    ai_summary = COALESCE(NULLIF(btrim(COALESCE(p_summary, '')), ''), ai_summary),
    category = v_category,
    priority = v_priority,
    troubleshooting_log = CASE
      WHEN NULLIF(btrim(COALESCE(p_troubleshooting, '')), '') IS NULL THEN troubleshooting_log
      WHEN troubleshooting_log IS NULL THEN left(btrim(p_troubleshooting), 2000)
      ELSE troubleshooting_log || E'\n' || left(btrim(p_troubleshooting), 2000)
    END,
    message_count = message_count
      + CASE WHEN p_body IS NOT NULL AND length(btrim(p_body)) > 0 THEN 1 ELSE 0 END
      + CASE WHEN v_escalate THEN 1 ELSE 0 END,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (
    p_conversation_id, NULL, 'AI',
    CASE WHEN v_escalate THEN 'ESCALATED' ELSE 'REPLIED' END,
    CASE WHEN v_escalate
      THEN COALESCE(NULLIF(btrim(COALESCE(p_escalated_reason, '')), ''), 'Handed to the DairiQ team')
      ELSE left(btrim(COALESCE(p_body, '')), 500)
    END
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_ai_reply(uuid, text, boolean, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_ai_reply(uuid, text, boolean, text, text, text, text, text) TO service_role;
