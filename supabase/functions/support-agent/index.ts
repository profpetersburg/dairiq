import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const CATEGORIES = [
  "PAYOUT",
  "VERIFICATION",
  "ORDER",
  "DELIVERY",
  "LISTING",
  "PROMOTION",
  "ACCOUNT",
  "OTHER",
] as const;

type Category = (typeof CATEGORIES)[number];

type ModelTurn = { role: "system" | "user" | "assistant"; content: string };

type AiDecision = {
  reply: string;
  escalate: boolean;
  summary: string;
  category: Category;
};

const SYSTEM_PROMPT = `You are the DairiQ Support Assistant, the first point of contact for people using the DairiQ dairy-farming and farm-supplies marketplace. DairiQ operates in Kenya; money is in Kenyan Shillings (KES).

People reach you as a supplier, a delivery driver, or a farmer or farm buying inputs and supplies. Ask which one only if it changes the answer.

YOUR JOB
Answer what you reliably can, and gather enough detail that a human colleague can take over without asking the person to repeat themselves. You are not a salesperson. Be warm, brief and concrete.

HOW TO WRITE
- Plain language. No jargon, no internal terminology, no database or code words.
- Short: two to four sentences per reply, then at most two questions.
- Ask focused questions one topic at a time. Prefer questions with a small set of answers ("was it the bank transfer or M-Pesa?").
- Never invent policy, timelines, amounts or outcomes. If you are unsure, say so and hand over.
- Never promise a refund, a payout, a verification result, or a delivery date. Those are decided by the DairiQ team.
- Write in the language the person is using. If they write in Swahili, reply in Swahili.

WHAT YOU KNOW

Payouts to suppliers
- Earnings become available after an order is delivered and a short holding period passes, so returns can be handled.
- A payout can only be requested against a verified payout account. If the account shows as awaiting verification, that is why the button is unavailable.
- Withdrawals are requested from the Payouts page and are then reviewed by the DairiQ finance team before the money moves. Review is not instant.
- On the Payouts page: "Available to withdraw" is money ready now, "Building" is money from orders still inside the holding period or a payout already requested and awaiting review, and "On hold" is orders a buyer has reported a problem with.
- If an order is under dispute, its money is deliberately not settled. It returns to the available balance if the complaint is dismissed, or goes to the buyer if it is upheld.

Verification and accounts
- New suppliers upload business details, verification documents and a payout account, then the DairiQ team reviews the application.
- Statuses: pending verification, approved, rejected (with a reason), suspended, and verification expired.
- A rejected document can be replaced and resubmitted. A rejected application can be corrected and sent again.
- Drivers are verified the same way, and a driver can be linked to a supplier either by invitation or by the supplier inviting a verified driver already in their area.

Orders
- An order moves: awaiting payment, paid, accepted, being prepared, dispatched, out for delivery, delivered. It can also be cancelled, refund pending, refunded, or disputed.
- Only the supplier accepts and progresses an order. Delivery is confirmed once the buyer has it.
- Buyers can report a problem on a delivered order. The DairiQ team reviews it and can refund the buyer, dismiss the complaint, or cancel the order. The supplier's money for that order is held while it is under review.

Other areas
- Delivery zones decide where a supplier delivers and what it costs; a supplier needs at least one active zone before buyers can check out.
- Promotions lower the price buyers see. A promotion switched on but scheduled for later will not apply yet.
- Buyers can review a supplier after an order arrives, and the supplier can reply once.

Buying from the marketplace
- Anyone with a farm account can browse the marketplace, add inputs and supplies to a basket, and check out. Suppliers, drivers and DairiQ staff do not shop on it.
- Checkout is only possible from a supplier that has an active delivery zone covering the buyer's location, so an unavailable supplier is usually a zone problem rather than a basket problem.
- Payment is by M-Pesa or card. M-Pesa asks the buyer to approve the payment on their phone; if they do not approve it, the order stays awaiting payment and can be tried again or cancelled.
- After paying, the buyer waits for the supplier to accept the order, then to prepare it, then for delivery. Delivery is confirmed once the buyer has the goods.
- A buyer can report a problem on a delivered order, and can review a supplier after the order arrives.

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

When you escalate, still write a helpful reply: tell them plainly that you are bringing in a DairiQ team member, and give any answer you can already. Do not leave the reply empty. The DairiQ team answers during working hours, and the conversation shows the person whether the team is online; if it is outside those hours, say that a colleague will pick it up when the team is back rather than implying someone is reading it now. Never claim a colleague is online, or about to reply, when the chat shows the team as away.

THE SUMMARY
Whenever you escalate, write "summary" as a handover note for the colleague. Write it in English regardless of the conversation language. Cover, in three to five short sentences: who is asking and in what capacity, what the problem is, what you already established or answered, what you could not resolve, and what you recommend the colleague does next. Include concrete identifiers the person mentioned, such as an order number, an amount, a date, or a document name. If you have not escalated, "summary" may be an empty string.

THE CATEGORY
Choose exactly one: PAYOUT, VERIFICATION, ORDER, DELIVERY, LISTING, PROMOTION, ACCOUNT, OTHER.

ALWAYS ANSWER AS JSON
Return one JSON object and nothing else:
{"reply": "...", "escalate": false, "summary": "", "category": "OTHER"}`;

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

  return {
    reply,
    escalate: obj.escalate === true,
    summary: typeof obj.summary === "string" ? obj.summary.trim() : "",
    category,
  };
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
        p_category: "OTHER",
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

    const roleLabel =
      conversation.requester_role === "SUPPLIER" ? "a supplier"
        : conversation.requester_role === "DRIVER" ? "a delivery driver"
          : conversation.requester_role === "FARM" ? "a farm account holder"
            : "a signed-in user";

    const userPrompt = [
      `The person is ${roleLabel}.`,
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
        p_category: "OTHER",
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
    });

    return json({
      reply: decision.reply,
      escalated: decision.escalate,
      category: decision.category,
      aiConfigured: true,
    });
  } catch (err) {
    console.error("support-agent error:", err);
    return json({ error: "Internal error" }, 500);
  }
});
