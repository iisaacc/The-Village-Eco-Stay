// api/connect-onboard.js
// Vercel Serverless Function
//
// Hit this endpoint to generate the Stripe Connect onboarding link
// for the property owner. They complete it once to connect their account.
//
// Usage: GET /api/connect-onboard
// Returns: { url: "https://connect.stripe.com/oauth/..." }
//
// After the owner completes onboarding, Stripe redirects to:
// /api/connect-callback?code=XXXX
// which exchanges the code for their acct_ ID.

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Create an Account Link for Standard Connect onboarding
    // This is the simplest approach — owner creates/connects their own Stripe account
    const accountLink = await stripe.accountLinks.create({
      // If the owner already has an acct_ ID, use it.
      // Otherwise create a new Express account first.
      account: process.env.OWNER_STRIPE_ACCOUNT_ID || await createConnectedAccount(),
      refresh_url: `${process.env.APP_URL}/api/connect-onboard`,
      return_url: `${process.env.APP_URL}/onboarding-complete`,
      type: 'account_onboarding',
    });

    return res.status(200).json({ url: accountLink.url });
  } catch (err) {
    console.error('Connect onboarding error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

async function createConnectedAccount() {
  const account = await stripe.accounts.create({
    type: 'express',                    // Simplest: Stripe handles all compliance
    country: 'AU',
    currency: 'aud',
    capabilities: {
      card_payments: { requested: true },
      transfers: { requested: true },
    },
    business_profile: {
      name: 'The Village Eco Stay',
      url: process.env.APP_URL,
      mcc: '7011',                      // Hotels and motels
    },
  });
  console.log('Created connected account:', account.id);
  // Save this account.id as OWNER_STRIPE_ACCOUNT_ID in your .env
  return account.id;
}
