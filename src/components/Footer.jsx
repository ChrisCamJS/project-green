import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { applyTheme, getStoredTheme } from '../utils/themeUtils';
import './Footer.css';

const Footer = () => {
  const [theme, setTheme] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : getStoredTheme()
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      setTheme(current);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(applyTheme(next));
  };

  return (
    <footer className="vault-footer" role="contentinfo">
      <div className="footer-shell">
        <div className="footer-compact-bar">
          <div className="footer-compact-brand">
            <span className="footer-copyright">
              &copy; {new Date().getFullYear()} <strong>The Veggie Vault</strong>
            </span>
            <span className="footer-sep" aria-hidden="true">&middot;</span>
            <span className="footer-powered">
              Powered by{' '}
              <a
                href="https://chrisandemmashow.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-attribution-link"
              >
                The Chris &amp; Emma Show
              </a>
            </span>
          </div>

          <nav className="footer-compact-links" aria-label="Footer Links">
            <Link to="/faq">FAQ</Link>
            <span aria-hidden="true">&middot;</span>
            <Link to="/privacy-policy">Privacy Policy</Link>
            <span aria-hidden="true">&middot;</span>
            <Link to="/terms">Terms</Link>
            <span aria-hidden="true">&middot;</span>
            <Link to="/contact">Contact</Link>
            <span aria-hidden="true">&middot;</span>
            <Link to="/sitemap">Site Map</Link>
            <span aria-hidden="true">&middot;</span>
            <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer">
              XML
            </a>
          </nav>

          <button
            type="button"
            onClick={handleToggleTheme}
            className="footer-theme-pill"
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
          </button>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
