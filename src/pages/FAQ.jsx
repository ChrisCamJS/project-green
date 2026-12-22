import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import SEOHead from '../components/SEOHead';
import { FAQ_CATEGORIES, FAQ_ITEMS } from '../data/faqData';
import './FAQ.css';

export default function FAQ() {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [openId, setOpenId] = useState(FAQ_ITEMS[0]?.id || null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FAQ_ITEMS.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, activeCategory]);

  // Inject FAQPage JSON-LD for Google SEO & AI crawlers
  useEffect(() => {
    const scriptId = 'veggie-vault-faq-jsonld';
    let scriptEl = document.getElementById(scriptId);
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = scriptId;
      scriptEl.type = 'application/ld+json';
      document.head.appendChild(scriptEl);
    }
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    };
    scriptEl.textContent = JSON.stringify(schema);
    return () => {
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, []);

  const handleToggleItem = (id) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="faq-page">
      <SEOHead
        title="Frequently Asked Questions"
        description="Answers to common questions about The Veggie Vault, Premium membership, Vault tokens, Emma AI, Flavor Forge, USDA nutrition, Meal Planner, and account privacy."
        canonicalPath="/faq"
      />

      <article className="faq-card">
        <header className="faq-header">
          <span className="faq-badge">Help Center</span>
          <h1>Frequently Asked Questions</h1>
          <p className="faq-subtitle">
            Quick answers about recipes, tokens, Premium membership, Emma AI, nutrition, and your account.
          </p>
        </header>

        <div className="faq-controls">
          <input
            type="search"
            className="faq-search-input"
            placeholder="Search questions (e.g., tokens, oil-free, cancel, delete account)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search frequently asked questions"
          />

          <div className="faq-category-pills" role="tablist" aria-label="FAQ categories">
            {FAQ_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={activeCategory === category}
                className={`faq-category-pill ${activeCategory === category ? 'active' : ''}`}
                onClick={() => setActiveCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        <div className="faq-list">
          {filteredItems.length === 0 ? (
            <div className="faq-empty">
              <p>No questions matched &ldquo;{searchQuery}&rdquo;.</p>
              <button
                type="button"
                className="faq-reset-btn"
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('All');
                }}
              >
                Show all questions
              </button>
            </div>
          ) : (
            filteredItems.map((item) => {
              const isOpen = openId === item.id;
              return (
                <section
                  key={item.id}
                  className={`faq-item ${isOpen ? 'is-open' : ''}`}
                >
                  <button
                    type="button"
                    className="faq-question-btn"
                    onClick={() => handleToggleItem(item.id)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-answer-${item.id}`}
                  >
                    <div className="faq-question-meta">
                      <span className="faq-item-category">{item.category}</span>
                      <span className="faq-question-text">{item.question}</span>
                    </div>
                    <span className="faq-chevron" aria-hidden="true">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>

                  {isOpen && (
                    <div id={`faq-answer-${item.id}`} className="faq-answer">
                      <p>{item.answer}</p>
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>

        <footer className="faq-footer-cta">
          <div>
            <h2>Still have a question?</h2>
            <p>
              Ask <strong>Emma</strong> in the bottom-right corner anytime, or reach out directly to our team.
            </p>
          </div>
          <div className="faq-cta-actions">
            <Link to="/contact" className="faq-cta-btn primary">
              Contact Us
            </Link>
            <Link to="/privacy-policy" className="faq-cta-btn secondary">
              Privacy Policy
            </Link>
          </div>
        </footer>
      </article>
    </div>
  );
}
