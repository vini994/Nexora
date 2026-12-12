# Phase 27 provider setup

Use a local workspace you own. Set backend configuration in the root `.env` or the API and worker secret store. Set only public API and realtime origins in `apps/web/.env.local`. Use the same local hostname across the browser and the API so the session survives provider redirects.

## GitHub and Google Calendar

1. Configure `CORS_ORIGIN=http://localhost:5173` and `OAUTH_REDIRECT_URIS=http://localhost:5173/settings/integrations` for a local run. For deployed environments, register the exact HTTPS frontend URL ending in `/settings/integrations` with each provider. Set `INTEGRATION_ENCRYPTION_KEY` to a private 32-byte hex key or configure the existing versioned keyring. Use the same integration key configuration in API and worker. Generate a key locally with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and store it privately.
2. In GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. Use the frontend origin as the homepage and the exact URL above as the authorization callback. Set `OAUTH_GITHUB_CLIENT_ID` and `OAUTH_GITHUB_CLIENT_SECRET`. The existing provider requests `repo`, `read:user` and `admin:repo_hook`. Use a test account and repository that you control. [GitHub OAuth app setup](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)
3. In Google Cloud, enable **Google Calendar API**. Configure **Google Auth Platform → Branding, Audience and Data Access**. Add your test account if the app is in Testing. Create **Clients → Web application**, register the exact authorized redirect URI and set `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET`. The provider uses `calendar.readonly`, `calendar.events` and `userinfo.email` under `https://www.googleapis.com/auth/`. [Google web server OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server) [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth)
4. Restart API and worker. In an entitled workspace, open **Settings → Integrations**, connect your test account, and select **Sync now**. Verify the server-reported status and count. Reconnect can be used after a failed or revoked authorization. For optional inbound webhooks use the existing provider-specific secrets and signed webhook routes at `/v1/integrations/{provider}/webhooks`. Manual synchronization does not require webhook registration.

## Stripe sandbox

1. With the API and worker running in a non-production environment, create recurring prices in a Stripe sandbox for PRO and ENTERPRISE and configure the sandbox customer portal, including the prices you want to allow customers to switch between. Set `BILLING_PROVIDER=stripe`, `STRIPE_TEST_SECRET_KEY` to the sandbox `sk_test_…` secret, `STRIPE_PRO_PRICE_ID` and `STRIPE_ENTERPRISE_PRICE_ID` to the recurring `price_…` IDs, and `BILLING_RETURN_URL=http://localhost:5173/settings/billing`. Plan features and quota overrides use the existing `BILLING_PLANS` configuration. [Stripe sandbox keys](https://docs.stripe.com/keys) [Stripe customer portal configuration](https://docs.stripe.com/customer-management/integrate-customer-portal)
2. Use the Stripe CLI with your sandbox account and run the command below. Set `STRIPE_WEBHOOK_SECRET` to the listener's `whsec_…` value. Restart the API and worker. An HTTPS sandbox deployment uses its own webhook destination and signing secret. [Stripe local webhook listener](https://docs.stripe.com/webhooks#local-listener)

   ```powershell
   stripe login
   stripe listen --events customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.paid,invoice.payment_failed,checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to http://localhost:3000/v1/billing/webhooks/stripe
   ```

3. In **Settings → Billing**, use **Open test checkout** with a Stripe test card. After returning, reload the subscription or select **Refresh billing status** once the verified webhook and reconciliation job finish. Use **Open billing portal** for an existing billing customer. The UI shows the effective server plan and invoice metadata. [Stripe testing cards](https://docs.stripe.com/testing)

For credential-free development, set `BILLING_PROVIDER=local` and use the simulator documented in [Phase 18](phase-18.md). Hosted checkout sessions use the server key. No Stripe.js setup or browser Stripe key is required.

## Email and AI

- For external invitation and account email, set `IDENTITY_EMAIL_API_KEY` and `IDENTITY_EMAIL_FROM` to your Resend API key and verified sender. Set `EMAIL_PROVIDER=resend` on the worker to send asynchronous notification email through the same verified sender. The worker uses durable delivery records and provider idempotency keys. Development and test default to the in-memory provider for notifications. Inbox, preferences and previews work locally without external email. Resend keeps idempotency keys for 24 hours. Reconcile older ambiguous sends with the provider before replay. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)
- AI usage and budgets render existing metering. For paid generation use the configured `LLM_PROVIDER`, provider key, `AI_MODEL_RATES` and workspace entitlements from [Phase 26](phase-26.md). Invite acceptance, checkout and provider consent require the corresponding user actions.
