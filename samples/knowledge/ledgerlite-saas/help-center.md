# LedgerLite Help Center — Getting Started and Troubleshooting

## Getting started

### 1. Set up your business
Go to **Settings → Business profile** and enter your legal name, GSTIN, state, address and logo. LedgerLite fetches your registered name and address automatically when you enter a valid GSTIN. Your state decides whether invoices show CGST + SGST (same state) or IGST (different state).

### 2. Add items and customers
- Add items one by one under **Items → New item**, or import them from Excel using the template under **Items → Import**. Each item needs an HSN or SAC code and a GST rate (0%, 5%, 12%, 18% or 28%).
- Import customers from Excel or Tally under **Customers → Import**.

### 3. Create your first invoice
Go to **Sales → New invoice**, pick a customer, add items and click **Save and share**. You can send the invoice as a PDF on WhatsApp or email, with a UPI QR code so the customer can pay instantly.

### 4. Invite your team
Under **Settings → Users**, invite team members by email and give them a role: **Admin** (everything), **Accountant** (all books, no settings) or **Sales** (create invoices and quotes only, cannot see purchase prices or reports).

## Common questions

**How do I generate an e-way bill?**
E-way bills are available on Growth and Business plans. Connect your e-way bill portal login once under **Settings → GST integrations**. Then open an invoice worth more than ₹50,000 and click **Generate e-way bill**. Enter the vehicle number and transporter ID. The e-way bill number is added to the invoice automatically.

**How do I enable e-invoicing?**
E-invoicing is required if your annual turnover is above ₹5 crore. On Growth and Business plans, go to **Settings → GST integrations → E-invoicing**, enter your IRP API credentials, and every B2B invoice will get an IRN and QR code when saved.

**Can I edit an invoice after sending it?**
Yes, until it is included in a filed GSTR-1. After that, issue a credit note or debit note instead. Edits are recorded in the invoice's audit history.

**Can I file GST returns directly from LedgerLite?**
No. LedgerLite prepares GSTR-1 and GSTR-3B reports and exports the JSON file in the format the GST portal accepts. You or your CA upload it on the GST portal.

**Does LedgerLite work offline?**
The Android app can create invoices offline and syncs when you are back online. The web app and iOS app need an internet connection.

**Can I import data from Tally?**
Yes. Export masters and vouchers from Tally as XML, then upload them under **Settings → Import from Tally**. Imports of up to 2 years of data usually finish within 30 minutes. Growth and Business plans can also export back to Tally.

## Troubleshooting

**"GSTIN is invalid" when adding a customer**
Check that the GSTIN has 15 characters, with your customer's state code as the first two digits. If the GST portal is down, LedgerLite cannot verify it; you can save the customer and verify later.

**Invoice PDF shows the wrong tax type (IGST instead of CGST + SGST)**
The customer's place of supply is set to a different state. Edit the customer, correct the state, then re-save the invoice.

**WhatsApp invoice sharing doesn't open**
Make sure WhatsApp or WhatsApp Business is installed on the phone, and that the customer's number includes the country code (+91).

**Bank reconciliation isn't matching transactions**
Upload the bank statement as CSV or Excel (PDF statements are not supported). Matching works best when the invoice number or customer name appears in the transaction narration.

**I forgot my password**
Click **Forgot password** on the login page; a reset link is sent to your email and is valid for 30 minutes. If you no longer have access to that email, the account admin can change it, or contact support with your GSTIN.

## Data and security

- Data is stored in India (AWS Mumbai region) and encrypted at rest and in transit.
- Daily backups are kept for 30 days.
- Two-factor authentication (OTP by SMS or authenticator app) can be enforced for all users on Business plans.
- You can export all your data (Excel and Tally XML) at any time from **Settings → Export**.

## Contact support

- Email: support@ledgerlite.example (all plans, reply within 1 working day)
- Live chat in the app: Growth and Business plans, 9 am – 9 pm, Monday to Saturday
- Phone: +91 22 6000 3344, Business plan only, 9 am – 7 pm, Monday to Friday
- Status page: status.ledgerlite.example
