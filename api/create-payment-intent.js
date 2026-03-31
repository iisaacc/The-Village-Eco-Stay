// api/create-payment-intent.js
// Vercel Serverless Function
// Called by the frontend to create a PaymentIntent with a 5% platform fee
// and automatically transfer 95% to the owner's connected Stripe account.

const Stripe = require('stripe');

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// ─── Pricing table (mirrors the frontend) ────────────────────────────────────
const PRICING = {
  micro: { low: 179, high: 229, peak: 279 },
  big:   { low: 289, high: 359, peak: 439 },
};

const ADD_ONS = {
  0:  0,
  45: 45,   // Breakfast Hamper (per night)
  30: 30,   // Yoga Mat (flat)
  80: 80,   // Couples Massage (flat)
};

const CLEANING_FEE = 35;

function getSeason(dateStr) {
  const d = new Date(dateStr);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  if ((m === 12 && day >= 20) || (m === 1 && day <= 10)) return 'peak';
  if (m === 4 && day >= 4 && day <= 9) return 'peak';
  if ([10, 11, 1, 2, 3, 4].includes(m)) return 'high';
  return 'low';
}

function calculateTotal({ stayType, checkIn, checkOut, addOnValue }) {
  const ci = new Date(checkIn);
  const co = new Date(checkOut);
  const nights = Math.round((co - ci) / 86400000);

  if (nights < 1 || nights > 60) throw new Error('Invalid stay duration');

  const season = getSeason(checkIn);
  const nightly = PRICING[stayType]?.[season];
  if (!nightly) throw new Error('Invalid stay type');

  const base = nightly * nights;
  const addOnNightly = ADD_ONS[addOnValue] ?? 0;
  // Hamper is per-night, others are flat
  const addOnTotal = addOnValue === 45 ? addOnNightly * nights : addOnNightly;
  const subtotal = base + addOnTotal + CLEANING_FEE;
  const gst = Math.round(subtotal * 0.1 * 100) / 100;
  const grand = subtotal + gst;

  return {
    grandTotal: grand,
    grandTotalCents: Math.round(grand * 100),
    nights,
    season,
    nightly,
    breakdown: { base, addOnTotal, cleaning: CLEANING_FEE, gst, grand },
  };
}

module.exports = async function handler(req, res) {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    stayType,
    checkIn,
    checkOut,
    guests,
    addOnValue = 0,
    firstName,
    lastName,
    email,
    paymentMethodId,
  } = req.body;

  // ── Input validation ──────────────────────────────────────────────────────
  if (!stayType || !checkIn || !checkOut || !email || !paymentMethodId) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!['micro', 'big'].includes(stayType)) {
    return res.status(400).json({ error: 'Invalid stay type' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address' });
  }
  const maxGuests = stayType === 'big' ? 4 : 2;
  if (guests > maxGuests) {
    return res.status(400).json({ error: `Maximum ${maxGuests} guests for this stay` });
  }

  // ── Calculate total ───────────────────────────────────────────────────────
  let pricing;
  try {
    pricing = calculateTotal({ stayType, checkIn, checkOut, addOnValue });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const platformFee = Math.round(
    pricing.grandTotalCents * parseFloat(process.env.PLATFORM_FEE_PERCENT || 0.05)
  );

  // ── Create Stripe PaymentIntent with Connect split ────────────────────────
  // application_fee_amount  → goes to YOUR Stripe account (5%)
  // transfer_data.destination → goes to OWNER's connected account (95%)
  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: pricing.grandTotalCents,
      currency: 'aud',
      payment_method: paymentMethodId,
      confirm: true,
      return_url: `${process.env.APP_URL || 'http://localhost:3000'}/booking-confirmed`,
      automatic_payment_methods: { enabled: false },

      // ── Stripe Connect split ──────────────────────────────────────────────
      application_fee_amount: platformFee,
      transfer_data: {
        destination: process.env.OWNER_STRIPE_ACCOUNT_ID,
      },

      // ── Metadata (visible in both Stripe dashboards) ──────────────────────
      metadata: {
        guest_name: `${firstName} ${lastName}`,
        guest_email: email,
        stay_type: stayType,
        check_in: checkIn,
        check_out: checkOut,
        nights: pricing.nights,
        guests: guests,
        season: pricing.season,
        nightly_rate: pricing.nightly,
        platform_fee_aud: (platformFee / 100).toFixed(2),
        owner_payout_aud: ((pricing.grandTotalCents - platformFee) / 100).toFixed(2),
      },

      receipt_email: email,
    });

    // ── Success ───────────────────────────────────────────────────────────────
    if (paymentIntent.status === 'succeeded') {
      // Optional: send confirmation email via Resend
      await sendConfirmationEmail({
        to: email,
        name: firstName,
        stayType,
        checkIn,
        checkOut,
        nights: pricing.nights,
        total: pricing.grandTotal,
        ref: paymentIntent.id,
      });

      return res.status(200).json({
        success: true,
        paymentIntentId: paymentIntent.id,
        bookingRef: 'TVE-' + paymentIntent.id.slice(-6).toUpperCase(),
        total: pricing.grandTotal,
        platformFee: platformFee / 100,
        ownerPayout: (pricing.grandTotalCents - platformFee) / 100,
        breakdown: pricing.breakdown,
      });
    }

    // Requires additional action (3D Secure etc.)
    if (paymentIntent.status === 'requires_action') {
      return res.status(200).json({
        requiresAction: true,
        clientSecret: paymentIntent.client_secret,
      });
    }

    return res.status(400).json({ error: 'Payment was not completed. Please try again.' });

  } catch (err) {
    console.error('Stripe error:', err.message);

    // Return Stripe's user-facing error message
    if (err.type === 'StripeCardError') {
      return res.status(402).json({ error: err.message });
    }

    return res.status(500).json({ error: 'Payment processing failed. Please try again.' });
  }
};

// ─── Optional email confirmation via Resend ────────────────────────────────
async function sendConfirmationEmail({ to, name, stayType, checkIn, checkOut, nights, total, ref }) {
  if (!process.env.RESEND_API_KEY) return; // Skip if not configured

  const cabinName = stayType === 'big' ? 'The Big Cabin' : 'Micro Caravan';

  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'bookings@thevillageecostay.com.au',
        to,
        subject: `Booking confirmed — ${cabinName} · ${checkIn}`,
        html: `
          <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:40px 24px;color:#2c2016;">
            <h1 style="font-size:28px;font-weight:400;margin-bottom:8px;">You're booked, ${name}.</h1>
            <p style="color:#7a5535;margin-bottom:32px;">The Village Eco Stay · Byron Bay Hinterland</p>
            <table style="width:100%;border-collapse:collapse;font-size:15px;">
              <tr><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;color:#7a5535;">Stay</td><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;font-weight:500;">${cabinName}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;color:#7a5535;">Check-in</td><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;">${checkIn} from 2:00 PM</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;color:#7a5535;">Check-out</td><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;">${checkOut} by 10:00 AM</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;color:#7a5535;">Nights</td><td style="padding:10px 0;border-bottom:1px solid #e8d5b0;">${nights}</td></tr>
              <tr><td style="padding:10px 0;color:#7a5535;">Total paid</td><td style="padding:10px 0;font-weight:600;">AUD $${total.toFixed(2)}</td></tr>
            </table>
            <p style="margin-top:32px;font-size:13px;color:#b0a090;">Booking ref: ${ref}</p>
            <p style="font-size:13px;color:#b0a090;">Keycode and arrival directions will be sent 24 hours before check-in.</p>
            <hr style="border:none;border-top:1px solid #e8d5b0;margin:32px 0;">
            <p style="font-size:12px;color:#c8b89a;">The Village Eco Stay · Byron Bay, NSW 2481 · hello@thevillageecostay.com.au</p>
          </div>
        `,
      }),
    });
  } catch (err) {
    console.error('Email send failed:', err.message); // Non-fatal
  }
}
