# Gym ERP

Gym ERP is an existing React/Vite frontend with a Core PHP JSON API and a MySQL database. The application manages members, packages, membership renewals, payments, expenses, message templates, and reports.

## Requirements

- PHP 8.1 or later with `pdo_mysql` and `fileinfo` enabled
- MySQL 8 or compatible MariaDB
- Node.js 20.19+ and npm
- XAMPP is suitable for local development on Windows

## First-time setup

### 1. Configure MySQL

Start MySQL in XAMPP, then import `database/gym_erp_schema.sql` in phpMyAdmin. This creates the tables and the four editable message-template defaults. It does not create an administrator, package, member, or payment; add actual business data after logging in.

Create `backend\.env` from `backend\.env.example` and set values for your local database. The shared PHP environment loader reads this exact file from the `backend` directory (or uses variables provided by the PHP process); `.env.example` is only a template. Set `JWT_SECRET` to a unique random value:

```powershell
Copy-Item backend\.env.example backend\.env
php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
```

Set `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`, and `JWT_SECRET` in `backend\.env`. Do not commit this file.

Create the first administrator password hash:

```powershell
php backend\hash.php
```

Enter the password when prompted and copy the generated hash. In phpMyAdmin, insert an administrator using your real email and hash:

```sql
INSERT INTO admins (email, password)
VALUES ('your-admin-email@example.com', '<paste-generated-password-hash>');
```

The login credentials are not seeded or hardcoded; create the admin record explicitly as above.

### 2. Upgrade an existing database

Back up the database first, then run the idempotent PHP migrations from the repository root in this order:

```powershell
php database\migrations\20261212_gym_erp_workflows.php
php database\migrations\20261212_gym_erp_payment_tracking.php
php database\migrations\20261217_gym_erp_whatsapp_tracking.php
```

Local runs target only `gym_erp`. For the configured Hostinger database `u663442222_gymapi`, the existing scripts require the one-command confirmation `GYM_ERP_CONFIRM_DATABASE=u663442222_gymapi` and a database host resolving to localhost. Run the scripts through SSH/PHP CLI from the deployed project root, after taking and verifying a production backup:

```sh
GYM_ERP_CONFIRM_DATABASE=u663442222_gymapi php database/migrations/20261212_gym_erp_workflows.php
GYM_ERP_CONFIRM_DATABASE=u663442222_gymapi php database/migrations/20261212_gym_erp_payment_tracking.php
GYM_ERP_CONFIRM_DATABASE=u663442222_gymapi php database/migrations/20261217_gym_erp_whatsapp_tracking.php
```

The workflow migration creates missing renewal, expense, and message-template tables; adds missing columns/indexes/foreign keys; fills certain NULL/zero member fields; fills missing recorded-payment dates from each row's `created_at`; and inserts idempotently keyed legacy-balance payment rows from the member cash/online totals. The payment-tracking migration adds package/payment metadata columns and indexes, then backfills metadata on existing payment rows. Neither migration drops or truncates tables, resets IDs, or overwrites payment amounts, but both do write data as described. Review and approve those backfills before running; keep the backup until row counts and balances are verified. Each script records its migration name in `schema_migrations` only after completing its work.

The payment-tracking migration adds member/renewal package snapshots and payment purpose, split-payment grouping, total-amount, and due-date fields. Back up `gym_erp` before running it. It does not create payment transactions or change existing amounts/dates; existing rows receive descriptive metadata while retaining their actual dates (including unknown legacy dates).

The WhatsApp tracking migration adds `whatsapp_status` and `whatsapp_sent_at` to members and renewals. Existing rows start as Pending; an amount-due change clears the sent timestamp and resets the status.

### 3. Start the PHP API

From PowerShell:

```powershell
cd C:\xampp\htdocs\gym\backend
php -S localhost: router.php
```

Keep this terminal open. The API is available at `https://orienfitness.in:/api`.

### 4. Start the frontend

In another PowerShell terminal:

```powershell
cd C:\xampp\htdocs\gym\frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal (normally `https://orienfitness.in:4173`). The Vite development proxy sends `/api` and `/uploads` requests to the PHP server. For local development, set `VITE_API_BASE_URL=/api` in `frontend\.env`; leave the backend asset URL empty to use the local upload proxy. Restart Vite after changing environment values.

To create that local frontend file from the example, run `Copy-Item frontend\.env.example frontend\.env` from the repository root, then verify the API URL remains `/api`.

## Main workflows

- **Members:** Add/edit members, crop a selected or captured photo, set membership and payment dates, and inspect retained payment history. Choose a saved package or enter a manual package whose name and validity are saved with that member.
- **Packages:** Edit package name, price, and duration; saved package data populates member and renewal forms and can be overridden without changing the shared package.
- **Renewals:** Track upcoming, due-today, and overdue membership end dates separately from completed renewal history. Select or define package terms, collect split cash/online amounts, and edit dates/notes on the latest renewal without changing its payment record.
- **Payments:** Record payment purpose, actual payment date, cash/online split, and next due date. Each payment part is retained as a separate entry under one receipt group; collection writes are transactional and idempotent. View or print receipts and filter a member's full history. Legacy aggregate balances remain visibly undated.
- **Pending payments:** View total, paid, due, editable next due date, and payment status with date filters; open collection directly for a member.
- **Reports:** Use today, yesterday, week, month, previous month, or custom dates for member, renewal, dated collection, outstanding-payment, and expense totals; export CSV. Undated legacy balances are excluded from dated totals.
- **Settings:** Edit and save the four WhatsApp templates in the database. Supported placeholders include `{name}`, `{phone}`, `{amount}`, `{package}`, `{joining_date}`, `{start_date}`, `{end_date}`, and `{due_date}`.

## WhatsApp delivery

WhatsApp uses click-to-chat links with the saved database template. After member creation and renewal, the app opens WhatsApp with a prepared message; drafts can also be reopened from the member and renewal lists. The administrator must review and press **Send** in WhatsApp, then use **Mark as Sent** in the ERP to record that confirmation. This is a manual status, not delivery verification from WhatsApp.

Actual automatic delivery requires an official WhatsApp Business Platform/Cloud API integration, a verified business phone number, access token, phone-number ID, and approved templates for business-initiated messages. No API credentials are included in this repository; do not treat a prepared link as proof of delivery.

## Uploads and data handling

Member images are cropped in the browser, then saved as JPEG/PNG/WebP under `backend/uploads/members/` (maximum 5 MB). Configure the production web server to serve the backend `uploads` directory through the matching `VITE_BACKEND_ASSET_URL` root. Member deletion archives the member so payment and renewal history is retained. Back up the database and `backend/uploads/` directory regularly.

## Validation

Run the frontend production build from `frontend\`:

```powershell
npm run build
```

Check PHP syntax from the repository root:

```powershell
Get-ChildItem .\backend -Recurse -Filter *.php | ForEach-Object { php -l $_.FullName }
```
