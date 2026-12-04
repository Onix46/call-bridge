# License service — development only
PHP 8.2+, PDO MySQL, Sodium, MySQL/InnoDB. Web root public/ only. HTTPS required. Configure CB_DB_DSN, CB_DB_USER, CB_DB_PASSWORD, CB_SIGNING_KEY (base64 Ed25519 secret key). Generate keys outside repository; public key distributed separately. No real keys or credentials in Git.
POST /v1/lease: Bearer random installation credential; body {"seat":"random UUID v4"}. No other fields permitted. The transaction locks the account subscription before counting leases across installations. Default lease duration 1 hour, capped by paid expiry; provisional, not a commercial decision. Existing leases cannot be instantly revoked offline; lowering quota blocks renewals until enough leases expire. Local verification validates signature, seat, installation and time. Not yet wired to delivery or renewal. A copied installation credential is a risk; activation, rotation, seat identity binding and secure local storage remain to be implemented. Account registration, provisioning, rate limits, payment provider, database integration/concurrency tests and production deployment pending. Never send phone numbers, contacts, device labels or CRM data. No request body or Authorization logging. No billing assumptions or real payments.

## 0.8.0 activation
For a pre-created account issue a ten-minute single-use code using bin/issue-code.php ACCOUNT_UUID. POST /v1/activate with only {"code":"..."} over HTTPS returns installation and token. For development manually store those values together with trusted publicKey (PEM) and endpoint (HTTPS /v1/lease) in license-config.json in local data directory. Do not commit this file. The gateway renews online permits every minute while connected; no persistent cache yet. A server denial invalidates the local permit; network errors preserve a valid in-memory permit until expiry. Only loopback development can run without configuration. Production key pinning, activation UI, secure storage, rate limiting and deployment remain pending.

## 0.9.0 web portal
Apache document root licensing/public; rewrite all non-file requests to index.php, block direct site.php or use its own HTTPS enforcement. Configure equivalent routing in nginx. Keep secrets outside web root. Registration is disabled unless CB_OPEN_REGISTRATION=1; only enable in a restricted development environment until email verification, recovery, rate limiting, legal terms and privacy notice are implemented. New accounts have zero places and no automatic trial. No production payments or public launch. PHP lint is added to CI, not yet confirmed.

## 0.10.0 owner portal
For existing DB apply migrations/001_owner_admin.sql; fresh DB uses schema.sql. Grant owner only to a controlled pre-created account through CLI bin/grant-owner.php ACCOUNT_UUID. Set CB_OWNER_ENABLED=1 only in restricted test deployment; /owner checks the role per request. Admin changes access manually, not payment status. Tariff values are stored in kopecks and trial settings are not yet applied. Audit tracks subscription and tariff changes. Keep /owner behind additional network access control until MFA, rate limiting and tests are ready. No customer call data in this module.

## 0.11.0 security
Apply migrations/002_account_security.sql on existing DB. CB_MAIL_ENABLED=1, CB_PUBLIC_ORIGIN (exact HTTPS origin), CB_MAIL_FROM and configured PHP mail transport required. No mail is sent until enabled. Confirm owner email before using /owner. Password reset revokes web sessions, not installation tokens. Rate limits use REMOTE_ADDR (configure trusted reverse proxy at server level, never trust arbitrary forwarded headers). Schedule periodic cleanup of old rate-limit buckets and expired tokens. Keep public registration closed and owner portal network restricted until MFA, delivery and database tests pass. No production email or deployment performed.

## 0.12.0 owner MFA and trial
Apply migration 003 on existing DB. Set CB_MFA_KEY to a securely generated base64 32-byte key outside Git. Run bin/enroll-owner-mfa.php ACCOUNT_UUID on a private operator terminal; enter the resulting secret manually in an authenticator. Re-enrollment revokes existing web sessions. Owner actions require TOTP within 15 minutes. Keep network restrictions in place. Trial is disabled unless CB_TRIAL_ENABLED=1 and tariff has nonzero trial days and seats; first verified account dashboard visit grants access once per account, only if never provisioned (zero limit and expiry). Multiple accounts can still abuse trial; abuse controls and legal terms need review. No payment is recorded. No real deployment performed.

## 0.13.0 billing test only
Apply migration 004 on existing DB. Enable CB_BILLING_TEST_ENABLED=1 only on an isolated test database, never production. Verified account can create an order at /account/billing using configured price. Confirmation is CLI only: bin/confirm-test-payment.php ORDER_ID EVENT_ID PAYMENT_ID AMOUNT_KOPECKS. No public webhook or provider credentials. Amount/currency and subscription snapshot checked transactionally; repeated confirmation does not extend again. Late or changed subscription goes to review; extra payment IDs require manual reconciliation. Provisional 30-day periods; active seat count changes are intentionally blocked until a proration policy is approved. Test grants affect subscriptions on the test database only. Never enable this flag on a production database. Refunds, payment provider, receipts and admin financial reconciliation pending.

## 0.14.0 test upgrades
periods=0 purchases the difference between current and requested total seats for remaining subscription seconds at current tariff, rounded up to kopeck. Existing expiry unchanged; quote frozen for at most 30 minutes and never past subscription expiry. Active decreases not supported. Policy provisional and test-only. Owner shows recent orders and event counts, not actual revenue. No schema migration required.

## Import a complete pilot release

From the source checkout, prepare the three archives and their SHA-256 records:

```bash
php scripts/prepare-pilot-release.php "$SOURCE_SHA" CallBridge-Setup-0.57.0-x64.exe app-debug.apk widget.zip "$AAPT" ./pilot-candidate
```

`AAPT` is the path to the executable from Android SDK Build Tools. The command checks the checkout SHA, the Windows installer filename, product name and version embedded in its resources, the Android application ID and version, and every file in the widget ZIP. The new directory contains three import-ready ZIPs and `candidate.json` for review. Use the original build outputs from the specified commit.

Verify the Windows, Android and widget packages from one commit and approve the SHA-256 and size of each ZIP in `PilotArtifacts.php`. From the deployment checkout, an operator with access to the private package directory can run:

```bash
php licensing/bin/import-pilot-release.php "$APPROVED_SHA" "$CB_PILOT_PACKAGES_DIR" windows.zip android.zip widget.zip
```

The command accepts an approved Windows archive containing one `CallBridge-Setup-<version>-x64.exe`, an approved Android archive containing one `app-debug.apk` and the approved widget ZIP. The three approvals must identify the supplied commit. The installer filenames served by the site stay the same. The catalog changes in one operation after all files have been verified and staged. For a single pilot archive, the owner can still use the existing upload page.

