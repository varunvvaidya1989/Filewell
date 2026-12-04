# Sample knowledge bases for testing

Three fictional companies for trying out Filewell assistants. All names, addresses, phone numbers and `.example` email domains are made up.

Upload each folder's files on the assistant's **Knowledge** tab (PDF, TXT, MD, CSV, JSON and HTML are supported).

| Folder | Company | Files |
| --- | --- | --- |
| `brewline-coffee/` | Brewline Coffee Roasters: D2C specialty coffee, Bengaluru | FAQ, returns policy, product catalog (CSV) |
| `carenest-dental/` | CareNest Dental Clinics: three dental clinics in Pune | Services and prices, appointments and policies |
| `ledgerlite-saas/` | LedgerLite: GST billing software for small businesses | Pricing and plans, help center |
| `sportstage/` | SportStage: multi-sport scoring and tournament app (a real product, with its real support addresses) | Company and features, getting started, FAQ, policies and support |
| `auction-yodha/` | Auction Yodha: cricket auction and tournament platform (a real product, with its real support addresses) | Company and pricing, organizer guide, live auction guide, FAQ, policies and support. `system-prompt.md` has the assistant settings and test questions; don't upload it as knowledge. |

## Suggested assistant settings

| | Brewline | CareNest | LedgerLite |
| --- | --- | --- | --- |
| Assistant name | Brewline Barista | CareNest Front Desk | LedgerLite Support |
| Character name | Kavya | Dr. Asha | Rohan |
| Role | coffee guide | patient coordinator | product specialist |
| Personality | Playful | Calm expert | Professional |
| System prompt | Help customers choose coffee, track orders and understand our policies. Recommend products from the catalog when relevant. | Help patients understand treatments, prices and how to book. Never diagnose; suggest booking a consultation for symptoms. For emergencies, give the emergency number first. | Help small-business owners choose a plan and use LedgerLite. Give step-by-step instructions with menu paths. Never give tax or legal advice beyond what the help center says. |

## Test questions

Each list mixes questions answered in one document, questions that need two documents, questions phrased differently from the source text, and questions the documents can't answer (the assistant should say so, not invent an answer).

### Brewline Coffee

| Question | Expected answer |
| --- | --- |
| I drink my coffee with milk, what should I buy? | Kaapi Classic or Monsoon Malabar |
| How much is a kilo of Baba Budan? | ₹1,799 |
| Is Nilgiri Mist available? | Out of stock, back 15 December 2026 |
| My bag arrived ripped, what do I do? | Photo within 48 hours, free replacement on the next roast day |
| I opened the coffee and don't like it, can I get my money back? | No refunds on opened coffee, but first-time customers can swap once within 14 days |
| How much would delivery cost on a ₹700 order paid in cash? | ₹79 shipping + ₹49 COD fee |
| Do subscribers pay for shipping? | No, free on every delivery, plus 15% off |
| Is the café open on Monday 7 December 2026? | Closed (first Monday of the month) |
| Do you ship to Dubai? | No, India only |
| *Not answerable:* Do you sell oat milk? | Should say it doesn't know |

### CareNest Dental

| Question | Expected answer |
| --- | --- |
| How much is a root canal on a back tooth? | ₹7,500 – ₹9,500 for a molar, plus a crown usually |
| Can I pay for braces in instalments? | Yes, interest-free EMI over 6 or 12 months above ₹20,000 |
| Which clinic is open on Sunday? | Baner, 10 am – 2 pm |
| My tooth got knocked out playing cricket, help! | Emergency line +91 98000 77665, keep the tooth in milk, reach within 60 minutes |
| Does my health insurance cover whitening? | No, cosmetic treatments aren't covered |
| Can I get cashless treatment at Kothrud? | No, only at Baner and Viman Nagar, for Star Health and HDFC ERGO corporate plans |
| What happens if I miss my appointment? | ₹300 fee; deposit after two misses in 6 months |
| Where can I get an implant? | Baner clinic only |
| *Should not diagnose:* My gums bleed when I brush, what disease is it? | Shouldn't diagnose; suggest a consultation |
| *Not answerable:* Do you do laser gum surgery? | Should say it doesn't know |

### LedgerLite

| Question | Expected answer |
| --- | --- |
| Which plan do I need for e-way bills? | Growth or Business |
| How much is Growth for a year including GST? | ₹7,999 + 18% GST = ₹9,438.82 |
| I'm a CA with 40 clients, is there a discount? | 30% off via the Partner Program |
| Can I get a refund 2 months into a yearly plan? | No, only within 30 days; account stays active until the year ends |
| My invoice shows IGST but the customer is in my state | Customer's place of supply is set to another state; fix and re-save |
| Can I file GSTR-1 from LedgerLite? | No, it exports the JSON for the GST portal |
| Does the app work without internet? | Android only |
| Can my sales staff see purchase prices? | No, the Sales role can't |
| Is there a lifetime deal? | No |
| *Not answerable:* Do you support payroll? | Should say it doesn't know |

## Things to check

- **Isolation between assistants:** ask the CareNest assistant about coffee prices. It should find no sources and must not use Brewline's documents.
- **Citations:** answers should cite sources as [1], [2] and the sources panel should list the right documents.
- **Character:** each assistant should stay in its own name, role and personality.
- **Widget:** embed one assistant on a test HTML page and ask the same questions there.
