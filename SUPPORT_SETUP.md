# Coffee support setup and operations

The approved `E:\Coffee-Experience` prototype is integrated at `/support/`. The original prototype is untouched. The active, existing Git checkout is `E:\Kunal-Builds-MusicSuite`; `E:\Kunal-Builds` retains the original workspace/media. No new GitHub repository, Vercel project or paid resource was created.

The public experience is safe to publish with payments disabled. Genuine Razorpay test transactions have **not** been run: merchant credentials and the durable database are intentionally left for the owner to configure later. No real-money transaction, capture or refund was initiated.

## Private configuration

Use `E:\Kunal-Builds-MusicSuite\.env.local` for the active local development server. Start from the **names/placeholders** in `.env.example`; preserve existing Groq and Upstash values. Never paste credentials into chat, commit them, or put them in browser scripts.

| Variable | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` | Matching `rzp_test_…` or `rzp_live_…` ID; returned only for a legitimate checkout order. |
| `RAZORPAY_KEY_SECRET` | Server-only API authentication and checkout signature verification. |
| `RAZORPAY_WEBHOOK_SECRET` | Separate, random webhook HMAC secret, at least 24 characters; use 32+ random bytes. |
| `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` | Optional previous webhook secret while delayed deliveries drain after rotation. |
| `SUPPORT_PAYMENTS_ENABLED` | `false` by default; controls creation of new orders. |
| `SUPPORT_PAYMENT_MODE` | `test` by default; must match the key prefix. |
| `SUPPORT_MIN_AMOUNT_INR` | Whole rupees, default `10`; cannot be below 10. |
| `SUPPORT_MAX_AMOUNT_INR` | Whole rupees, default `100000`; configurable up to 1000000, subject to merchant approval. |
| `SUPPORT_ALLOWED_ORIGIN` | Exact HTTPS website origin; production is `https://heyitskunal.vercel.app`. |
| `SUPPORT_MERCHANT_SCOPE` | Stable account namespace, e.g. `kunal-builds-support-v1`. Set before the first test and retain during API-key rotations. Never reuse for another merchant account. |
| `SUPPORT_DATABASE_URL` | Private Neon PostgreSQL connection string with `sslmode=require`. Prefer separate test/live database branches. |
| `SUPPORT_LIVE_APPROVED` | `false` until merchant/operator/category/site eligibility is confirmed. |
| `SUPPORT_TEST_VERIFIED` | `false` until genuine Razorpay test-mode end-to-end verification succeeds. |
| `SUPPORT_POLICIES_APPROVED` | `false` until the owner reviews and publishes complete merchant policies/identity. |
| `UPSTASH_REDIS_REST_URL` | Existing server-only Redis REST URL; retained for payment abuse limiting. |
| `UPSTASH_REDIS_REST_TOKEN` | Existing private Redis token. |
| `RATE_LIMIT_SECRET` | Existing private HMAC secret for hashing client IPs. |

Existing `GROQ_API_KEY`, `GROQ_MODEL`, `AI_ENABLED` and `KB_PUBLIC_URL` remain unchanged. The development server sets `SUPPORT_LOCAL_DEV=true` internally to allow its own loopback origin; do not put this flag in Vercel. Production builds reject local support mock/development flags. There is no production payment simulator or fake-success switch.

In the **existing** Vercel `heyitskunal` project, use Settings → Environment Variables. Configure Preview and Production independently. Use test credentials and an authorized preview origin for Preview; use the production origin and eventual live credentials only in Production. Redeploy after configuration changes. Do not modify billing or disable deployment protection globally.

The production environment refuses test-mode order creation even if an enable flag is accidentally set. Genuine test-mode checkout is available only on the intended local/preview environment. Signed reconciliation and recovery remain available for already-created records when new payments are disabled.

## Durable payment storage

Live Redis checks returned `PONG` and reported `noeviction`. Isolated concurrent tests confirmed atomic visitor/global quotas. [Upstash documents persistent storage](https://upstash.com/docs/redis/features/durability), but [cache eviction can delete durable keys](https://upstash.com/docs/redis/features/eviction). Administrative backup, redundancy and retention settings of this shared instance could not be verified with its data-plane token. This implementation therefore keeps Redis as the limiter and prepares a PostgreSQL ledger with uniqueness constraints, row locks and atomic event processing.

No database has been purchased or provisioned. The owner can configure an authorized existing Neon database/branch and its backup/recovery policy. The runtime uses the official [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver); PGlite is a development-only PostgreSQL engine used to test the actual schema and transactional functions.

After adding a private database URL, run from the Git checkout:

```powershell
node scripts/support-database.mjs --check
node scripts/support-database.mjs migrate
```

`--check` is offline. `migrate` applies the eight version-1 statements in one database transaction. Run it with an appropriate migration role. The runtime database role needs only the required table/sequence access and execution of the support functions; do not expose the database publicly or reuse its credentials in the browser. Preserve backups and use a documented restore process before enabling payments.

Tables contain expected INR paise, opaque reference, hashed recovery token, order/payment identifiers, status, processed event hashes, refund totals, timestamps, and optional bounded supporter details. There is **no automatic ledger expiry**. Recovery capabilities expire after seven days; that does not erase financial records. The owner must establish an appropriate record-retention policy before live activation. No PAN/card number, CVV, UPI PIN or banking password is stored.

## Genuine test-mode setup

1. In the authorized [Razorpay Dashboard](https://dashboard.razorpay.com/), select **Test Mode**. Generate keys under Account & Settings → API Keys using the [official key instructions](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/). Keep the secret private.
2. Configure the test keys, separate webhook secret, stable merchant scope, database URL and exact allowed origin. Apply the schema. Keep the live approval flags false.
3. Configure payment capture in the merchant dashboard. The application does not initiate manual capture. An `authorized` payment stays pending until Razorpay reports it captured. See the [official integration and capture checklist](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps).
4. In the same Test Mode, add a webhook pointing to the intended test deployment’s `/api/support/webhook/`. The production counterpart is `https://heyitskunal.vercel.app/api/support/webhook/` (retain the final slash). Enter the same webhook secret as the server configuration.
5. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed` and `payment.refunded` where offered by the account. The handler verifies the raw payload before parsing, deduplicates event IDs and fetches current provider state, so retries and out-of-order delivery cannot downgrade a completed payment. See [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/).
6. For a protected Vercel preview, use an authorized session and [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) for external webhook tests where needed. Keep bypass credentials private; do not disable protection globally. Configure the preview’s exact origin separately.
7. Set `SUPPORT_PAYMENTS_ENABLED=true` only for the intended **test** environment and redeploy. The page clearly labels test checkout and test acknowledgments. The official Checkout SDK loads only after payment initiation; it is absent on initial homepage/support loads.
8. Use only the current [official Razorpay test payment methods](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps). Test ₹99, ₹199, ₹499 and a valid custom amount; success, failure and cancellation; pending authorization; refresh/recovery; delayed/duplicate webhooks; and an owner-authorized test refund. Verify the enabled merchant methods, iframe/CSP behavior and mobile checkout on the actual deployment.
9. Confirm both **captured payment** and **paid order**, exact amount/currency/order relationship, durable ledger record and receipt data. Close the browser before a test capture notification and confirm that the webhook still records it. Verify the seven-day scoped recovery flow after returning/reloading.

The local UI tests intercept provider responses only inside Playwright and are explicitly marked mocked. They are not external Razorpay transactions and cannot satisfy the genuine test-mode launch gate.

## Endpoints and security behavior

| Endpoint | Method | Access |
| --- | --- | --- |
| `/api/support/config/` | GET | Public, nonsecret availability and limits; no-store. |
| `/api/support/create-order/` | POST | Exact origin, JSON schema/size checks, rate limit, scoped bearer recovery token and idempotency ID. |
| `/api/support/verify-payment/` | POST | Same protections, trusted order record, constant-time checkout HMAC and provider verification. |
| `/api/support/status/` | POST | Same protections; scoped token plus reference or original request ID. No arbitrary order lookup. |
| `/api/support/webhook/` | POST | Raw-body HMAC with separate secret; provider-side reconciliation; durable event deduplication. |

The browser generates a 256-bit recovery capability. Only its hash is stored server-side; the browser retains the pending capability locally for up to seven days for recovery. It is sent in an authorization header, never in a URL. Do not share it. Optional supporter name/message fields are supported by the API with limits of 60/240 characters; the approved page omits extra inputs to avoid clutter.

Creating an order first reserves a durable idempotency record. Double-clicks and retries return the same order. An ambiguous provider timeout is **never** resolved by automatically issuing another order POST. Status lookup, signed webhooks and the operator reconciliation command recover the existing provider order by its unique reference. The provider lookup is bounded; a high-volume merchant may need operator investigation for an older ambiguous result.

Only a server-confirmed captured payment can populate the receipt. Authorization alone does not qualify. Refunded/partially refunded states remain monotonic. Receipt amounts/references/timestamps come from the ledger and provider, not an unverified frontend amount. Test receipts say no real money was collected. Receipts are support acknowledgments, not tax invoices or donation certificates; their barcode is decorative. Receipt downloads contain only the acknowledgment fields.

Order creation is limited atomically to 6 requests per visitor and 40 globally per 10-minute window. Verification is limited to 12/120 per five minutes; status to 40/400 per minute. IPs are HMAC-hashed. Payment keys use a separate `kbsupport` namespace and never change assistant quotas. A Redis outage blocks new public payment requests; signed webhook reconciliation does not depend on a successful Redis command. All payment API responses are no-store and nonindexable. Logs contain only fixed safe event/error codes, never raw provider payloads or secrets.

CSP permits only the official Checkout script and Razorpay checkout/API frames/connections added for this integration. Payment collection is hosted by Razorpay. Existing script restrictions, private build isolation, origin checks, assistant secrets and media protections are retained. Validate the actual merchant’s complete Checkout flow before approving live use; no real gateway test is claimed while credentials are absent.

## Live activation gates

Before live use, the owner must confirm the authorized operator is an eligible adult/legal business, the merchant account is activated, the voluntary independent-development support category is approved, and `heyitskunal.vercel.app` is an approved merchant website. Do not assume that hosting eligibility establishes payment-merchant eligibility. Do not fabricate a legal identity, GSTIN, business registration or charitable status.

Review/publish the merchant identity, contact, privacy, terms, refund/cancellation policies, purpose and applicable record/tax obligations. The page supplies a truthful policy panel and the existing public contact email, but it does not invent missing merchant facts. Keep international acceptance disabled in the merchant account unless separately approved and legally permitted. No account ownership, KYC, bank details or billing changes are performed by this implementation.

Only after genuine test-mode verification and policy review:

1. Configure matching live keys, the live webhook secret, approved database/backup policy, stable scope and production origin in Vercel **Production**.
2. Set `SUPPORT_PAYMENT_MODE=live`, `SUPPORT_TEST_VERIFIED=true`, `SUPPORT_POLICIES_APPROVED=true`, `SUPPORT_LIVE_APPROVED=true` and `SUPPORT_PAYMENTS_ENABLED=true` deliberately.
3. Redeploy the existing project and verify availability and the merchant’s authorized release procedure. Live mode is rejected outside `VERCEL_ENV=production`. No real-money transaction should be initiated by the agent without a separate explicit instruction.

## Disable, reconcile and refund operations

To stop new payments, set `SUPPORT_PAYMENTS_ENABLED=false` in Vercel Production and redeploy. Leave credentials, the database and webhook active so payments already in flight can still reconcile. Environment changes take effect on a new deployment; the owner can also suspend acceptance in the Razorpay dashboard if an immediate provider-side stop is required.

Operator reconciliation uses private server credentials and never initiates an order, capture or refund:

```powershell
node scripts/support-database.mjs reconcile --reference KB-<24-hex-reference>
node scripts/support-database.mjs reconcile
```

The second form processes at most 25 pending records per invocation. For unattended reconciliation, the owner can arrange an approved scheduler later; no paid scheduler or Vercel cron was provisioned. Signed webhooks already reconcile captures even when a visitor never returns.

For a refund request, locate the verified captured payment, check its current provider/ledger state, obtain the owner’s authorization, and process an approved refund in the authorized Razorpay dashboard to the original payment method. Do not create a refund from an untrusted browser message. Webhooks or the reconciliation command update the ledger and recovery receipt from the provider’s verified refund total. There is no public refund endpoint.

For key rotation, retain the stable merchant scope. Keep `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` while old webhook retries are outstanding, then remove it. A checkout callback signed with an old API secret can recover through the scoped status endpoint using the current account credentials. Do not delete ledger records when disabling or rotating keys.

## Local checks and design provenance

```powershell
npm ci
npm run test:support
npm run test:ai
npm run test:music
npm run test:build
$env:KB_PUBLIC_URL='https://heyitskunal.vercel.app'
npm run build
npm run dev
```

Build output stays isolated in ignored `public/`. Support assets and module load only for the support route; the small launcher is the only additional homepage artwork. Native music continues during internal support navigation, and canvas transform/focus are restored on return. The support page reuses its own approved styles inside a shadow root, preventing global stylesheet collisions. Direct `/support/` visits render the same content. The native receipt dialog hides its scrollbar while retaining wheel, touch, keyboard scrolling and focus behavior.

Use Node.js 24, pinned to match the existing Vercel project and tested local runtime. Five explicit support API entry points share the same secure handler; the project now has six small functions including the existing assistant. This avoids relying on framework-specific dynamic API routing in the static project. No hosting-plan purchase is required by this function count.

Artwork/typography use the approved prototype. Hero artwork is delivered as responsive 800/1280 AVIF with WebP fallback. The 1,800-circle distress SVG is exported as a static lossless 4× WebP pattern, preserving the same grain without repeated vector paint cost. Local fonts retain the approved glyph shapes; the clock/header font is subset to the characters used by that interface. Original prototype files are retained.

The new launcher was generated with the **built-in imagegen** tool and saved as `assets/support/coffee-launcher.webp` (transparent, 210px, about 14 KB). Final generation prompt:

> A single transparent-background premium 3D coffee cup launcher icon for Kunal Builds’ vintage CRT portfolio, displayed at 64 pixels. Vintage cream ceramic cup filled with rich dark coffee, warm brown rim, compact matching saucer, subtle crimson reflected lighting, realistic ceramic material and gentle wear, cinematic product-render quality. Three-quarter view slightly above the cup, centered recognizable silhouette. No words, letters, KB logo, text, watermark, badges, rectangular background, floating beans, extra props or heavy steam.

Screenshots, actual security/Redis results, mocked UI tests and Lighthouse reports are saved under `E:\Kunal-Builds-Tools\reports\coffee-support-20261203`. Do not interpret mocked test receipts as real external transactions.
