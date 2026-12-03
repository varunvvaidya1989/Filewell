import type { Metadata } from "next";
import { CONTACT_EMAIL, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How HelpHai collects, uses, shares and protects personal data, including data from Google APIs.",
};
export const dynamic = "force-static";

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="3 December 2026">
      <p>
        HelpHai (&ldquo;HelpHai&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) lets agencies and businesses build AI assistants that answer their
        customers on a website chat widget and on WhatsApp, book appointments, keep records in Google Sheets and share store or payment
        links. This policy explains what personal data we handle at <a href="https://helphai.in">helphai.in</a>, why, who we share it with,
        and the choices you have. It is written to meet India&rsquo;s Digital Personal Data Protection Act, 2023 and the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>.
      </p>

      <h2>1. Who is responsible for your data</h2>
      <ul>
        <li>
          <strong>HelpHai account holders</strong> (agencies, businesses and the client logins they invite): we decide how your account
          data is used, so we are responsible for it.
        </li>
        <li>
          <strong>People who chat with an assistant</strong> (website visitors and WhatsApp users): the business that runs the assistant
          decides what it collects and why. We process those conversations on that business&rsquo;s behalf and on its instructions. To
          see, correct or delete what you shared with a business, contact that business; we will help them respond.
        </li>
      </ul>

      <h2>2. What we collect</h2>
      <h3>Account holders</h3>
      <ul>
        <li><strong>Account details:</strong> name, email address and a password (stored only as a salted bcrypt hash), or your Google account&rsquo;s name, email and account id if you sign in with Google.</li>
        <li><strong>Billing details:</strong> plan, billing cycle, subscription status, and the billing name and GSTIN you enter. Payments are handled by Razorpay; we never see or store your card or bank details.</li>
        <li><strong>What you put into HelpHai:</strong> assistant settings, branding, playbooks, business details, knowledge-base documents and web pages you add, team and client invitations.</li>
        <li><strong>Connected services:</strong> the access tokens and keys you give us for Google, WhatsApp, Shopify or Razorpay (encrypted, see section 8), and the settings for each.</li>
      </ul>
      <h3>People who chat with an assistant</h3>
      <ul>
        <li><strong>Conversations:</strong> the messages exchanged with the assistant, the time, and for WhatsApp, your WhatsApp number and profile name.</li>
        <li><strong>Details you choose to share:</strong> for example your name, phone number or email (saved as a lead for the business), appointment bookings, or details recorded in the business&rsquo;s Google Sheet.</li>
        <li><strong>On the widget:</strong> your browser&rsquo;s language, used to answer in your language.</li>
      </ul>
      <h3>Technical data</h3>
      <ul>
        <li>IP addresses are used briefly in memory to limit abuse (rate limiting) and appear in our hosting provider&rsquo;s server logs. We don&rsquo;t use advertising or analytics trackers.</li>
      </ul>

      <h2>3. How we use it</h2>
      <ul>
        <li>To provide the service: run the assistants, answer customers, book appointments, keep records and show the business its conversations, leads and bookings.</li>
        <li>To sign you in, keep your account secure and prevent abuse.</li>
        <li>To bill subscriptions and send service messages about your account (for example, a connection that needs attention).</li>
        <li>To provide support when you ask for it.</li>
        <li>To meet legal obligations.</li>
      </ul>
      <p>We do <strong>not</strong> sell personal data, use it for advertising, or use your or your customers&rsquo; content to train AI models.</p>

      <h2 id="google">4. Data from Google</h2>
      <p>HelpHai uses Google in three separate, optional ways. Each asks only for the access it needs, and you approve it on Google&rsquo;s own screen.</p>
      <h3>Sign in with Google</h3>
      <ul>
        <li><strong>Access:</strong> <code>openid</code>, <code>email</code>, <code>profile</code>.</li>
        <li><strong>What we receive and keep:</strong> your name, email address and Google account id.</li>
        <li><strong>Why:</strong> to create your HelpHai account and sign you in. We get no access to your Gmail, Drive, Calendar or contacts.</li>
      </ul>
      <h3>Google Calendar (appointment booking)</h3>
      <p>A business connects its own Google account to one assistant, from its dashboard or through a one-time link from its agency.</p>
      <ul>
        <li><strong>Access:</strong> list your calendars (<code>calendar.calendarlist.readonly</code>), check free and busy times (<code>calendar.freebusy</code>), and create, update and delete events (<code>calendar.events</code>).</li>
        <li><strong>How it&rsquo;s used:</strong> to let you choose which calendars belong to which staff member or room; to work out free times so the assistant only offers slots that are really free (the times are calculated by our code, not guessed by AI); to add, move or cancel booking events; and, only when you click &ldquo;Draft my setup&rdquo; in the booking settings, to read the times and titles of the last 8 weeks of events on the calendars you pick, so we can suggest your services and opening hours.</li>
        <li><strong>What we store:</strong> the encrypted access tokens, your Google email, the calendar ids you map, and the bookings made through HelpHai (with their event ids). We don&rsquo;t keep copies of your other calendar events.</li>
      </ul>
      <h3>Google Sheets (records)</h3>
      <ul>
        <li><strong>Access:</strong> <code>drive.file</code> only, which lets HelpHai open just the spreadsheets you pick in Google&rsquo;s file picker. We can&rsquo;t see any other file in your Drive.</li>
        <li><strong>How it&rsquo;s used:</strong> to read the column headings and rows of the sheet you chose, so the assistant can find, check, add or update records the way you set up (for example, look up an order or add a new enquiry).</li>
        <li><strong>What we store:</strong> the encrypted access tokens, your Google email, the spreadsheet id, your column settings, and a log of the rows HelpHai added or changed.</li>
      </ul>
      <h3>How Google user data is shared</h3>
      <ul>
        <li>
          <strong>With AI model providers, only to do the task you asked for:</strong> when the assistant answers a customer, the relevant
          free times or sheet rows are included in the request to the AI model; when you use &ldquo;Draft my setup&rdquo;, the event
          times and titles are sent to the AI model to write the suggestion. See section 5.
        </li>
        <li><strong>With our hosting provider</strong> (Fly.io), which stores the encrypted data.</li>
        <li>We do not share Google user data with anyone else, except if required by law, and we never sell it or use it for advertising.</li>
        <li>No person at HelpHai reads your Google data unless you ask us to for support, it is needed for security (such as investigating abuse), or the law requires it.</li>
      </ul>
      <p>
        <strong>
          HelpHai&rsquo;s use and transfer to any other app of information received from Google APIs will adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including
          the Limited Use requirements.
        </strong>{" "}
        We do not use Google user data to develop, improve or train generalised AI or machine-learning models.
      </p>
      <h3>Removing Google access</h3>
      <ul>
        <li>Disconnect a calendar or sheet in the assistant&rsquo;s settings. We delete the stored tokens straight away and ask Google to revoke them.</li>
        <li>You can also remove HelpHai at any time from your Google account at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</li>
        <li>Events HelpHai created stay in your calendar, and rows it wrote stay in your sheet, because they are yours; you can delete them in Google.</li>
        <li>To delete everything else we hold from Google, delete the assistant or ask us at {mail}.</li>
      </ul>

      <h2>5. AI processing</h2>
      <p>
        Assistants are powered by large language models. To write each reply, we send the conversation, the business&rsquo;s instructions and
        the relevant knowledge-base passages (and, for connected tools, the relevant calendar times, sheet rows, product or payment details)
        to an AI model through Vercel&rsquo;s AI Gateway. The gateway routes the request to a model provider such as Anthropic, OpenAI or
        Google. These providers process the data to return the reply. We also use AI to translate messages and to check replies stay on topic, and send knowledge-base text to an embedding model so the assistant can find the right passages.
      </p>

      <h2>6. Who we share data with</h2>
      <ul>
        <li><strong>Fly.io</strong> — hosting and storage (servers in Mumbai, India).</li>
        <li><strong>Vercel (AI Gateway) and AI model providers</strong> — to generate replies, as described above.</li>
        <li><strong>Razorpay</strong> — subscription payments; and, if a business connects its own Razorpay account, to create the payment links it approves.</li>
        <li><strong>Meta (WhatsApp Business Platform)</strong> — to send and receive WhatsApp messages for businesses that connect WhatsApp.</li>
        <li><strong>Google</strong> and <strong>Shopify</strong> — only when a business connects them, to do what is described above.</li>
        <li><strong>The business and its agency</strong> — conversations, leads and bookings are visible to the business that runs the assistant and the people it gives access to.</li>
        <li><strong>Authorities</strong> — if the law requires it.</li>
      </ul>
      <p>Some of these providers process data outside India. We use them only for the purposes above.</p>

      <h2>7. How long we keep data</h2>
      <ul>
        <li>Account and assistant data is kept while the account is active.</li>
        <li>Deleting an assistant deletes its documents, conversations, leads, bookings and connections.</li>
        <li>Google, WhatsApp, Shopify and Razorpay credentials are deleted as soon as you disconnect them.</li>
        <li>If you ask us to delete your account, we delete it and its assistants within 30 days, except billing records we must keep by law.</li>
      </ul>

      <h2>8. Security</h2>
      <ul>
        <li>All traffic uses HTTPS.</li>
        <li>Access tokens and API keys for connected services are encrypted at rest with AES-256-GCM, each bound to its own assistant.</li>
        <li>Passwords are stored only as salted bcrypt hashes.</li>
        <li>Access inside HelpHai is limited by role: each business and client login sees only the assistants it has been given.</li>
      </ul>
      <p>No system is perfectly secure. If a breach affects your personal data, we will tell you and the authorities as the law requires.</p>

      <h2>9. Your rights</h2>
      <p>
        Under India&rsquo;s Digital Personal Data Protection Act and similar laws, you can ask to access, correct, update or erase your
        personal data, withdraw consent, nominate someone to act for you, and raise a complaint. Account holders can change most data in the
        dashboard; for anything else, email {mail}. We reply within 30 days. If you chatted with a business&rsquo;s assistant, contact that
        business first; we will help them respond. If you are not satisfied with our reply, you can complain to the Data Protection Board of India.
      </p>

      <h2>10. Cookies and local storage</h2>
      <ul>
        <li><strong>Dashboard:</strong> one essential cookie keeps you signed in, and a short-lived one protects Google sign-in. No advertising or analytics cookies.</li>
        <li><strong>Chat widget:</strong> stores a random visitor id and a conversation id in your browser so the chat continues if you reload or come back, and remembers that you have seen the welcome bubble.</li>
      </ul>

      <h2>11. Children</h2>
      <p>HelpHai accounts are for businesses and people aged 18 or over. We don&rsquo;t knowingly collect data from children for our own purposes.</p>

      <h2>12. Changes</h2>
      <p>If we change this policy, we will update the date above and, for important changes, tell account holders before they take effect.</p>

      <h2>13. Contact and grievance officer</h2>
      <p>For privacy questions, requests or complaints, write to our grievance officer at {mail}.</p>
    </LegalPage>
  );
}
