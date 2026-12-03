import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of service", description: "The terms for using HelpHai." };
export const dynamic = "force-static";

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated="3 December 2026">
      <p>
        These terms apply when you create a HelpHai account or use HelpHai at <a href="https://helphai.in">helphai.in</a>. By using HelpHai
        you agree to them. Our <Link href="/privacy">privacy policy</Link> explains how we handle personal data.
      </p>

      <h2>1. The service</h2>
      <p>
        HelpHai lets you build AI assistants for your business or your clients&rsquo; businesses, put them on websites and WhatsApp, and
        connect them to tools such as Google Calendar, Google Sheets, Shopify and Razorpay. Features depend on your plan.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must be 18 or over and able to agree to these terms for yourself or your business.</li>
        <li>Keep your login secure. You are responsible for what happens in your account, including by people you invite.</li>
        <li>Agencies are responsible for their clients&rsquo; use of the assistants they set up.</li>
      </ul>

      <h2>3. Your content and your customers</h2>
      <ul>
        <li>You keep ownership of everything you upload or connect and of your conversations. You give us permission to use it only to run the service for you.</li>
        <li>You must have the right to use the content you add and to connect the accounts you connect.</li>
        <li>You are responsible for telling your customers that they are chatting with an AI assistant, and for having a lawful basis to collect the details your assistant asks for. HelpHai shows an &ldquo;AI assistant&rdquo; label in the widget for this reason.</li>
        <li>For your customers&rsquo; personal data, you decide what is collected and why, and we process it on your behalf.</li>
      </ul>

      <h2>4. Acceptable use</h2>
      <p>Don&rsquo;t use HelpHai to:</p>
      <ul>
        <li>break the law, or the rules of WhatsApp, Google, Shopify, Razorpay or any service you connect;</li>
        <li>send spam or unsolicited messages, or collect data without permission;</li>
        <li>mislead people, impersonate others, or give medical, legal or financial advice that should come from a qualified person;</li>
        <li>attack, overload or try to get around the security or limits of the service.</li>
      </ul>
      <p>We may suspend an assistant or account that breaks these rules, and will tell you why unless the law prevents it.</p>

      <h2>5. AI answers</h2>
      <p>
        Assistants use AI models and can make mistakes. Answers are based on the information and instructions you give them. Check
        important information, and set up your assistant&rsquo;s playbook and approvals (for example, confirming bookings or payment links)
        to suit your business. Actions such as bookings and payment links only happen after the customer confirms them.
      </p>

      <h2>6. Plans and payment</h2>
      <ul>
        <li>Paid plans are billed in Indian rupees in advance, monthly or yearly, through Razorpay, and renew until cancelled.</li>
        <li>You can cancel at any time; the plan stays active until the end of the period you paid for. Payments already made are not refunded except where the law requires.</li>
        <li>We will give you notice before changing prices for your plan.</li>
      </ul>

      <h2>7. Connected services</h2>
      <p>
        When you connect another service, your use of it is also governed by that service&rsquo;s terms. We are not responsible for
        outages or changes on those services, but we will tell you in the dashboard when a connection needs attention.
      </p>

      <h2>8. Availability and changes</h2>
      <p>
        We work to keep HelpHai available and your data safe, but the service is provided &ldquo;as is&rdquo; without a guarantee that it will
        always be available or error-free. We may improve or change features; if we remove something important you pay for, we will tell you first.
      </p>

      <h2>9. Liability</h2>
      <p>
        To the extent the law allows, HelpHai is not liable for indirect or consequential losses, lost profits or lost data, and our total
        liability for any claim is limited to the amount you paid us in the 12 months before it.
      </p>

      <h2>10. Ending</h2>
      <p>
        You can stop using HelpHai and ask us to delete your account at any time. We may end these terms if you seriously or repeatedly
        break them. After an account is closed we delete its data as described in the privacy policy.
      </p>

      <h2>11. Law</h2>
      <p>These terms are governed by the laws of India, and the courts of India have jurisdiction.</p>

      <h2>12. Contact</h2>
      <p>Questions about these terms: {mail}.</p>
    </LegalPage>
  );
}
