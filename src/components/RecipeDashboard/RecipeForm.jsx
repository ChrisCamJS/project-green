// src/components/RecipeDashboard/RecipeForm.jsx
import React, { useState, useEffect, useRef } from 'react';
import { useSpeechToText } from '../../hooks/useSpeechToText';
import { api } from '../../services/api';
import { DEFAULT_IMAGE_STYLE_OPTIONS } from '../../services/geminiApi';
import {
  ACCEPTED_REFERENCE_EXTENSIONS,
  formatFileSize,
  parseReferenceFile,
} from '../../utils/referenceDocument';
import ImageStyleOptions from './ImageStyleOptions';

const RecipeForm = ({
  onGenerate,
  isLoading,
  isBroke,
  engineMode,
  onModeChange = null,
  onToggleLiveChat = null,
  showLiveChat = false,
  initialPrompt = '',
  shouldFocusPrompt = false,
}) => {
  const [userRequest, setUserRequest] = useState(() => String(initialPrompt || ''));

  const baseTextRef = useRef('');
  const requestTextareaRef = useRef(null);
  const referencePasteRef = useRef(null);
  const dietaryMenuRef = useRef(null);
  const [dietaryMenuOpen, setDietaryMenuOpen] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);

  useEffect(() => {
    if (!dietaryMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (dietaryMenuRef.current && !dietaryMenuRef.current.contains(e.target)) {
        setDietaryMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setDietaryMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [dietaryMenuOpen]);

  useEffect(() => {
    const el = requestTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [userRequest]);

  useEffect(() => {
    if (!shouldFocusPrompt) return;
    const timer = setTimeout(() => {
      const el = requestTextareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      if (typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(len, len);
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [shouldFocusPrompt]);

  const [prefs, setPrefs] = useState({
    oilFree: true,
    glutenFree: false,
    sugarFree: true,
  });

  // Reference document / pasted base recipe state
  const [showReferenceBox, setShowReferenceBox] = useState(false);
  const [pastedReference, setPastedReference] = useState('');

  useEffect(() => {
    const el = referencePasteRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [pastedReference, showReferenceBox]);
  const [uploadedDoc, setUploadedDoc] = useState(null);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [fileError, setFileError] = useState(null);
  const [showMobileContextPrompt, setShowMobileContextPrompt] = useState(false);
  const [showMobileContextInput, setShowMobileContextInput] = useState(false);
  const [mobileContextDraft, setMobileContextDraft] = useState('');

  // Google Drive share state
  const [showGoogleDriveModal, setShowGoogleDriveModal] = useState(false);
  const [googleDriveUrl, setGoogleDriveUrl] = useState('');
  const [googleDriveError, setGoogleDriveError] = useState(null);
  const [isFetchingGoogleDrive, setIsFetchingGoogleDrive] = useState(false);
  const [driveOpenReferenceDrawer, setDriveOpenReferenceDrawer] = useState(false);

  // Masterpiece image style & kitchen customization state
  const [imageOptions, setImageOptions] = useState({ ...DEFAULT_IMAGE_STYLE_OPTIONS });

  const activePhotoStyleCount = Object.values(imageOptions || {}).filter((v) =>
    Boolean(v && String(v).trim())
  ).length;

  // Initialize our microphone capabilities!
  const { isListening, transcript, toggleListening, isSupported } = useSpeechToText();

  const handleMicClick = () => {
    if (!isListening) {
      // The moment they click "listen", save whatever is currently in the text box
      baseTextRef.current = userRequest;
    }
    toggleListening();
  };

  // Watch the transcript. Emma hears new words, append them to the text area!
  useEffect(() => {
    if (transcript) {
      const spacer = baseTextRef.current.trim().length > 0 ? ' ' : '';
      setUserRequest(baseTextRef.current + spacer + transcript);
    }
  }, [transcript]);

  const handleToggle = (key) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const processSelectedFile = async (file, inputEl, { openReferenceDrawer = true } = {}) => {
    if (!file) return;

    setIsParsingFile(true);
    setFileError(null);
    if (openReferenceDrawer) {
      setShowReferenceBox(true);
    }
    try {
      const parsed = await parseReferenceFile(file);
      setUploadedDoc(parsed);
      if (!openReferenceDrawer) {
        setShowMobileContextInput(false);
        setMobileContextDraft(pastedReference || '');
        setShowMobileContextPrompt(true);
      }
    } catch (err) {
      setFileError(err.message || 'Could not read the selected file.');
      setUploadedDoc(null);
    } finally {
      setIsParsingFile(false);
      if (inputEl) {
        inputEl.value = '';
      }
    }
  };

  const handleMobilePaperclipFileChange = (e) =>
    processSelectedFile(e.target.files?.[0], e.target, {
      openReferenceDrawer: false,
    });

  const handleOpenGoogleDriveModal = (openDrawer = false) => {
    setDriveOpenReferenceDrawer(Boolean(openDrawer));
    setGoogleDriveUrl('');
    setGoogleDriveError(null);
    setShowGoogleDriveModal(true);
  };

  const handleImportFromGoogleDrive = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    const trimmedUrl = googleDriveUrl.trim();
    if (!trimmedUrl || isFetchingGoogleDrive || isParsingFile) return;

    setIsFetchingGoogleDrive(true);
    setGoogleDriveError(null);
    try {
      const res = await api.fetchGoogleDriveFile(trimmedUrl);
      if (!res?.success || !res?.base64Data) {
        throw new Error(res?.message || 'Could not import that file from Google Drive.');
      }

      const binaryString = window.atob(res.base64Data);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const importedFile = new File(
        [bytes],
        res.fileName || 'google-drive-document.txt',
        { type: res.mimeType || 'text/plain' }
      );

      setShowGoogleDriveModal(false);
      setGoogleDriveUrl('');
      await processSelectedFile(importedFile, null, {
        openReferenceDrawer: driveOpenReferenceDrawer,
      });
    } catch (err) {
      setGoogleDriveError(
        err?.message || 'Could not import file from Google Drive. Make sure link sharing is enabled.'
      );
    } finally {
      setIsFetchingGoogleDrive(false);
    }
  };

  const hasReference = Boolean(pastedReference.trim() || uploadedDoc);
  const canSubmit = Boolean(userRequest.trim() || hasReference);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit || isParsingFile) return;
    onGenerate(
      userRequest,
      prefs,
      { pastedReference, uploadedDoc },
      imageOptions
    );
  };

  const getPlaceholder = () => {
    if (isListening) return "Listening... Go ahead and speak, love!";
    if (engineMode === 'chat') {
      return hasReference
        ? "Ask Emma to adapt this, suggest swaps, or break down the nutrition..."
        : "Ask Emma anything about plant-based cooking, nutrition, or swaps...";
    }
    if (engineMode === 'full') {
      return hasReference
        ? "Describe how to turn this into a full Masterpiece (AI photo + 13 micros)..."
        : "Describe your dream Masterpiece recipe (AI photo + full nutrition)...";
    }
    return hasReference
      ? "Describe how to turn this reference into a quick plant-based draft..."
      : "Describe a recipe to draft for free (e.g., spicy lentil stew)...";
  };

  const getModeHint = () => {
    if (engineMode === 'full') return 'AI photo, 13+ micros & Deep Dive';
    if (engineMode === 'draft') return 'Free recipe draft';
    return 'Free Q&A & Live voice';
  };

  const pastedWordCount = pastedReference.trim()
    ? pastedReference.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <>
    <form className="recipe-form forge-unified-composer" onSubmit={handleSubmit}>
      {onModeChange && (
        <div className="forge-inline-mode-bar" role="tablist" aria-label="Flavor Forge Mode">
          <div className="forge-inline-mode-pills">
            <button
              type="button"
              role="tab"
              aria-selected={engineMode === 'chat'}
              className={`forge-inline-mode-pill ${engineMode === 'chat' ? 'active' : ''}`}
              onClick={() => onModeChange('chat')}
              disabled={isLoading}
            >
              💬 Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={engineMode === 'draft'}
              className={`forge-inline-mode-pill ${engineMode === 'draft' ? 'active' : ''}`}
              onClick={() => onModeChange('draft')}
              disabled={isLoading}
            >
              📝 Draft
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={engineMode === 'full'}
              className={`forge-inline-mode-pill masterpiece ${engineMode === 'full' ? 'active' : ''}`}
              onClick={() => onModeChange('full')}
              disabled={isLoading}
            >
              ✨ Masterpiece
              <span className="forge-mode-cost-tag">1 Token</span>
            </button>
          </div>
          <span className="forge-inline-mode-hint">{getModeHint()}</span>
        </div>
      )}

      <div className="input-group forge-unified-input-group">
        {/* Seamless auto-growing composer textarea */}
        <div className="textarea-wrapper">
          <textarea
            ref={requestTextareaRef}
            id="recipe-request"
            className="forge-unified-textarea"
            value={userRequest}
            onChange={(e) => setUserRequest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (canSubmit && !isLoading && !isParsingFile) {
                  handleSubmit(e);
                }
              }
            }}
            placeholder={getPlaceholder()}
            disabled={isLoading}
            rows="5"
            style={{ overflowY: 'hidden', resize: 'none' }}
            required={!hasReference}
          />
        </div>

        {(uploadedDoc || pastedReference.trim()) && (
          <div className="mobile-attached-bar">
            {uploadedDoc && (
              <span className="reference-summary-pill">
                📄 {uploadedDoc.fileName}
              </span>
            )}
            {pastedReference.trim() && (
              <span className="reference-summary-pill">
                📋 {pastedWordCount} {pastedWordCount === 1 ? 'word' : 'words'} context
              </span>
            )}
            <button
              type="button"
              className="mobile-attached-action-btn"
              onClick={() => {
                setMobileContextDraft(pastedReference || '');
                setShowMobileContextInput(true);
                setShowMobileContextPrompt(true);
              }}
              disabled={isLoading}
            >
              {pastedReference.trim() ? 'Edit Context' : '+ Add Context'}
            </button>
            <button
              type="button"
              className="mobile-attached-remove-btn"
              onClick={() => {
                setUploadedDoc(null);
                setPastedReference('');
                setFileError(null);
              }}
              disabled={isLoading}
              aria-label="Remove attached file and context"
            >
              ✕
            </button>
          </div>
        )}

        {fileError && (
          <div className="mobile-file-error-wrap">
            <div className="reference-error-msg" role="alert">
              {fileError}
            </div>
          </div>
        )}
      </div>

      <div className="forge-composer-action-row">
        <div className="forge-composer-left-tools">
          {engineMode !== 'chat' && (
            <div className="forge-dietary-dropdown-wrap" ref={dietaryMenuRef}>
              <button
                type="button"
                className={`forge-dietary-dropdown-btn ${dietaryMenuOpen ? 'open' : ''}`}
                onClick={() => setDietaryMenuOpen((prev) => !prev)}
                disabled={isLoading}
                aria-expanded={dietaryMenuOpen}
                aria-haspopup="true"
              >
                <span>
                  🥗 Diet
                  <span className="forge-dietary-count">
                    {' '}({[prefs.oilFree, prefs.glutenFree, prefs.sugarFree].filter(Boolean).length}/3)
                  </span>
                </span>
                <span className="forge-dietary-chevron" aria-hidden="true">▾</span>
              </button>
              {dietaryMenuOpen && (
                <div className="forge-dietary-dropdown-menu" role="menu" aria-label="Dietary preference rules">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={prefs.oilFree}
                    className={`forge-dietary-option ${prefs.oilFree ? 'active' : ''}`}
                    onClick={() => handleToggle('oilFree')}
                  >
                    <span>{prefs.oilFree ? '✅' : '⬜'} Oil-Free</span>
                    <span className="forge-dietary-state">{prefs.oilFree ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={prefs.glutenFree}
                    className={`forge-dietary-option ${prefs.glutenFree ? 'active' : ''}`}
                    onClick={() => handleToggle('glutenFree')}
                  >
                    <span>{prefs.glutenFree ? '✅' : '⬜'} Gluten-Free</span>
                    <span className="forge-dietary-state">{prefs.glutenFree ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={prefs.sugarFree}
                    className={`forge-dietary-option ${prefs.sugarFree ? 'active' : ''}`}
                    onClick={() => handleToggle('sugarFree')}
                  >
                    <span>{prefs.sugarFree ? '✅' : '⬜'} Refined Sugar-Free</span>
                    <span className="forge-dietary-state">{prefs.sugarFree ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className={`forge-row-tool-btn ${(isLoading || isParsingFile || isFetchingGoogleDrive) ? 'disabled' : ''}`}
            onClick={() => handleOpenGoogleDriveModal(false)}
            disabled={isLoading || isParsingFile || isFetchingGoogleDrive}
            title="Attach a file or document from Google Drive"
            aria-label="Attach a file or document from Google Drive"
          >
            {isFetchingGoogleDrive ? (
              <span aria-hidden="true">⏳</span>
            ) : (
              <svg className="gdrive-inline-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#0066DA" d="M8.6 3.5L2.1 14.8l3.2 5.7 6.5-11.3z" />
                <path fill="#00AC47" d="M15.4 3.5H8.6l6.5 11.3h6.8z" />
                <path fill="#EA4335" d="M15.1 14.8H8.6l-3.3 5.7h13.4l3.2-5.7z" />
              </svg>
            )}
          </button>

          <label
            className={`forge-row-tool-btn ${hasReference ? 'has-ref' : ''} ${(isLoading || isParsingFile) ? 'disabled' : ''}`}
            title="Attach a file or image for Emma"
            aria-label="Attach a file or image for Emma"
          >
            <span aria-hidden="true">{isParsingFile ? '⏳' : '📎'}</span>
            {hasReference && <span className="mobile-attach-dot" aria-hidden="true" />}
            <input
              type="file"
              accept={ACCEPTED_REFERENCE_EXTENSIONS}
              onChange={handleMobilePaperclipFileChange}
              disabled={isLoading || isParsingFile}
              hidden
            />
          </label>

          {engineMode === 'full' && (
            <button
              type="button"
              className={`forge-row-tool-btn ${activePhotoStyleCount > 0 ? 'has-ref' : ''}`}
              onClick={() => setShowPhotoModal(true)}
              disabled={isLoading}
              title="Customize Masterpiece AI Photo Style"
              aria-label="Customize Masterpiece AI Photo Style"
            >
              <span aria-hidden="true">🖼️</span>
              {activePhotoStyleCount > 0 && <span className="mobile-attach-dot" aria-hidden="true" />}
            </button>
          )}

          {engineMode === 'chat' && onToggleLiveChat && (
            <button
              type="button"
              onClick={onToggleLiveChat}
              disabled={isLoading}
              className={`forge-row-live-btn ${showLiveChat ? 'active' : ''}`}
              title="Start talking with Emma in Live Audio Mode (0.10 Tokens/min)"
            >
              {showLiveChat ? '🛑 Close Live' : '🎙️ Live'}
            </button>
          )}
        </div>

        <div className="forge-composer-right-send">
          {isSupported && (
            <button
              type="button"
              className={`forge-row-tool-btn forge-row-mic-btn ${isListening ? 'listening' : ''}`}
              onClick={handleMicClick}
              disabled={isLoading}
              title={isListening ? 'Stop listening' : 'Click to speak'}
              aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="mic-icon">
                <path d="M12 14C10.3431 14 9 12.6569 9 11V5C9 3.34315 10.3431 2 12 2C13.6569 2 15 3.34315 15 5V11C15 12.6569 13.6569 14 12 14ZM12 16C14.7614 16 17 13.7614 17 11H19C19 14.4447 16.5126 17.3113 13 17.8926V21H11V17.8926C7.48743 17.3113 5 14.4447 5 11H7C7 13.7614 9.23858 16 12 16Z"></path>
              </svg>
            </button>
          )}
          {isBroke && engineMode === 'full' ? (
            <button
              type="submit"
              className="forge-topup-pill-btn"
              disabled={isLoading || isParsingFile || !canSubmit}
            >
              🪙 Top Up
            </button>
          ) : (
            <button
              type="submit"
              className="forge-sleek-send-btn"
              disabled={isLoading || isParsingFile || !canSubmit}
              aria-label={isLoading ? 'Sending...' : 'Send to Emma'}
              title={isLoading ? 'Sending...' : 'Send to Emma'}
            >
              {isLoading ? (
                <span style={{ fontSize: '0.85rem', lineHeight: 1 }} aria-hidden="true">⏳</span>
              ) : (
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>
    </form>

    {showMobileContextPrompt && uploadedDoc && (
      <div
        className="mobile-context-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-context-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setShowMobileContextPrompt(false);
          }
        }}
      >
        <div className="mobile-context-modal-card">
          <div className="mobile-context-modal-header">
            <h3 id="mobile-context-modal-title">File Attached</h3>
            <span className="mobile-context-file-badge">
              📄 {uploadedDoc.fileName} ({formatFileSize(uploadedDoc.fileSize)})
            </span>
          </div>
          <p className="mobile-context-modal-question">
            Would you like to give Emma extra context about this image or document?
          </p>

          {!showMobileContextInput ? (
            <div className="mobile-context-actions">
              <button
                type="button"
                className="mobile-context-btn-primary"
                onClick={() => setShowMobileContextInput(true)}
              >
                Add Extra Context
              </button>
              <button
                type="button"
                className="mobile-context-btn-secondary"
                onClick={() => setShowMobileContextPrompt(false)}
              >
                Continue Without Extra Context
              </button>
            </div>
          ) : (
            <div className="mobile-context-input-panel">
              <textarea
                rows={4}
                className="mobile-context-textarea"
                value={mobileContextDraft}
                onChange={(e) => setMobileContextDraft(e.target.value)}
                placeholder="E.g., Make this oil-free, swap out dairy, or adapt for 6 servings..."
                autoFocus
              />
              <div className="mobile-context-actions">
                <button
                  type="button"
                  className="mobile-context-btn-primary"
                  onClick={() => {
                    setPastedReference(mobileContextDraft.trim());
                    setShowMobileContextPrompt(false);
                  }}
                >
                  Save Context
                </button>
                <button
                  type="button"
                  className="mobile-context-btn-secondary"
                  onClick={() => {
                    setPastedReference('');
                    setShowMobileContextPrompt(false);
                  }}
                >
                  Continue Without
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )}

    {showGoogleDriveModal && (
      <div
        className="mobile-context-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gdrive-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isFetchingGoogleDrive) {
            setShowGoogleDriveModal(false);
          }
        }}
      >
        <div className="mobile-context-modal-card">
          <div className="mobile-context-modal-header">
            <div className="gdrive-modal-header-row">
              <div className="gdrive-modal-title-wrap">
                <svg className="gdrive-inline-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#0066DA" d="M8.6 3.5L2.1 14.8l3.2 5.7 6.5-11.3z" />
                  <path fill="#00AC47" d="M15.4 3.5H8.6l6.5 11.3h6.8z" />
                  <path fill="#EA4335" d="M15.1 14.8H8.6l-3.3 5.7h13.4l3.2-5.7z" />
                </svg>
                <h3 id="gdrive-modal-title">Share from Google Drive</h3>
              </div>
              <button
                type="button"
                className="gdrive-modal-close-btn"
                onClick={() => setShowGoogleDriveModal(false)}
                disabled={isFetchingGoogleDrive}
                aria-label="Close Google Drive dialog"
              >
                ✕
              </button>
            </div>
          </div>

          <p className="mobile-context-modal-question">
            Paste a link to any Google Doc, Google Sheet, PDF, Word doc, text file, or dish photo from your Google Drive (set to <strong>&ldquo;Anyone with the link&rdquo;</strong>).
          </p>

          <form onSubmit={handleImportFromGoogleDrive} className="mobile-context-input-panel">
            <input
              type="url"
              className="gdrive-url-input"
              value={googleDriveUrl}
              onChange={(e) => {
                setGoogleDriveUrl(e.target.value);
                if (googleDriveError) setGoogleDriveError(null);
              }}
              placeholder="https://docs.google.com/document/d/... or https://drive.google.com/file/d/..."
              autoFocus
              required
              disabled={isFetchingGoogleDrive}
            />

            <div className="gdrive-helper-row">
              <span>Supports Docs, Sheets, PDF, DOCX, TXT &amp; images</span>
              <a
                href="https://drive.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="gdrive-open-drive-link"
              >
                Open Google Drive &#8599;
              </a>
            </div>

            {googleDriveError && (
              <div className="reference-error-msg" role="alert">
                {googleDriveError}
              </div>
            )}

            <div className="mobile-context-actions">
              <button
                type="submit"
                className="mobile-context-btn-primary"
                disabled={isFetchingGoogleDrive || !googleDriveUrl.trim()}
              >
                {isFetchingGoogleDrive ? '⏳ Importing from Google Drive...' : 'Attach from Google Drive'}
              </button>
              <button
                type="button"
                className="mobile-context-btn-secondary"
                onClick={() => setShowGoogleDriveModal(false)}
                disabled={isFetchingGoogleDrive}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    )}

    {showPhotoModal && engineMode === 'full' && (
      <div
        className="mobile-context-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="forge-photo-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) setShowPhotoModal(false);
        }}
      >
        <div className="mobile-context-modal-card forge-photo-modal-card">
          <div className="mobile-context-modal-header forge-photo-modal-header">
            <h3 id="forge-photo-modal-title">🖼️ Customize Masterpiece Photo</h3>
            <button
              type="button"
              className="forge-photo-modal-close"
              onClick={() => setShowPhotoModal(false)}
              aria-label="Close photo customization"
            >
              ✕
            </button>
          </div>
          <div className="forge-photo-modal-body">
            <ImageStyleOptions
              value={imageOptions}
              onChange={setImageOptions}
              disabled={isLoading}
              defaultExpanded={true}
            />
          </div>
          <div className="mobile-context-modal-actions">
            <button
              type="button"
              className="mobile-context-btn-primary"
              onClick={() => setShowPhotoModal(false)}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default RecipeForm;
