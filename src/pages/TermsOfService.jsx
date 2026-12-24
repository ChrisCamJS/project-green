import React from 'react';
import { Link } from 'react-router-dom';
import SEOHead from '../components/SEOHead';
import './LegalPages.css';

export default function TermsOfService() {
  return (
    <div className="legal-page">
      <SEOHead
        title="Terms of Service"
        description="Read the Terms of Service for The Veggie Vault, covering accounts, AI-generated recipes, Vault tokens, Premium memberships, user content, and acceptable use."
        canonicalPath="/terms"
      />

      <article className="legal-card">
        <header className="legal-header">
          <span className="legal-badge">Last Updated: December 22, 2026</span>
          <h1>Terms of Service</h1>
          <p className="legal-subtitle">
            Plain-English rules for using The Veggie Vault, Emma AI, memberships, and community features.
          </p>
        </header>

        <section className="legal-section">
          <h2>1. Acceptance of Terms</h2>
          <p>
            By accessing or using <strong>The Veggie Vault</strong> (theveggievault.com), you agree
            to these Terms of Service and our{' '}
            <Link to="/privacy-policy" className="legal-inline-link">
              Privacy Policy
            </Link>
            . If you do not agree, please do not use the service.
          </p>
        </section>

        <section className="legal-section">
          <h2>2. Accounts &amp; Security</h2>
          <ul>
            <li>
              You are responsible for keeping your login credentials secure and for all activity
              under your account.
            </li>
            <li>
              You may permanently delete your account anytime from{' '}
              <strong>Profile &rarr; Email &amp; Password</strong>.
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>3. Community Content &amp; Conduct</h2>
          <ul>
            <li>
              You keep ownership of recipes, stories, comments, and photos you submit, while
              granting The Veggie Vault a license to display and share them on the platform (and
              in social preview cards when published publicly).
            </li>
            <li>
              Do not upload unlawful, abusive, infringing, or harmful content. Automated text and
              image safety moderation may reject or remove violating submissions.
            </li>
            <li>
              We reserve the right to suspend or terminate accounts that abuse the API, attempt
              security exploits, or repeatedly violate community guidelines.
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>4. Premium Memberships &amp; Vault Tokens</h2>
          <ul>
            <li>
              <strong>Premium Subscriptions</strong> renew monthly via Stripe until canceled. You
              can manage or cancel anytime through the Stripe Billing Portal in your Profile.
            </li>
            <li>
              <strong>Vault Tokens</strong> purchased in bundles or granted with Premium do not
              expire while your account remains active and are non-transferable.
            </li>
            <li>
              Token balances are forfeited upon permanent account deletion. Please cancel any
              active subscription before deleting your account.
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>5. AI Content &amp; Nutrition Disclaimer</h2>
          <p>
            Recipes, substitutions, nutrition insights, and meal plans generated with{' '}
            <strong>Emma AI</strong> and USDA FoodData Central are provided for informational and
            culinary inspiration only&mdash;they are <strong>not</strong> medical or dietary advice.
            Always double-check ingredients for severe food allergies, cross-contamination, and
            individual health needs, and consult a qualified healthcare professional before making
            medical dietary changes.
          </p>
        </section>

        <section className="legal-section">
          <h2>6. Service Availability &amp; Changes</h2>
          <p>
            We continually improve The Veggie Vault and may update features, pricing, or these
            Terms from time to time. Continued use after updates are posted means you accept the
            revised Terms.
          </p>
        </section>

        <section className="legal-section">
          <h2>7. Contact</h2>
          <p>
            Questions about these Terms? Reach out anytime via our{' '}
            <Link to="/contact" className="legal-inline-link">
              Contact Us
            </Link>{' '}
            page or email <strong>support@theveggievault.com</strong>.
          </p>
        </section>
      </article>
    </div>
  );
}
