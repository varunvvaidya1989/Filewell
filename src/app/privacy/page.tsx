import type { Metadata } from "next";
import { CONTACT_EMAIL, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How HelpHai collects, uses, shares and protects personal data, including Google user data received through Google APIs.",
};
export const dynamic = "force-static";

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="4 December 2026">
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
        <li><strong>Account details:</strong> name, email address and a password (stored only as a salted bcrypt hash), or your Google account&rsquo;s name, email and account id if you sign in with Google. Also the mobile number and job title you add, and whether you want product updates on WhatsApp (off unless you turn it on).</li>
        <li><strong>Business details:</strong> whether you work as a freelancer, an agency or a registered company, the type of company, its name and website, your team size and roughly how many clients you serve, and how you heard about us. All optional except your mobile number and business type.</li>
        <li><strong>Billing details:</strong> plan, billing cycle, subscription status, and the legal name, GSTIN and billing address you enter for GST invoices. Payments are handled by Razorpay; we never see or store your card or bank details.</li>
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
        <li>To bill subscriptions, issue GST invoices (your billing address sets the place of supply) and send service messages about your account (for example, a connection that needs attention).</li>
        <li>To contact you about your account by email or phone, and, only if you opt in, to send product updates on WhatsApp.</li>
        <li>To understand who uses HelpHai (for example, how many agencies versus freelancers), so we can improve it.</li>
        <li>To provide support when you ask for it.</li>
        <li>To meet legal obligations.</li>
      </ul>
      <p>We do <strong>not</strong> sell personal data, use it for advertising, or use your or your customers&rsquo; content to train AI models.</p>

      <h2 id="google">4. Google user data</h2>
      <p>
        This section explains how HelpHai accesses, uses, stores, shares, protects, retains and deletes data it receives from Google
        (&ldquo;Google user data&rdquo;). HelpHai uses Google in three separate, optional ways. Each asks only for the access it needs, and
        you approve it on Google&rsquo;s own consent screen.
      </p>

      <h3>4.1 Data accessed</h3>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm [&_td]:border [&_td]:border-slate-200 [&_td]:p-2.5 [&_td]:align-top [&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:p-2.5">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Google permission (scope)</th>
              <th>Google user data we access</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Sign in with Google</td>
              <td><code>openid</code>, <code>email</code>, <code>profile</code></td>
              <td>Your name, email address and Google account id. Nothing else: no Gmail, Drive, Calendar or contacts.</td>
            </tr>
            <tr>
              <td>Google Calendar (appointment booking)</td>
              <td>
                <code>calendar.calendarlist.readonly</code>, <code>calendar.freebusy</code>, <code>calendar.events</code>
              </td>
              <td>
                The list of your calendars (names and ids); free and busy times on the calendars you choose; the events HelpHai creates
                for bookings; and, only when you click &ldquo;Draft my setup&rdquo;, the start and end times and titles of events from the
                last 8 weeks on the calendars you pick. Your Google email address.
              </td>
            </tr>
            <tr>
              <td>Google Sheets (records)</td>
              <td><code>drive.file</code></td>
              <td>
                Only the spreadsheets you choose in Google&rsquo;s file picker: their column headings and rows. HelpHai cannot see any other
                file in your Google Drive. Your Google email address.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>4.2 How we use Google user data</h3>
      <ul>
        <li><strong>Sign-in data</strong> is used only to create your HelpHai account, sign you in and show your name in the dashboard.</li>
        <li>
          <strong>Calendar data</strong> is used only to: let you choose which calendar belongs to which staff member or room; work out
          which times are free so the assistant offers only real openings (calculated by our code, not guessed by AI); create, move or
          cancel the booking events your customers confirm; and, when you click &ldquo;Draft my setup&rdquo;, suggest your services and
          opening hours from your recent events.
        </li>
        <li>
          <strong>Sheets data</strong> is used only to let your assistant find, check, add or update the records you set it up to handle
          (for example, looking up an order status or adding a new enquiry), using the columns you chose.
        </li>
        <li>
          We use Google user data only to provide and improve these user-facing features. We do <strong>not</strong> use it for advertising,
          we do not sell it, we do not use it to determine credit-worthiness or for lending, and we do not use it to develop, improve or
          train generalised AI or machine-learning models.
        </li>
      </ul>

      <h3>4.3 How we share Google user data</h3>
      <ul>
        <li>
          <strong>AI model providers, only to complete the task you asked for:</strong> when the assistant answers a customer, the relevant
          free times or sheet rows are included in the request to the AI model (sent through Vercel&rsquo;s AI Gateway to a provider such as
          Anthropic, OpenAI or Google); when you click &ldquo;Draft my setup&rdquo;, event times and titles are sent to the AI model to write
          the suggestion. They process it only to return a response.
        </li>
        <li><strong>Our hosting provider, Fly.io</strong> (servers in Singapore), which stores HelpHai&rsquo;s database.</li>
        <li>
          <strong>The business that owns the assistant</strong> and the people it gives access to can see bookings and records the assistant
          made.
        </li>
        <li><strong>Authorities</strong>, only if the law requires it.</li>
        <li>We do not share, transfer or sell Google user data to anyone else, including data brokers or advertisers.</li>
      </ul>

      <h3>4.4 How we store and protect Google user data</h3>
      <ul>
        <li>Google access and refresh tokens are encrypted at rest with AES-256-GCM, each bound to the one assistant it belongs to. Refresh tokens never leave our servers; the only exception for access tokens is that, when you open Google&rsquo;s file picker to choose a spreadsheet, a short-lived access token is passed to your own browser so the picker can show your files.</li>
        <li>All data is sent over HTTPS and stored in our database on Fly.io servers in Singapore.</li>
        <li>We store only what the features above need: tokens, your Google email, the calendar ids and spreadsheet ids you choose, your column settings, and the bookings and record changes HelpHai made. We do not keep copies of your other calendar events or sheet rows.</li>
        <li>Only the assistant&rsquo;s owner and people they give access to can use a connection. No person at HelpHai reads your Google user data unless you ask us to for support, it is needed for security (such as investigating abuse), or the law requires it.</li>
      </ul>

      <h3>4.5 How long we keep Google user data, and how to delete it</h3>
      <ul>
        <li><strong>Disconnect</strong> a calendar or sheet in the assistant&rsquo;s settings: we delete its tokens immediately and ask Google to revoke them.</li>
        <li><strong>Revoke</strong> HelpHai at any time from your Google account at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>; HelpHai then can&rsquo;t access your data any more.</li>
        <li><strong>Delete an assistant</strong> to delete its connections, bookings and record history.</li>
        <li><strong>Sign-in data</strong> (name, email, Google account id) is kept while your account exists and deleted when the account is deleted.</li>
        <li><strong>Ask us</strong> at {mail} to delete your account or any Google user data; we do it within 30 days.</li>
        <li>Events HelpHai created stay in your Google Calendar, and rows it wrote stay in your sheet, because they are yours; you can delete them in Google.</li>
      </ul>

      <h3>4.6 Limited Use</h3>
      <p>
        <strong>
          HelpHai&rsquo;s use and transfer to any other app of information received from Google APIs will adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including
          the Limited Use requirements.
        </strong>
      </p>

      <h2>5. AI processing</h2>
      <p>
        Assistants are powered by large language models. To write each reply, we send the conversation, the business&rsquo;s instructions and
        the relevant knowledge-base passages (and, for connected tools, the relevant calendar times, sheet rows, product or payment details)
        to an AI model through Vercel&rsquo;s AI Gateway. The gateway routes the request to a model provider such as Anthropic, OpenAI or
        Google. These providers process the data to return the reply. We also use AI to translate messages and to check replies stay on topic, and send knowledge-base text to an embedding model so the assistant can find the right passages.
      </p>

      <h2>6. Who we share data with</h2>
      <ul>
        <li><strong>Fly.io</strong> — hosting and storage (servers in Singapore).</li>
        <li><strong>Vercel (AI Gateway) and AI model providers</strong> — to generate replies, as described above.</li>
        <li><strong>Razorpay</strong> — subscription payments (with your email, mobile number, legal name, GSTIN and billing address, for the GST invoice); and, if a business connects its own Razorpay account, to create the payment links it approves.</li>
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
      <p>
        For privacy questions, requests or complaints, write to our grievance officer at {mail}. Account holders can also raise a grievance
        from <strong>Help &amp; support</strong> in the dashboard. Either way, we acknowledge it straight away with a reference number and
        resolve it within 15 days.
      </p>
    </LegalPage>
  );
}
