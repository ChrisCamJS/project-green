import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import './BetaFeedbackModal.css';

const CATEGORY_OPTIONS = [
    { value: 'bug', label: '🐛 Bug / Glitch' },
    { value: 'ui', label: '🎨 UI / Layout Issue' },
    { value: 'recipe_emma', label: '👩‍🍳 Recipe / Emma AI Issue' },
    { value: 'feature', label: '💡 Feature Idea' },
    { value: 'other', label: '📝 Other Feedback' },
];

const compressImageFile = (file) =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read image file.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Invalid image file.'));
            img.onload = () => {
                const maxWidth = 1600;
                const scale = img.width > maxWidth ? maxWidth / img.width : 1;
                const width = Math.round(img.width * scale);
                const height = Math.round(img.height * scale);
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.86));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });

export default function BetaFeedbackModal({ isOpen, onClose }) {
    const { addToast } = useToast();
    const fileInputRef = useRef(null);
    const [category, setCategory] = useState('bug');
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [screenshots, setScreenshots] = useState([]);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    const addImageFiles = async (fileList) => {
        const imageFiles = Array.from(fileList || []).filter((f) =>
            String(f.type || '').startsWith('image/')
        );
        if (imageFiles.length === 0) return;

        const remaining = 3 - screenshots.length;
        if (remaining <= 0) {
            addToast('Maximum of 3 screenshots per submission.', 'info');
            return;
        }

        const toProcess = imageFiles.slice(0, remaining);
        try {
            const encoded = await Promise.all(toProcess.map(compressImageFile));
            setScreenshots((prev) => [...prev, ...encoded].slice(0, 3));
        } catch (err) {
            addToast(err.message || 'Could not attach screenshot.', 'error');
        }
    };

    const handlePaste = async (e) => {
        const items = Array.from(e.clipboardData?.items || []);
        const imageItems = items.filter((it) => it.type.startsWith('image/'));
        if (imageItems.length === 0) return;
        const files = imageItems.map((it) => it.getAsFile()).filter(Boolean);
        if (files.length > 0) {
            e.preventDefault();
            await addImageFiles(files);
            addToast('Screenshot pasted from clipboard!', 'success');
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim() || !description.trim()) {
            addToast('Please enter a short summary and details.', 'error');
            return;
        }
        setSubmitting(true);
        try {
            const viewport =
                typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
            const pageUrl = typeof window !== 'undefined' ? window.location.href : '';

            await api.submitBetaFeedback({
                category,
                title: title.trim(),
                description: description.trim(),
                page_url: pageUrl,
                viewport,
                screenshots_base64: screenshots,
            });

            addToast('Thank you! Your beta feedback has been sent to the team.', 'success');
            setCategory('bug');
            setTitle('');
            setDescription('');
            setScreenshots([]);
            onClose();
        } catch (err) {
            addToast(err.message || 'Failed to submit beta feedback.', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen) return null;

    const currentPageLabel =
        typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';

    return (
        <div
            className="beta-feedback-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="beta-feedback-title"
            onPaste={handlePaste}
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="beta-feedback-dialog">
                <div className="beta-feedback-header">
                    <div>
                        <h3 id="beta-feedback-title">🐛 Beta Feedback &amp; Bug Tracker</h3>
                        <p>Spot a glitch or have a quick idea? Attach or paste screenshots right here.</p>
                    </div>
                    <button
                        type="button"
                        className="beta-feedback-close"
                        onClick={onClose}
                        aria-label="Close Beta Feedback"
                    >
                        ✕
                    </button>
                </div>

                <form className="beta-feedback-form" onSubmit={handleSubmit}>
                    <div className="beta-feedback-field">
                        <label htmlFor="beta-category">Category</label>
                        <select
                            id="beta-category"
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                        >
                            {CATEGORY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="beta-feedback-field">
                        <label htmlFor="beta-summary">Short Summary</label>
                        <input
                            id="beta-summary"
                            type="text"
                            placeholder="e.g., Button overlaps on mobile meal planner"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            maxLength={200}
                            required
                        />
                    </div>

                    <div className="beta-feedback-field">
                        <label htmlFor="beta-details">Details</label>
                        <textarea
                            id="beta-details"
                            placeholder="What happened, what did you expect, or what would make this better? (Tip: Ctrl+V / Cmd+V anywhere here to paste a screenshot!)"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            required
                        />
                    </div>

                    <div className="beta-feedback-field">
                        <label>Screenshots (Optional, up to 3)</label>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            style={{ display: 'none' }}
                            onChange={(e) => {
                                addImageFiles(e.target.files);
                                e.target.value = '';
                            }}
                        />
                        <div
                            role="button"
                            tabIndex={0}
                            className="beta-feedback-dropzone"
                            onClick={() => fileInputRef.current?.click()}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    fileInputRef.current?.click();
                                }
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                                e.preventDefault();
                                addImageFiles(e.dataTransfer?.files);
                            }}
                        >
                            <div className="beta-feedback-dropzone-text">
                                📸 Tap to upload screenshots, drag &amp; drop, or paste (Ctrl+V)
                            </div>
                            <div className="beta-feedback-dropzone-sub">
                                {screenshots.length}/3 attached
                            </div>
                        </div>

                        {screenshots.length > 0 && (
                            <div className="beta-feedback-thumbs">
                                {screenshots.map((src, idx) => (
                                    <div key={idx} className="beta-feedback-thumb">
                                        <img src={src} alt={`Screenshot ${idx + 1}`} />
                                        <button
                                            type="button"
                                            className="beta-feedback-thumb-del"
                                            onClick={() =>
                                                setScreenshots((prev) => prev.filter((_, i) => i !== idx))
                                            }
                                            aria-label={`Remove screenshot ${idx + 1}`}
                                        >
                                            ×
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="beta-feedback-context-pill">
                        📍 Page captured automatically: <strong>{currentPageLabel}</strong>
                    </div>

                    <div className="beta-feedback-actions">
                        <button type="button" className="beta-feedback-cancel" onClick={onClose}>
                            Cancel
                        </button>
                        <button type="submit" className="beta-feedback-submit" disabled={submitting}>
                            {submitting ? 'Sending...' : '🚀 Send Feedback'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
