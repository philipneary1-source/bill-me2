const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');
const Stripe = require('stripe');
const { Resend } = require('resend');

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;
const appBaseUrl = process.env.APP_BASE_URL || `http://localhost:${port}`;

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function cents(amount) {
  return Math.round(Number(amount || 0) * 100);
}

function formatMoney(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(Number(amount || 0));
}

function sanitizeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildInvoiceEmailHtml(invoice, checkoutUrl) {
  const rows = invoice.lineItems
    .map(
      (item) => `
        <tr>
          <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${sanitizeText(item.serviceDate)}</td>
          <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${sanitizeText(item.description)}</td>
          <td style="padding:10px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatMoney(item.amount, invoice.currency)}</td>
        </tr>`
    )
    .join('');

  return `
  <div style="font-family:Arial,sans-serif;max-width:720px;margin:0 auto;color:#111827;">
    <h1 style="margin-bottom:6px;">Invoice ${sanitizeText(invoice.invoiceNumber)}</h1>
    <p style="margin-top:0;color:#4b5563;">Hello ${sanitizeText(invoice.clientName)},</p>
    <p>Please review your invoice below. Use the button to pay securely by credit card.</p>

    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:16px;margin:20px 0;">
      <p style="margin:0 0 8px;"><strong>Billed To:</strong> ${sanitizeText(invoice.clientName)}</p>
      <p style="margin:0 0 8px;"><strong>Email:</strong> ${sanitizeText(invoice.clientEmail)}</p>
      <p style="margin:0;"><strong>Address:</strong> ${sanitizeText(invoice.clientAddress || 'Not provided')}</p>
    </div>

    <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <thead>
        <tr style="background:#f3f4f6;">
          <th style="padding:10px;text-align:left;">Service Date</th>
          <th style="padding:10px;text-align:left;">Service</th>
          <th style="padding:10px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div style="margin-top:20px;">
      <p style="margin:6px 0;"><strong>Subtotal:</strong> ${formatMoney(invoice.subtotal, invoice.currency)}</p>
      <p style="margin:6px 0;"><strong>Tax:</strong> ${formatMoney(invoice.taxAmount, invoice.currency)}</p>
      <p style="margin:6px 0;font-size:18px;"><strong>Total:</strong> ${formatMoney(invoice.total, invoice.currency)}</p>
    </div>

    <p style="margin:24px 0;">
      <a href="${checkoutUrl}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:14px 20px;border-radius:10px;font-weight:700;">Pay Invoice</a>
    </p>

    <p style="color:#6b7280;font-size:14px;">If the button does not work, copy and paste this link into your browser:<br>${sanitizeText(checkoutUrl)}</p>
  </div>`;
}

function buildCheckoutLineItems(invoice) {
  return invoice.lineItems.map((item) => ({
    price_data: {
      currency: (invoice.currency || 'USD').toLowerCase(),
      product_data: {
        name: item.description || 'Service Visit',
        description: `Service date: ${item.serviceDate}`,
      },
      unit_amount: cents(item.amount),
    },
    quantity: 1,
  }));
}

function validateInvoice(invoice) {
  if (!invoice || typeof invoice !== 'object') throw new Error('Invoice payload is required.');
  if (!invoice.clientEmail) throw new Error('Client email is required.');
  if (!Array.isArray(invoice.lineItems) || invoice.lineItems.length === 0) {
    throw new Error('At least one line item is required.');
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/create-checkout-session', async (req, res) => {
  try {
    validateInvoice(req.body.invoice);
    const stripe = new Stripe(requireEnv('STRIPE_SECRET_KEY'));
    const invoice = req.body.invoice;

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: invoice.clientEmail,
      client_reference_id: invoice.invoiceNumber,
      success_url: `${appBaseUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appBaseUrl}/?cancelled=1`,
      line_items: buildCheckoutLineItems(invoice),
      metadata: {
        invoiceNumber: String(invoice.invoiceNumber || ''),
        clientName: String(invoice.clientName || ''),
        clientEmail: String(invoice.clientEmail || ''),
      },
    });

    if (invoice.taxAmount && Number(invoice.taxAmount) > 0) {
      // Tax is already reflected in invoice.total, but Stripe line items above charge only the line items.
      // To keep Stripe total aligned with the invoice total, add tax as a separate line item when present.
      // Recreate session with tax included if needed.
      await stripe.checkout.sessions.expire(session.id).catch(() => {});
      const sessionWithTax = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: invoice.clientEmail,
        client_reference_id: invoice.invoiceNumber,
        success_url: `${appBaseUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appBaseUrl}/?cancelled=1`,
        line_items: [
          ...buildCheckoutLineItems(invoice),
          {
            price_data: {
              currency: (invoice.currency || 'USD').toLowerCase(),
              product_data: { name: 'Tax' },
              unit_amount: cents(invoice.taxAmount),
            },
            quantity: 1,
          },
        ],
        metadata: {
          invoiceNumber: String(invoice.invoiceNumber || ''),
          clientName: String(invoice.clientName || ''),
          clientEmail: String(invoice.clientEmail || ''),
        },
      });

      return res.json({ url: sessionWithTax.url, id: sessionWithTax.id });
    }

    res.json({ url: session.url, id: session.id });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Unable to create Stripe Checkout session.' });
  }
});

app.post('/api/send-invoice', async (req, res) => {
  try {
    validateInvoice(req.body.invoice);

    const stripe = new Stripe(requireEnv('STRIPE_SECRET_KEY'));
    const resend = new Resend(requireEnv('RESEND_API_KEY'));
    const fromEmail = requireEnv('FROM_EMAIL');
    const invoice = req.body.invoice;

    const lineItems = [...buildCheckoutLineItems(invoice)];
    if (invoice.taxAmount && Number(invoice.taxAmount) > 0) {
      lineItems.push({
        price_data: {
          currency: (invoice.currency || 'USD').toLowerCase(),
          product_data: { name: 'Tax' },
          unit_amount: cents(invoice.taxAmount),
        },
        quantity: 1,
      });
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: invoice.clientEmail,
      client_reference_id: invoice.invoiceNumber,
      success_url: `${appBaseUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appBaseUrl}/?cancelled=1`,
      line_items: lineItems,
      metadata: {
        invoiceNumber: String(invoice.invoiceNumber || ''),
        clientName: String(invoice.clientName || ''),
        clientEmail: String(invoice.clientEmail || ''),
      },
    });

    const emailResult = await resend.emails.send({
      from: fromEmail,
      to: [invoice.clientEmail],
      subject: `Invoice ${invoice.invoiceNumber} from ${process.env.BUSINESS_NAME || 'Your Business'}`,
      html: buildInvoiceEmailHtml(invoice, session.url),
      reply_to: process.env.REPLY_TO_EMAIL || undefined,
    });

    res.json({
      success: true,
      checkoutUrl: session.url,
      emailId: emailResult.data?.id || null,
      sessionId: session.id,
    });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Unable to email invoice.' });
  }
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  console.log(`Billing app running on ${appBaseUrl}`);
});
