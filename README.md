# CSV Billing App — Render Deploy Edition

This version is prepared for deployment on Render. It reads a CSV exported from Apple Numbers, creates invoices from the visit date columns, sends invoice emails through Resend, and takes card payments through Stripe Checkout.

## What your CSV should contain

Required columns:
- `Item price`
- `Client name`
- `Client email`
- `Client address`
- one or more `Visit Date` columns

Optional columns:
- `Service`
- `Service name`

Rules:
- any visit cell containing `Skip` is ignored
- every populated visit date becomes a line item
- the row's `Item price` is used for each visit date on that row

## Files added for Render

- `render.yaml` — one-click Render blueprint
- `.env.example` — environment variable template
- `.gitignore` — keeps secrets and dependencies out of git

## Local test

```bash
npm install
cp .env.example .env
npm start
```

Open `http://localhost:3000`.

## Render deployment

### 1) Put the code in GitHub

Create a new GitHub repo and upload this folder.

### 2) Prepare your third-party services

#### Stripe
- Create or use an existing Stripe account.
- Copy your **Secret key**.
- For testing, use a `sk_test_...` key first.
- Later, switch to your live key for production.

#### Resend
- Create a Resend account.
- Verify the domain you want to send from.
- Create an API key.
- Pick a sender address such as `Billing <billing@yourdomain.com>`.

### 3) Deploy on Render

Option A: Blueprint deploy
1. In Render, click **New +** → **Blueprint**.
2. Connect your GitHub repo.
3. Render will detect `render.yaml`.
4. Continue and create the service.

Option B: Manual web service
1. In Render, click **New +** → **Web Service**.
2. Connect your GitHub repo.
3. Use these settings:
   - Runtime: `Node`
   - Build command: `npm install`
   - Start command: `npm start`
   - Health check path: `/api/health`

### 4) Add environment variables in Render

Set these values in the Render dashboard:

- `STRIPE_SECRET_KEY`
- `RESEND_API_KEY`
- `FROM_EMAIL`
- `REPLY_TO_EMAIL`
- `BUSINESS_NAME`
- `APP_BASE_URL`

Example:

```text
APP_BASE_URL=https://your-app-name.onrender.com
FROM_EMAIL=Billing <billing@yourdomain.com>
REPLY_TO_EMAIL=support@yourdomain.com
BUSINESS_NAME=Your Business Name
```

### 5) Redeploy after saving env vars

After environment variables are saved, trigger a deploy if Render does not do it automatically.

### 6) Test end-to-end

1. Open your Render URL.
2. Upload a CSV exported from Numbers.
3. Generate invoices.
4. Use a test customer email first.
5. Click **Email Invoice**.
6. Open the email and confirm the Stripe Checkout button works.

## Recommended first test values

- Stripe: use test mode first
- Resend: send to an email you control
- Tax rate: 0 for the very first test
- CSV: start with one customer row only

## Going live checklist

- Replace Stripe test key with live key
- Use a verified domain in Resend
- Confirm `FROM_EMAIL` matches the verified domain
- Set `APP_BASE_URL` to your Render URL or custom domain
- Send yourself a live invoice and complete a real payment test

## Notes about the integrations

Render supports Node web services with custom build/start commands, Git-based deployments, and Blueprint configuration through a `render.yaml` file. Its docs also document health checks for web services and automatic deploys from Git. citeturn619531search0turn619531search3turn619531search9turn619531search12

Stripe Checkout uses server-created Checkout Sessions for one-time payments, and Stripe recommends creating a new session each time a customer attempts to pay. The session create API supports line items, `mode: payment`, and success/cancel redirect URLs. citeturn619531search1turn619531search4turn619531search7turn619531search10

Resend's Node docs require an API key, and their email docs state that you need a verified sending domain for production email delivery from your own address. citeturn619531search2turn619531search8turn619531search11

## Important note

This project is deployment-ready, but it still needs your own Stripe and Resend accounts, keys, and verified sending domain before it can send real invoices and collect live payments.
