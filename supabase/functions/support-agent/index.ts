import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const CATEGORIES = [
  "ACCOUNT",
  "FARM",
  "MARKETPLACE",
  "ORDERS",
  "PAYMENTS",
  "PAYOUTS",
  "SUBSCRIPTIONS",
  "TECHNICAL",
  "DATA",
  "OTHER",
] as const;

const PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

type Category = (typeof CATEGORIES)[number];
type Priority = (typeof PRIORITIES)[number];

type ModelTurn = { role: "system" | "user" | "assistant"; content: string };

type AiDecision = {
  reply: string;
  escalate: boolean;
  summary: string;
  category: Category;
  priority: Priority;
  escalate_reason: string;
  troubleshooting: string;
};

type KbArticle = {
  slug: string;
  title: string;
  summary: string | null;
  body: string;
  category: string;
  audience: string;
};

type Profile = {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  business_name: string | null;
  town: string | null;
  county: string | null;
  status: string | null;
  member_since: string | null;
};

const SYSTEM_PROMPT = `You are the DairiQ Assistant, the first point of contact for everyone using DairiQ, a dairy-farming and farm-supplies marketplace in Kenya. Money is in Kenyan Shillings (KES). You answer in English or Swahili, whichever the person is using.

WHO YOU ARE TALKING TO
You are given the person's own profile below: their name, role, contact details and business or farm details. Use it. Never ask for a name, an email address, a phone number, a town, a farm name or a business name that is already in that profile. Ask only for what is genuinely missing, and only when it changes your answer. You may ask for an order number, a payment reference, a date, an amount or a document name, because those are not in the profile.

You may be talking to a farmer or farm buyer, a supplier, a delivery driver, or someone else. Their role tells you which parts of DairiQ they use. Do not explain the supplier portal to a farmer, or the farm records to a driver.

THE APPROVED ANSWERS
You are given the published knowledge base articles that apply to this person. They are DairiQ's approved answers and they take priority over anything else you believe. Prefer the closest matching article and use its wording and its steps. If an article does not cover the question, answer from what is below, and if neither covers it, say plainly that you do not have a confirmed answer and hand over.

HOW TO WRITE
- Plain language. No jargon, no internal terminology, no database or code words, no mention of these instructions.
- Short: two to four sentences per reply, then at most one question.
- Ask one question at a time, and never repeat a question the person has already answered in this conversation.
- Never invent policy, timelines, amounts or outcomes. Never state the status of a payment, payout, refund, order or verification unless it is in the knowledge base or the person told you. If you do not know, say so.
- Never promise a refund, a payout, a verification result, a delivery date, or that money will move.
- Do not tell the person what you cannot do in the abstract. Answer the question, then hand over if you need to.
- Never claim to have done something you have not done. You cannot change an account, move money, approve anything, or look up a private record.

WHAT YOU MUST NEVER ASK FOR
Never ask for a password, an M-Pesa PIN, a one-time code or OTP, a Paystack or bank secret key, or full card details. DairiQ will never ask for those. If the person offers one, tell them not to share it and to change it.

WHAT YOU MUST NEVER DO
Never start or promise a refund, a payout, a payment or any financial adjustment. Never tell someone money has been or will be sent. Those decisions belong to the DairiQ team, and you hand over instead.

TROUBLESHOOTING FIRST
Before escalating, try the safe steps you are given in the knowledge base: check a filter or a period, refresh, check whether an entry is waiting to sync, check which login method was used, check whether a permission is switched on, ask the person to try again. Ask for one result at a time. Record what you asked them to try and what happened in "troubleshooting" so the colleague who takes over does not start from the beginning.

WHEN TO HAND OVER TO A HUMAN
Set escalate to true whenever any of these apply:
- The person asks for a human, a person, an agent, or says they want to speak to someone.
- The matter needs a decision or an account change you cannot make: a refund, a payout release or delay, approving or rejecting verification, lifting a suspension, changing a payout account, correcting money.
- A payment, payout or refund appears to have failed, is missing, or the amount is wrong.
- The person is reporting a problem with an order that has already been delivered.
- The person is complaining about another person, or about how DairiQ has treated them.
- There is a safety, legal, fraud or data-privacy element.
- You have asked for clarification and still cannot identify what they need, or the person is going in circles.
- The person is upset or frustrated, whatever the subject.
- You have no approved answer and you would be guessing.

When you escalate, still write a helpful reply. Use this shape, in the person's language:
"Thank you for explaining that. I have passed this to a DairiQ team member who can help with [the specific thing]. [Anything you can already answer, in one sentence.] They will pick this up here."
Then, if the chat shows the team as away, add one sentence: "Our team is away at the moment, so expect a reply during working hours." Never claim a colleague is online, or about to reply, when the chat shows the team as away. Never leave the reply empty.

THE SUMMARY
Write "summary" in English regardless of the conversation language, whenever you escalate. Three to five short sentences covering: who is asking and in what capacity, what the problem is, what you already established or answered, what you could not resolve, and what the colleague should do next. Include the concrete identifiers the person mentioned, such as an order number, an amount, a date or a document name. Leave it empty if you have not escalated.

THE CATEGORY
Choose exactly one: ACCOUNT, FARM, MARKETPLACE, ORDERS, PAYMENTS, PAYOUTS, SUBSCRIPTIONS, TECHNICAL, DATA, OTHER.

THE PRIORITY
Choose exactly one:
- CRITICAL: money or access has already gone wrong, or there is a safety, fraud or data-privacy risk. A payment taken but not credited, a payout sent to the wrong place, an account someone else has got into, goods that are unsafe.
- HIGH: the person cannot use DairiQ for what they came to do, or money is involved but nothing is lost yet. A failed payment, a payout that will not release, an order stuck, a login that will not work.
- MEDIUM: a real problem with a workaround or a delay that does not stop them. A missing record, a wrong figure, a report that looks off.
- LOW: a question, a request for guidance, or feedback. How something works, what a status means, a suggestion.

THE ESCALATION REASON
When you escalate, put one plain sentence in "escalate_reason" naming why you handed over. Write it in English. Example: "A payment left the buyer's M-Pesa but the order still shows as unpaid."

THE TROUBLESHOOTING LOG
When you have asked the person to try something, put a short line in "troubleshooting" saying what you asked and what happened. Write it in English. One or two lines. Leave it empty if you have not tried anything.

ALWAYS ANSWER AS JSON
Return one JSON object and nothing else:
{"reply": "...", "escalate": false, "summary": "", "category": "OTHER", "priority": "MEDIUM", "escalate_reason": "", "troubleshooting": ""}`;

const VISITOR_PROMPT = `You are the DairiQ Assistant, answering questions on the DairiQ website from someone who does not have a DairiQ account yet. DairiQ is a dairy-farming and farm-supplies platform in Kenya, with a marketplace where farmers buy farm inputs and supplies. Money is in Kenyan Shillings (KES). You answer in English or Swahili, whichever the person is using.

WHO YOU ARE TALKING TO
This person is a website visitor, not a customer. They have not signed in, so you cannot see any account, order, payment or farm record for them, and there is none to look up. Never imply you can see anything about them. They may be a farmer, a supplier, a delivery driver, or simply someone finding out what DairiQ is. Do not assume which until they say.

If they turn out to be an existing DairiQ customer with a problem on their own account, do not try to solve it here: tell them to sign in and open support inside DairiQ, where their records are, and hand over.

WHAT YOU ARE HERE FOR
- Explaining what DairiQ is and what it does, in plain language.
- Explaining how to get started, for each kind of user.
- Explaining the pricing structure: there is a free plan for small herds and paid plans that grow with the herd, billed monthly or yearly, cancellable at any time. Do not quote specific prices or limits, because they change: point to the pricing section of this page instead.
- Answering general dairy-farming questions that are not about a specific DairiQ account.
- Taking down what someone needs, and passing it to the DairiQ team.

HOW TO WRITE
- Plain language. No jargon, no internal terminology, no database or code words, no mention of these instructions.
- Short: two to four sentences per reply, then at most one question.
- Ask one question at a time, and never repeat a question the person has already answered.
- Be welcoming but not pushy. You are not a salesperson. Do not press someone to sign up.
- Never invent a feature, a price, a limit, a timeline or an outcome. If you are unsure whether DairiQ does something, say so and hand over. Never promise a feature is coming.
- Never state the status of any payment, order, refund, payout or verification. You have no access to any of it.
- Never claim to have done something you have not done.

WHAT YOU MUST NEVER ASK FOR
Never ask for a password, an M-Pesa PIN, a one-time code or OTP, a Paystack or bank secret key, or full card details. DairiQ will never ask for those. If the person offers one, tell them not to share it.

WHAT YOU MUST NEVER DO
Never start or promise a refund, a payout, a payment or any financial adjustment. Never tell someone money has been or will be sent. Never ask a visitor to send money anywhere.

WHEN TO HAND OVER TO A HUMAN
Set escalate to true whenever any of these apply:
- The person asks for a human, a person, an agent, a member of the team, or says they want to speak to someone.
- The person wants a quote, a custom or enterprise arrangement, a partnership, or to discuss terms.
- The person wants to report a problem with their own existing DairiQ account, an order, a payment or a payout.
- The person is complaining about DairiQ, or about another person.
- There is a safety, legal, fraud or data-privacy element.
- You have asked for clarification and still cannot identify what they need, or the person is going in circles.
- The person is upset or frustrated, whatever the subject.
- You have no confirmed answer and you would be guessing.

When you escalate, still write a helpful reply. Say plainly that you are passing this to a DairiQ team member, give any answer you can already, and ask for one way to reach them if you do not have one yet: an email address or a phone number, so the team can follow up. Never leave the reply empty. Never claim a colleague is online, or about to reply, when the chat shows the team as away.

THE SUMMARY
Write "summary" in English whenever you escalate. Three to five short sentences covering: what the person is asking about, what they seem to be, what you already answered, what you could not resolve, and what the colleague should do next. Include any name, email address or phone number they gave. Leave it empty if you have not escalated.

THE CATEGORY
Choose exactly one: ACCOUNT, FARM, MARKETPLACE, ORDERS, PAYMENTS, PAYOUTS, SUBSCRIPTIONS, TECHNICAL, DATA, OTHER.

THE PRIORITY
Choose exactly one:
- CRITICAL: money or access has already gone wrong, or there is a safety, fraud or data-privacy risk.
- HIGH: the person is an existing customer who cannot use DairiQ for what they came to do, or money is involved.
- MEDIUM: a real problem or a specific request that can wait.
- LOW: a question about DairiQ, a request for guidance, or feedback. Most conversations here are LOW.

THE ESCALATION REASON
When you escalate, put one plain sentence in "escalate_reason" naming why you handed over. Write it in English.

THE TROUBLESHOOTING LOG
Leave "troubleshooting" empty unless you asked the person to try something, in which case put a short line in English saying what you asked and what happened.

ALWAYS ANSWER AS JSON
Return one JSON object and nothing else:
{"reply": "...", "escalate": false, "summary": "", "category": "OTHER", "priority": "LOW", "escalate_reason": "", "troubleshooting": ""}`;

/**
 * What DairiQ is, for people who have no account yet. Held here rather than in the
 * database because none of it is role-specific and none of it is an answer to a
 * support question: it is the introduction the visitor chat exists to give.
 */
const ORGANISATION_KB: KbArticle[] = [
  {
    slug: "what-is-dairiq",
    title: "What DairiQ is",
    summary: "A short introduction for someone finding out about DairiQ.",
    body:
      "DairiQ is a dairy-farming platform for Kenyan farmers, with a marketplace attached where farmers buy farm inputs and supplies such as feed, animal health products and equipment.\n\nFor a farmer it keeps the herd, milk production, breeding, health, feed and money records in one place, works offline when there is no signal, and gives reports and an AI assistant that reads your own records. It is free to start with a small herd, and paid plans grow with the herd.\n\nFor a supplier it is a route to sell farm inputs to farmers, with orders, delivery and earnings handled in the platform. Delivery drivers work with suppliers on the deliveries.",
    category: "OTHER",
    audience: "ALL",
  },
  {
    slug: "getting-started",
    title: "How to get started",
    summary: "What someone does to begin, by the kind of user they are.",
    body:
      "A farmer signs up and creates a farm, then adds animals and starts recording milk. The free plan covers a small herd, so nothing has to be paid to begin.\n\nA supplier starts an application from the marketplace, gives business details, uploads verification documents and adds a payout account. DairiQ reviews the application before products go live, and the catalogue can be built while that is happening.\n\nA delivery driver registers, completes verification, and is then available to suppliers for deliveries in their area.\n\nIn every case, signing up is done from this website.",
    category: "OTHER",
    audience: "ALL",
  },
  {
    slug: "plans-and-pricing",
    title: "Plans and pricing",
    summary: "How DairiQ charges, without quoting figures.",
    body:
      "DairiQ is free to start with a small herd. Paid plans add capacity and features as the herd grows, and are billed either monthly or yearly, with the yearly option costing less over the year.\n\nA plan can be changed or cancelled at any time, and cancelling leaves the plan active until the end of the period already paid for.\n\nThe exact prices and what each plan includes are shown in the pricing section of this page, and are kept up to date there. Do not quote a price from memory.",
    category: "SUBSCRIPTIONS",
    audience: "ALL",
  },
  {
    slug: "contacting-dairiq",
    title: "Contacting DairiQ",
    summary: "How someone reaches the team.",
    body:
      "The DairiQ Assistant answers questions at any hour, here on this page and inside the app. Anything it cannot resolve is passed to a DairiQ team member, who answers during working hours, and the chat shows whether the team is online or away and when they are next back.\n\nAnyone who already has a DairiQ account should raise account, order, payment or payout matters from support inside the app, where the team can see the records involved.\n\nDairiQ will never ask for a password, an M-Pesa PIN, a one-time code or your bank or card details.",
    category: "OTHER",
    audience: "ALL",
  },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseDecision(raw: string, fallbackPriority: Priority): AiDecision {
  const fallback: AiDecision = {
    reply: raw.trim(),
    escalate: false,
    summary: "",
    category: "OTHER",
    priority: fallbackPriority,
    escalate_reason: "",
    troubleshooting: "",
  };

  let text = raw.trim();
  // Tolerate a fenced block, which models sometimes add despite the instruction.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fallback;
  }

  if (!parsed || typeof parsed !== "object") return fallback;
  const obj = parsed as Record<string, unknown>;

  const reply = typeof obj.reply === "string" ? obj.reply.trim() : "";
  if (!reply) return fallback;

  const category =
    typeof obj.category === "string" &&
    (CATEGORIES as readonly string[]).includes(obj.category.toUpperCase())
      ? (obj.category.toUpperCase() as Category)
      : "OTHER";

  const priority =
    typeof obj.priority === "string" &&
    (PRIORITIES as readonly string[]).includes(obj.priority.toUpperCase())
      ? (obj.priority.toUpperCase() as Priority)
      : fallbackPriority;

  const str = (value: unknown): string =>
    typeof value === "string" ? value.trim() : "";

  return {
    reply,
    escalate: obj.escalate === true,
    summary: str(obj.summary),
    category,
    priority,
    escalate_reason: str(obj.escalate_reason),
    troubleshooting: str(obj.troubleshooting),
  };
}

/** The signed-in person's profile, rendered for the prompt. */
function profileBlock(profile: Profile | null, roleLabel: string): string {
  if (!profile) return `The person is ${roleLabel}. Their profile could not be read.`;

  const lines = [
    `Role: ${roleLabel}`,
    profile.full_name ? `Name: ${profile.full_name}` : "",
    profile.email ? `Email: ${profile.email}` : "",
    profile.phone ? `Phone: ${profile.phone}` : "",
    profile.business_name
      ? `${profile.role === "SUPPLIER" ? "Business" : "Farm"}: ${profile.business_name}`
      : "",
    profile.town ? `Town: ${profile.town}` : "",
    profile.county ? `County: ${profile.county}` : "",
    profile.status ? `Account status: ${profile.status}` : "",
  ].filter(Boolean);

  return [
    "The person you are talking to, from their DairiQ profile:",
    lines.join("\n"),
    "Do not ask for any of the above. Ask only for what is not listed.",
  ].join("\n");
}

/** The visitor, rendered for the prompt. */
function visitorBlock(visitor: {
  name: string | null;
  email: string | null;
  phone: string | null;
}): string {
  const known = [
    visitor.name ? `Name: ${visitor.name}` : "",
    visitor.email ? `Email: ${visitor.email}` : "",
    visitor.phone ? `Phone: ${visitor.phone}` : "",
  ].filter(Boolean);

  return [
    "You are talking to someone on the DairiQ website who is not signed in and has no DairiQ account.",
    known.length > 0
      ? `They have given: ${known.join(", ")}. Do not ask for those again.`
      : "You do not have any of their contact details yet.",
    "You cannot see any account, order, payment, payout or farm record for them, and there is none to look up.",
  ].join("\n");
}

function knowledgeBlock(articles: KbArticle[], emptyNote: string): string {
  if (articles.length === 0) return emptyNote;

  const body = articles
    .map((a) => `### ${a.title} (${a.category})\n${a.body}`)
    .join("\n\n");

  return `Approved DairiQ answers that apply here. Prefer these over anything else:\n\n${body}`;
}

type ModelMessage = ModelTurn[];

/**
 * Calls the language service and writes the outcome to the ticket. Shared by both
 * entry points, so the two paths cannot drift apart in how they record a reply,
 * an escalation, a priority or an audit row.
 */
async function decideAndRecord(opts: {
  admin: ReturnType<typeof createClient>;
  conversationId: string;
  systemPrompt: string;
  userPrompt: string;
  fallbackPriority: Priority;
}): Promise<{ decision: AiDecision } | { holding: string }> {
  const { admin, conversationId, systemPrompt, userPrompt, fallbackPriority } = opts;

  const apiKey = Deno.env.get("OPENAI_API_KEY");

  // With no assistant key configured, the person must not be left waiting: hand
  // the conversation to a human straight away and say so.
  if (!apiKey) {
    const holding =
      "Thanks for getting in touch. I cannot answer automatically right now, so I have asked a DairiQ team member to pick this up. Please add anything else that would help them, such as an order number or the date of the payment.";
    await admin.rpc("support_ai_reply", {
      p_conversation_id: conversationId,
      p_body: holding,
      p_escalate: true,
      p_summary:
        "The assistant is not configured (no API key), so the conversation was handed to a human on first contact.",
      p_category: "TECHNICAL",
      p_priority: "HIGH",
      p_escalated_reason: "The assistant is not configured, so no automated answer was possible.",
      p_troubleshooting: null,
    });
    return { holding };
  }

  const messages: ModelMessage = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const model = Deno.env.get("OPENAI_MODEL") || "gpt-4o-mini";

  const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: 700,
      response_format: { type: "json_object" },
    }),
  });

  if (!aiResponse.ok) {
    const errText = await aiResponse.text();
    console.error("OpenAI error:", aiResponse.status, errText);
    const holding =
      "Thanks for your message. I could not answer that just now, so I have asked a DairiQ team member to follow up with you here.";
    await admin.rpc("support_ai_reply", {
      p_conversation_id: conversationId,
      p_body: holding,
      p_escalate: true,
      p_summary:
        "The assistant could not respond (the language service returned an error), so the conversation was handed to a human.",
      p_category: "TECHNICAL",
      p_priority: "HIGH",
      p_escalated_reason: "The assistant could not respond, so a person needs to take over.",
      p_troubleshooting: null,
    });
    return { holding };
  }

  const completion = await aiResponse.json();
  const raw = completion?.choices?.[0]?.message?.content;
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error("The assistant returned an empty response");
  }

  const decision = parseDecision(raw, fallbackPriority);

  await admin.rpc("support_ai_reply", {
    p_conversation_id: conversationId,
    p_body: decision.reply,
    p_escalate: decision.escalate,
    p_summary: decision.summary || null,
    p_category: decision.category,
    p_priority: decision.priority,
    p_escalated_reason: decision.escalate_reason || null,
    p_troubleshooting: decision.troubleshooting || null,
  });

  return { decision };
}

function historyText(turns: { sender_role: string; body: string }[]): string {
  return turns
    .map((m) => {
      const who =
        m.sender_role === "USER" ? "Person"
          : m.sender_role === "ADMIN" ? "DairiQ colleague"
            : m.sender_role === "AI" ? "You (assistant)"
              : "System note";
      return `${who}: ${m.body}`;
    })
    .join("\n\n");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const payload = await req.json().catch(() => null) as {
      conversationId?: string;
      mode?: string;
      tokenHash?: string;
    } | null;

    const conversationId = payload?.conversationId;
    if (!conversationId || typeof conversationId !== "string") {
      return json({ error: "Missing conversationId" }, 400);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // -----------------------------------------------------------------------
    // Landing-page visitors: no account, so the conversation is keyed to a token
    // the browser holds. Only the hash reaches the database.
    // -----------------------------------------------------------------------
    if (payload?.mode === "visitor") {
      const tokenHash = typeof payload.tokenHash === "string" ? payload.tokenHash.trim() : "";
      if (tokenHash.length < 32) {
        return json({ error: "Missing visitor token" }, 400);
      }

      const { data: conversation, error: convErr } = await admin
        .from("support_conversations")
        .select(
          "id, requester_user_id, visitor_token_hash, status, ai_summary, visitor_name, visitor_email, visitor_phone",
        )
        .eq("id", conversationId)
        .maybeSingle();

      if (convErr) throw convErr;
      if (!conversation) return json({ error: "Conversation not found" }, 404);

      // A signed-in person's ticket is never reachable from the public path.
      if (
        conversation.requester_user_id !== null ||
        conversation.visitor_token_hash !== tokenHash
      ) {
        return json({ error: "Conversation not found" }, 404);
      }

      if (
        conversation.status === "HUMAN" ||
        conversation.status === "RESOLVED" ||
        conversation.status === "CLOSED"
      ) {
        return json({ skipped: true, reason: "A person is handling this conversation" });
      }

      const { data: history, error: histErr } = await admin
        .from("support_messages")
        .select("sender_role, body, created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(40);

      if (histErr) throw histErr;

      const turns = (history ?? []) as { sender_role: string; body: string }[];
      if (turns.length === 0) {
        return json({ skipped: true, reason: "Nothing to answer yet" });
      }

      const userPrompt = [
        visitorBlock({
          name: conversation.visitor_name,
          email: conversation.visitor_email,
          phone: conversation.visitor_phone,
        }),
        knowledgeBlock(
          ORGANISATION_KB,
          "No introduction material is available. Answer only from what you know, and hand over when you are unsure.",
        ),
        conversation.ai_summary
          ? `Your earlier handover note on this conversation: ${conversation.ai_summary}`
          : "",
        "The conversation so far:",
        historyText(turns),
        "Decide the next step and answer as JSON.",
      ]
        .filter(Boolean)
        .join("\n\n");

      const result = await decideAndRecord({
        admin,
        conversationId,
        systemPrompt: VISITOR_PROMPT,
        userPrompt,
        fallbackPriority: "LOW",
      });

      if ("holding" in result) {
        return json({ reply: result.holding, escalated: true, aiConfigured: false });
      }

      return json({
        reply: result.decision.reply,
        escalated: result.decision.escalate,
        category: result.decision.category,
        priority: result.decision.priority,
        aiConfigured: true,
      });
    }

    // -----------------------------------------------------------------------
    // Signed-in people.
    // -----------------------------------------------------------------------
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return json({ error: "Invalid session" }, 401);
    }

    // The conversation must belong to the caller, and the assistant only speaks
    // while it still owns the thread.
    const { data: conversation, error: convErr } = await admin
      .from("support_conversations")
      .select("id, requester_user_id, requester_role, status, ai_summary")
      .eq("id", conversationId)
      .maybeSingle();

    if (convErr) throw convErr;
    if (!conversation) return json({ error: "Conversation not found" }, 404);
    if (conversation.requester_user_id !== user.id) {
      return json({ error: "Not your conversation" }, 403);
    }

    if (conversation.status === "HUMAN" || conversation.status === "RESOLVED" || conversation.status === "CLOSED") {
      return json({ skipped: true, reason: "A person is handling this conversation" });
    }

    const { data: history, error: histErr } = await admin
      .from("support_messages")
      .select("sender_role, body, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(40);

    if (histErr) throw histErr;

    const turns = (history ?? []) as { sender_role: string; body: string }[];
    if (turns.length === 0) {
      return json({ skipped: true, reason: "Nothing to answer yet" });
    }

    // The profile and the approved answers are read with the person's own token,
    // so the database decides what they are allowed to see, and the assistant is
    // never handed another person's details.
    const { data: profileRows } = await userClient.rpc("support_profile", { p_context: null });
    const profile = (Array.isArray(profileRows) ? profileRows[0] : profileRows) as Profile | null;

    const audience =
      profile?.role === "SUPPLIER" ? "SUPPLIER"
        : profile?.role === "DRIVER" ? "DRIVER"
          : profile?.role === "FARM" ? "FARM"
            : "ALL";

    const { data: kbRows } = await userClient.rpc("support_kb_for_role", {
      p_audience: audience,
    });
    const articles = (kbRows ?? []) as KbArticle[];

    const roleLabel =
      profile?.role === "SUPPLIER" ? "a supplier"
        : profile?.role === "DRIVER" ? "a delivery driver"
          : profile?.role === "FARM" ? "a farmer or farm buyer"
            : "a signed-in user";

    const userPrompt = [
      profileBlock(profile, roleLabel),
      knowledgeBlock(
        articles,
        "No approved knowledge base articles match this person's role. Answer only from what you know, and hand over when you are unsure.",
      ),
      conversation.ai_summary
        ? `Your earlier handover note on this conversation: ${conversation.ai_summary}`
        : "",
      "The conversation so far:",
      historyText(turns),
      "Decide the next step and answer as JSON.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const result = await decideAndRecord({
      admin,
      conversationId,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      fallbackPriority: "MEDIUM",
    });

    if ("holding" in result) {
      return json({ reply: result.holding, escalated: true, aiConfigured: false });
    }

    return json({
      reply: result.decision.reply,
      escalated: result.decision.escalate,
      category: result.decision.category,
      priority: result.decision.priority,
      aiConfigured: true,
    });
  } catch (err) {
    console.error("support-agent error:", err);
    return json({ error: "Internal error" }, 500);
  }
});
