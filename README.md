# The Village Eco Stay — Full Project

Booking website with seasonal pricing and Stripe Connect payments (5% platform fee / 95% to property owner).

Built with: **Vanilla HTML/CSS/JS** (frontend) + **Node.js serverless functions** (backend) + **Vercel** (hosting).

---

## Project Structure

```
village-eco-stay/
├── public/
│   └── index.html              ← Full frontend (UI + booking form)
├── api/
│   ├── create-payment-intent.js ← Core payment logic + Connect split
│   ├── webhook.js               ← Stripe event listener
│   └── connect-onboard.js       ← Owner onboarding link generator
├── .env.example                 ← All required environment variables
├── .gitignore
├── vercel.json                  ← Vercel routing config
├── package.json
└── README.md
```

---

## Quick Start (Local Development)

### 1. Clone and install

```bash
git clone <your-repo>
cd village-eco-stay
npm install
```

### 2. Set up environment variables

```bash
cp .env.example .env
```

Then fill in your `.env`:

```
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
OWNER_STRIPE_ACCOUNT_ID=acct_...
PLATFORM_FEE_PERCENT=0.05
APP_URL=http://localhost:3000
```

### 3. Add your Stripe publishable key to the frontend

In `public/index.html`, find this line (~line 1430):

```js
stripe = Stripe('pk_test_REPLACE_WITH_YOUR_PUBLISHABLE_KEY');
```

Replace with your actual publishable key (starts with `pk_test_` or `pk_live_`).

### 4. Run locally with Vercel CLI

```bash
npm run dev
# → http://localhost:3000
```

> Vercel Dev runs both the frontend and the `/api` serverless functions locally.

---

## Setting Up Stripe Connect (The 5%/95% Split)

This is the most important part. Read carefully.

### Step 1 — Your Stripe account (the platform)

1. Create or log into your Stripe account at [dashboard.stripe.com](https://dashboard.stripe.com)
2. Go to **Settings → Connect** and enable **Destination charges**
3. Note your **Secret Key** (`sk_test_...`) and **Publishable Key** (`pk_test_...`)

### Step 2 — Owner's Stripe account (connected account)

The property owner needs their own Stripe account connected to yours.

**Option A — Express onboarding (easiest, recommended)**

Hit this endpoint once to generate an onboarding link:

```
GET https://your-project.vercel.app/api/connect-onboard
```

Send the returned URL to the owner. They complete Stripe's hosted onboarding form (takes ~5 minutes). Once done, you'll receive their `acct_XXXXXXXXXX` ID. Add it to your `.env` as `OWNER_STRIPE_ACCOUNT_ID`.

**Option B — Manual**

The owner creates a Stripe account themselves, then goes to:

```
https://dashboard.stripe.com/settings/user
```

Shares their account ID with you (`acct_...` shown under account details).

### Step 3 — How the split actually works

Every successful booking:

| Amount | Where it goes |
|--------|--------------|
| 5% (`application_fee_amount`) | Your Stripe account — available in your dashboard |
| 95% (`transfer_data.destination`) | Automatically transferred to owner's account |

This is handled entirely by Stripe. No manual transfers needed.

### Step 4 — Set up the webhook (for production)

1. Go to [dashboard.stripe.com/webhooks](https://dashboard.stripe.com/webhooks)
2. Click **Add endpoint**
3. URL: `https://your-project.vercel.app/api/webhook`
4. Select events: `payment_intent.succeeded`, `payment_intent.payment_failed`
5. Copy the **Signing secret** → add as `STRIPE_WEBHOOK_SECRET` in `.env`

---

## Deploying to Vercel

### First deploy

```bash
# Install Vercel CLI if you haven't already
npm i -g vercel

# Deploy (follow the prompts)
vercel

# Deploy to production
vercel --prod
```

### Set environment variables on Vercel

In the Vercel dashboard → your project → **Settings → Environment Variables**, add all variables from your `.env`:

```
STRIPE_SECRET_KEY
STRIPE_PUBLISHABLE_KEY
STRIPE_WEBHOOK_SECRET
OWNER_STRIPE_ACCOUNT_ID
PLATFORM_FEE_PERCENT
APP_URL
RESEND_API_KEY          (optional — for email confirmations)
EMAIL_FROM              (optional)
```

> **Important:** Never commit your `.env` file. It's in `.gitignore`.

---

## Seasonal Pricing

Pricing is defined in two places (must be kept in sync):

**`api/create-payment-intent.js`** (server — authoritative):
```js
const PRICING = {
  micro: { low: 179, high: 229, peak: 279 },
  big:   { low: 289, high: 359, peak: 439 },
};
```

**`public/index.html`** (client — display only):
```js
const PRICING = {
  micro: { low:179, high:229, peak:279 },
  big:   { low:289, high:359, peak:439 },
};
```

Season rules:
- **Peak** — Dec 20 → Jan 10, Easter (Apr 4–9)
- **High** — October, November, January–April (excluding peak)
- **Low** — May through September

To change prices, update both files.

---

## Optional: Confirmation Emails (Resend)

The API already includes email logic using [Resend](https://resend.com) (free tier: 3,000 emails/month).

1. Sign up at [resend.com](https://resend.com)
2. Get your API key
3. Add to `.env`:
   ```
   RESEND_API_KEY=re_...
   EMAIL_FROM=bookings@thevillageecostay.com.au
   ```
4. Verify your sending domain in the Resend dashboard

---

## Going Live (Checklist)

- [ ] Replace `pk_test_...` with `pk_live_...` in `public/index.html`
- [ ] Replace `sk_test_...` with `sk_live_...` in Vercel env vars
- [ ] Owner has completed Stripe Connect onboarding
- [ ] `OWNER_STRIPE_ACCOUNT_ID` set to live `acct_...`
- [ ] Webhook endpoint registered with live keys
- [ ] Test with a real card (Stripe charges a small fee even in test mode for live keys)
- [ ] Verify both accounts receive correct amounts in Stripe dashboard

---

## Stripe Test Cards

Use these during development:

| Card | Result |
|------|--------|
| `4242 4242 4242 4242` | Success |
| `4000 0027 6000 3184` | Requires 3D Secure authentication |
| `4000 0000 0000 9995` | Card declined |

Any future expiry date and any 3-digit CVC.

---

## Support

Docs: [stripe.com/docs/connect/destination-charges](https://stripe.com/docs/connect/destination-charges)
# The-Village-Eco-Stay
