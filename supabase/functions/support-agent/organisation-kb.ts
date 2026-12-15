/**
 * What DairiQ is, for people who have no account yet.
 *
 * Held in code rather than in the database because none of it is role-specific and
 * none of it is an answer to a support question: it is the introduction the visitor
 * chat exists to give. The searchable answers live in the knowledge base table,
 * where an administrator can correct them without a deployment.
 */

export type OrganisationArticle = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  audience: string;
  keywords: string[];
};

export const ORGANISATION_KB: OrganisationArticle[] = [
  {
    slug: 'farm-management-capabilities',
    title: 'Farm management and herd records',
    summary: 'The main records a farmer can keep in DairiQ.',
    body: 'DairiQ helps a farmer keep day-to-day farm information together. You can register the farm, record animals and their identification details, track milk production, keep breeding and animal-health records, record feed and farm expenses, and review production and financial reports. The dashboard brings key farm information together, while the AI farm assistant can explain and summarise information already recorded. The assistant does not replace a qualified veterinary professional and cannot change farm records for you.',
    category: 'FARM', audience: 'ALL',
    keywords: ['farm management', 'farm records', 'herd management', 'animals', 'cows', 'milk production', 'breeding', 'animal health', 'feed', 'farm expenses', 'farm dashboard'],
  },
  {
    slug: 'veterinary-care',
    title: 'Veterinary care and animal health',
    summary: 'How veterinary support relates to farm animal records.',
    body: 'DairiQ includes a vet-care area for farmers to connect with veterinary professionals and keep animal-health information with the farm. A farmer can request veterinary help and share the relevant animal and health details. A veterinary professional is responsible for diagnosis and treatment decisions; the DairiQ Assistant can help explain how to use the platform but cannot diagnose an animal or prescribe treatment. For an urgent animal-health emergency, contact a qualified local veterinary professional directly.',
    category: 'FARM', audience: 'ALL',
    keywords: ['vet', 'veterinary', 'animal health', 'sick cow', 'treatment', 'consultation', 'vet care', 'veterinarian'],
  },
  {
    slug: 'livestock-insurance',
    title: 'Livestock insurance on DairiQ',
    summary: 'General guidance on the livestock insurance journey.',
    body: 'DairiQ provides a livestock insurance journey where an eligible farmer can submit an application and request a quote from the available insurance partner. The application and quote steps may require farm and animal information and payment of the displayed quote where applicable. A quote is not the same as an issued policy: cover is confirmed only by the insurer and the policy documents. The support assistant cannot assess eligibility, change a quote, confirm cover, or promise a claim outcome. For a specific application or payment, use the insurance reference shown in the app and ask the DairiQ team to review it.',
    category: 'OTHER', audience: 'ALL',
    keywords: ['livestock insurance', 'insurance', 'insure cow', 'policy', 'quote', 'premium', 'cover', 'claim'],
  },
  {
    slug: 'marketplace-delivery-and-collection',
    title: 'Marketplace delivery and self-collection',
    summary: 'How buyers choose delivery or collect an order themselves.',
    body: 'When checking out in the marketplace, the buyer can choose delivery where the supplier offers delivery to the farm location, or self-collection where that option is available. Delivery availability and the fee depend on the supplier, the delivery area, the order and the available delivery arrangements. If delivery is not offered for an address, check the farm location and the supplier delivery coverage, or choose self-collection if it is offered. The order page shows the progress and delivery information after checkout.',
    category: 'MARKETPLACE', audience: 'ALL',
    keywords: ['delivery', 'self collect', 'self-collect', 'collection', 'collect order', 'delivery fee', 'delivery area', 'marketplace order'],
  },
  {
    slug: 'marketplace-order-lifecycle',
    title: 'Marketplace order stages',
    summary: 'What happens after a buyer places an order.',
    body: 'A marketplace order moves through stages as the supplier prepares it and delivery is arranged. Depending on the order, you may see awaiting payment, paid, accepted, being prepared, dispatched, out for delivery and delivered. Buyers can open the order to see its latest status and available delivery details. Suppliers manage preparation and dispatch, while delivery progress is updated by the assigned driver. The assistant cannot see or change an individual order status.',
    category: 'ORDERS', audience: 'ALL',
    keywords: ['order stages', 'order status', 'marketplace order', 'accepted', 'dispatched', 'out for delivery', 'delivered', 'order tracking'],
  },
  {
    slug: 'marketplace-payment-methods',
    title: 'Marketplace payment methods',
    summary: 'General information about paying for marketplace orders.',
    body: 'At marketplace checkout, the payment methods displayed for that order are the methods currently available to you. These can include M-Pesa and card. Follow the secure payment instructions shown at checkout and approve an M-Pesa prompt on your own phone. Never share your M-Pesa PIN, one-time code or card details in the support chat. If money has been taken but the order still shows as unpaid, that is a transaction issue and needs a DairiQ team member to investigate.',
    category: 'PAYMENTS', audience: 'ALL',
    keywords: ['payment methods', 'mpesa', 'm-pesa', 'card payment', 'pay for order', 'checkout', 'payment'],
  },
  {
    slug: 'supplier-earnings-and-commission',
    title: 'Supplier earnings and commission',
    summary: 'How supplier earnings are shown in the marketplace.',
    body: 'A supplier can review order earnings and the amounts available, still building or on hold in the supplier portal. The amount available for payout depends on the order reaching the required completion stage, any applicable holding period, verification of the payout account and review of the payout request. The order and earnings views show the figures recorded for that supplier. The assistant cannot change commission, release funds or confirm a payout date.',
    category: 'PAYOUTS', audience: 'SUPPLIER',
    keywords: ['supplier earnings', 'commission', 'available balance', 'building balance', 'on hold', 'payout', 'settlement'],
  },
  {
    slug: 'driver-delivery-workflow',
    title: 'Driver assignments and delivery progress',
    summary: 'How delivery drivers handle an assigned order.',
    body: 'A verified driver can receive a delivery assignment through the driver area. Review the collection and delivery details, accept the assignment when you can complete it, collect the goods from the supplier, and update the delivery progress as you go. Complete the delivery with the required proof of delivery. Keep location permission enabled during an active tracked delivery so the buyer can follow progress. If you cannot complete an assignment, report the issue rather than marking it delivered.',
    category: 'ORDERS', audience: 'DRIVER',
    keywords: ['driver assignment', 'delivery driver', 'accept delivery', 'pickup', 'collection point', 'proof of delivery', 'track driver'],
  },
  {
    slug: 'dairiq-subscriptions-and-access',
    title: 'DairiQ plans, subscriptions and access',
    summary: 'How subscriptions relate to farm size and app access.',
    body: 'DairiQ offers a free starting option for smaller herds and paid plans for farms that need more capacity or features. The available plans, prices and included limits are shown in the in-app pricing and subscription screens, because these can change. Subscription management and renewal information are available from the organisation or subscription area. If a subscription payment has been taken but access or the plan has not updated, do not pay again until the DairiQ team has checked the transaction.',
    category: 'SUBSCRIPTIONS', audience: 'ALL',
    keywords: ['subscription', 'plan', 'pricing', 'free plan', 'paid plan', 'renewal', 'access locked', 'billing', 'plan limits'],
  },
  {
    slug: 'what-is-dairiq',
    title: 'What DairiQ is',
    summary: 'A short introduction for someone finding out about DairiQ.',
    body:
      'DairiQ is a dairy-farming platform for Kenyan farmers, with a marketplace attached where farmers buy farm inputs and supplies such as feed, animal health products and equipment.\n\nFor a farmer it keeps the herd, milk production, breeding, health, feed and money records in one place, works offline when there is no signal, and gives reports and an AI assistant that reads your own records. It is free to start with a small herd, and paid plans grow with the herd.\n\nFor a supplier it is a route to sell farm inputs to farmers, with orders, delivery and earnings handled in the platform. Delivery drivers work with suppliers on the deliveries.',
    category: 'OTHER',
    audience: 'ALL',
    keywords: [
      'dairiq', 'what is dairiq', 'what does dairiq do', 'about dairiq',
      'tell me about dairiq', 'explain dairiq', 'what is this', 'dairy platform',
      'what can dairiq do', 'features',
    ],
  },
  {
    slug: 'getting-started',
    title: 'How to get started',
    summary: 'What someone does to begin, by the kind of user they are.',
    body:
      'A farmer signs up and creates a farm, then adds animals and starts recording milk. The free plan covers a small herd, so nothing has to be paid to begin.\n\nA supplier starts an application from the marketplace, gives business details, uploads verification documents and adds a payout account. DairiQ reviews the application before products go live, and the catalogue can be built while that is happening.\n\nA delivery driver registers, completes verification, and is then available to suppliers for deliveries in their area.\n\nIn every case, signing up is done from this website.',
    category: 'OTHER',
    audience: 'ALL',
    keywords: [
      'get started', 'how do i start', 'how to start', 'sign up', 'signup',
      'register', 'create account', 'create an account', 'join', 'begin',
      'open an account', 'new account', 'onboarding',
    ],
  },
  {
    slug: 'plans-and-pricing',
    title: 'Plans and pricing',
    summary: 'How DairiQ charges, without quoting figures.',
    body:
      'DairiQ is free to start with a small herd. Paid plans add capacity and features as the herd grows, and are billed either monthly or yearly, with the yearly option costing less over the year.\n\nA plan can be changed or cancelled at any time, and cancelling leaves the plan active until the end of the period already paid for.\n\nThe exact prices and what each plan includes are shown in the pricing section of this page, and are kept up to date there. Do not quote a price from memory.',
    category: 'SUBSCRIPTIONS',
    audience: 'ALL',
    keywords: [
      'price', 'pricing', 'cost', 'costs', 'how much', 'plans', 'plan',
      'subscription', 'free', 'trial', 'expensive', 'charge', 'fees',
      'what does it cost', 'monthly cost', 'per month',
    ],
  },
  {
    slug: 'selling-on-dairiq',
    title: 'Selling farm inputs on DairiQ',
    summary: 'For a business that wants to sell to farmers through DairiQ.',
    body:
      'A business that wants to sell farm inputs to farmers applies as a supplier from the marketplace. The application asks for the business details, verification documents and a payout account, and DairiQ reviews it before products go live.\n\nOnce approved, a supplier adds products with photos, prices and stock, receives orders, assigns a delivery driver, and requests a payout of the earnings from completed orders. DairiQ reviews each payout request before it is released.',
    category: 'MARKETPLACE',
    audience: 'ALL',
    keywords: [
      'sell', 'selling', 'supplier', 'become a supplier', 'sell farm inputs',
      'sell to farmers', 'vendor', 'stockist', 'agrovet', 'agent',
      'list products', 'sell products', 'wholesale',
    ],
  },
  {
    slug: 'delivering-for-dairiq',
    title: 'Delivering for DairiQ',
    summary: 'For someone who wants to do deliveries.',
    body:
      'A delivery driver registers on DairiQ, completes verification, and is then available to suppliers who need a delivery in their area.\n\nA driver accepts an assignment, collects the goods from the supplier, delivers to the buyer and records proof of delivery in the app. Earnings are shown in the driver portal, and a payout can be requested from there.',
    category: 'OTHER',
    audience: 'ALL',
    keywords: [
      'driver', 'drive', 'delivery work', 'deliveries', 'rider', 'transporter',
      'become a driver', 'delivery job', 'deliver goods', 'courier',
    ],
  },
  {
    slug: 'contacting-dairiq',
    title: 'Contacting DairiQ',
    summary: 'How someone reaches the team.',
    body:
      'The DairiQ Assistant answers questions at any hour, here on this page and inside the app. Anything it cannot resolve is passed to a DairiQ team member, who answers during working hours, and the chat shows whether the team is online or away and when they are next back.\n\nAnyone who already has a DairiQ account should raise account, order, payment or payout matters from support inside the app, where the team can see the records involved.\n\nDairiQ will never ask for a password, an M-Pesa PIN, a one-time code or your bank or card details.',
    category: 'OTHER',
    audience: 'ALL',
    keywords: [
      'contact', 'talk to someone', 'talk to a person', 'speak to someone',
      'reach you', 'phone number', 'email address', 'human', 'agent',
      'customer service', 'support team', 'opening hours',
    ],
  },
];
