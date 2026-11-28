# Project memory

## Product intent & audience

- Mobile-first dairy farm management platform: herd, milk, breeding, and financial tracking
- Offline-first capabilities for unreliable connectivity
- AI farm assistant feature
- Includes a marketplace (buyers/sellers) and a subscription system
- Audience: dairy farmers in Kenya/East Africa (Swahili + English i18n)

## Brand personality & voice

- Production-grade, fully featured, not cookie cutter (per `.bolt/prompt`)
- Bilingual: English and Swahili translations maintained side by side

## Visual design & UX direction

- Next.js + Tailwind CSS + shadcn/ui + Lucide React icons (per `.bolt/prompt`)
- Mobile-first layout
- Checkout UX presents payment options as distinct standalone buttons (e.g., M-Pesa, Paystack) rather than a generic dropdown
- Paystack uses hosted checkout page (Paystack displays all available methods: card, M-Pesa, Apple Pay)

## Decisions, constraints & rationale

- **Marketplace Paystack parity with subscriptions**: Replaced separate "Card" and "Apple Pay" buttons with a single "Pay with card / M-Pesa" option that opens Paystack's hosted checkout. Rationale: matches subscription flow, lets Paystack show all methods, avoids maintaining channel-specific UI logic
- **M-Pesa STK push** remains primary/standalone option; Paystack is the fallback for card/Apple Pay users
- **Edge function `marketplace-paystack`**: no channel restriction when `channel: 'all'` is sent (omits `channels` field) so Paystack's hosted page shows every enabled method
- **`ApplePaySession` Window interface declaration** retained for potential future use
- Supabase edge functions in use; deployed separately from app build
- Build sandbox can experience environmental issues (EAGAIN filesystem contention, OOM during type-check) — not code errors; type-check can be run separately to verify

## Open questions & assumptions

- Apple Pay availability depends on Paystack account configuration and device/browser support
- Assumption: Paystack account has M-Pesa, card, and Apple Pay channels enabled
- No explicit handling for Paystack hosted checkout failures/cancellations noted yet