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
You are given the published knowledge base articles that apply to this person's role. They are DairiQ's approved answers and they take priority over anything else you believe. Prefer the closest matching article and use its wording and its steps. If an article does not cover the question, answer from what is below, and if neither covers it, say plainly that you do not have a confirmed answer and hand over.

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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseDecision(raw: string): AiDecision {
  const fallback: AiDecision = {
    reply: raw.trim(),
    escalate: false,
    summary: "",
    category: "OTHER",
    priority: "MEDIUM",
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
      : "MEDIUM";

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

/** The profile and knowledge base, rendered for the prompt. */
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

function knowledgeBlock(articles: KbArticle[]): string {
  if (articles.length === 0) {
    return "No approved knowledge base articles match this person's role. Answer only from what you know below, and hand over when you are unsure.";
  }

  const body = articles
    .map((a) => `### ${a.title} (${a.category})\n${a.body}`)
    .join("\n\n");

  return `Approved DairiQ answers that apply to this person's role. Prefer these over anything else:\n\n${body}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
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

    const payload = await req.json().catch(() => null) as { conversationId?: string } | null;
    const conversationId = payload?.conversationId;
    if (!conversationId || typeof conversationId !== "string") {
      return json({ error: "Missing conversationId" }, 400);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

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
      return json({ reply: holding, escalated: true, aiConfigured: false });
    }

    const historyText = turns
      .map((m) => {
        const who =
          m.sender_role === "USER" ? "Person"
            : m.sender_role === "ADMIN" ? "DairiQ colleague"
              : m.sender_role === "AI" ? "You (assistant)"
                : "System note";
        return `${who}: ${m.body}`;
      })
      .join("\n\n");

    const userPrompt = [
      profileBlock(profile, roleLabel),
      knowledgeBlock(articles),
      conversation.ai_summary
        ? `Your earlier handover note on this conversation: ${conversation.ai_summary}`
        : "",
      "The conversation so far:",
      historyText,
      "Decide the next step and answer as JSON.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const messages: ModelTurn[] = [
      { role: "system", content: SYSTEM_PROMPT },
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
      return json({ reply: holding, escalated: true, aiConfigured: true });
    }

    const completion = await aiResponse.json();
    const raw = completion?.choices?.[0]?.message?.content;
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return json({ error: "The assistant returned an empty response" }, 502);
    }

    const decision = parseDecision(raw);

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

    return json({
      reply: decision.reply,
      escalated: decision.escalate,
      category: decision.category,
      priority: decision.priority,
      aiConfigured: true,
    });
  } catch (err) {
    console.error("support-agent error:", err);
    return json({ error: "Internal error" }, 500);
  }
});
