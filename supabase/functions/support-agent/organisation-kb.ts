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
