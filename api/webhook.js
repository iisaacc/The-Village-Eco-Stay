// api/webhook.js
// Vercel Serverless Function — Stripe Webhook Handler
//
// Stripe calls this endpoint automatically when payment events happen.
// Register it in: https://dashboard.stripe.com/webhooks
// Endpoint URL:   https://your-project.vercel.app/api/webhook
// Events to send: payment_intent.succeeded, payment_intent.payment_failed

const Stripe = require('stripe');

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// Vercel needs raw body for Stripe signature verification
export const config = {
  api: { bodyParser: false },
};

async function getRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const sig = req.headers['stripe-signature'];
  if (!sig) return res.status(400).json({ error: 'No signature' });

  let event;
  try {
    const rawBody = await getRawBody(req);
    event = stripe.webhooks.constructEvent(
      rawBody,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).json({ error: `Webhook error: ${err.message}` });
  }

  // ── Handle events ────────────────────────────────────────────────────────
  switch (event.type) {

    case 'payment_intent.succeeded': {
      const pi = event.data.object;
      console.log('✅ Payment succeeded:', {
        id: pi.id,
        amount: pi.amount / 100,
        currency: pi.currency.toUpperCase(),
        guest: pi.metadata.guest_name,
        email: pi.metadata.guest_email,
        stay: pi.metadata.stay_type,
        checkIn: pi.metadata.check_in,
        checkOut: pi.metadata.check_out,
        platformFee: pi.metadata.platform_fee_aud,
        ownerPayout: pi.metadata.owner_payout_aud,
      });

      // TODO: Save booking to your database here
      // e.g. await db.bookings.create({ ... pi.metadata ... })
      break;
    }

    case 'payment_intent.payment_failed': {
      const pi = event.data.object;
      console.error('❌ Payment failed:', {
        id: pi.id,
        reason: pi.last_payment_error?.message,
        guest: pi.metadata?.guest_email,
      });
      // TODO: notify admin if needed
      break;
    }

    case 'account.updated': {
      // Fired when connected owner account changes status
      const account = event.data.object;
      console.log('Connected account updated:', account.id, account.charges_enabled);
      break;
    }

    default:
      console.log('Unhandled event type:', event.type);
  }

  return res.status(200).json({ received: true });
};
