import React, { useState, useRef, useEffect } from 'react';
import { api } from '../services/api';
import { sendChatMessage } from '../services/geminiApi';
import { useAuth } from '../context/AuthContext';
import { resolveStoryAssetUrl } from '../utils/storyUtils';
import EmmaMarkdown from './EmmaMarkdown';
import './StoryEditorModal.css';

const stripHtmlToText = (html = '') => {
  if (!html) return '';
  const spaced = String(html).replace(/<(\/p|\/h2|\/h3|\/li|\/blockquote|br\s*\/?)>/gi, ' ');
  const doc = typeof DOMParser !== 'undefined'
    ? new DOMParser().parseFromString(spaced, 'text/html')
    : null;
  const raw = doc?.body?.textContent || spaced.replace(/<[^>]+>/g, ' ');
  return raw.replace(/\s+/g, ' ').trim();
};

const computeWordCountAndReadTime = (html = '') => {
  const plain = stripHtmlToText(html);
  if (!plain) return { words: 0, minutes: 1 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  return {
    words,
    minutes: Math.max(1, Math.ceil(words / 200)),
  };
};

const generateExcerptFromHtml = (html = '') => {
  const plain = stripHtmlToText(html);
  if (!plain) return '';
  if (plain.length <= 280) return plain;
  const sliced = plain.slice(0, 277);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > 160 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[.,;:\s-]+$/, '')}...`;
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

const compressStoryImageFile = async (file) => {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (file.type === 'image/gif' || file.size <= 450 * 1024 || typeof document === 'undefined') {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const MAX_DIM = 1800;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.86);
        resolve(compressed && compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
};

const parseYouTubeVideoId = (rawInput = '') => {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  // If the user pasted a full <iframe src="..."> snippet, extract the src first
  const iframeSrcMatch = trimmed.match(/\bsrc=["']([^"']+)["']/i);
  const target = iframeSrcMatch ? iframeSrcMatch[1].trim() : trimmed;

  const patterns = [
    /^(?:https?:)?\/\/(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{11})(?:[?&/].*)?$/i,
    /^(?:https?:)?\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([a-zA-Z0-9_-]{11})(?:[&#].*)?$/i,
    /^(?:https?:)?\/\/youtu\.be\/([a-zA-Z0-9_-]{11})(?:[?&/].*)?$/i,
    /^(?:https?:)?\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})(?:[?&/].*)?$/i,
    /^(?:https?:)?\/\/(?:www\.|m\.)?youtube\.com\/live\/([a-zA-Z0-9_-]{11})(?:[?&/].*)?$/i,
  ];

  for (const pattern of patterns) {
    const m = target.match(pattern);
    if (m && m[1]) return m[1];
  }
  return null;
};

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

const hydrateEditorHtmlImages = (html = '') => {
  if (!html || !API_BASE_URL) return html;
  return String(html).replace(
    /(<img\b[^>]*?\bsrc=["'])(\/(?:images|uploads)\/[^"']+)(["'])/gi,
    (_, prefix, relPath, suffix) => `${prefix}${API_BASE_URL}${relPath}${suffix}`
  );
};

const sanitizePastedHtmlForEditor = (rawHtml = '') => {
  if (typeof DOMParser === 'undefined') {
    return String(rawHtml || '').replace(/<script[\s\S]*?<\/script>/gi, '');
  }
  const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
  doc.querySelectorAll('script, style, object, embed, form, input, button, textarea, select').forEach((el) => {
    el.remove();
  });
  doc.querySelectorAll('*').forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      if (/^on/i.test(attr.name) || (/^(href|src)$/i.test(attr.name) && /^\s*javascript:/i.test(attr.value))) {
        el.removeAttribute(attr.name);
      }
    });
  });
  return hydrateEditorHtmlImages(doc.body.innerHTML);
};

const StoryEditorInner = ({ recipe, initialStory, allowStandalone = false, onClose, onSaved }) => {
  const { user } = useAuth();
  const isAdmin = Boolean(user && (Number(user.is_admin) === 1 || user.is_admin === true));
  const isEditing = Boolean(initialStory?.id);
  const defaultBodyHtml = hydrateEditorHtmlImages(
    initialStory?.contentHtml ||
      initialStory?.content_html ||
      (recipe
        ? '<p>Share the story behind making this recipe—who you cooked it for, any personal touches, or how it turned out at your table...</p>'
        : '<p>Write your story or article for The Veggie Vault community...</p>')
  );

  const [title, setTitle] = useState(() => initialStory?.title || '');
  const [excerpt, setExcerpt] = useState(() => initialStory?.excerpt || '');
  const [coverImagePath, setCoverImagePath] = useState(
    () => initialStory?.coverImage || initialStory?.cover_image || ''
  );
  const [htmlContent, setHtmlContent] = useState(() => defaultBodyHtml);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isUploadingInline, setIsUploadingInline] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrlDraft, setLinkUrlDraft] = useState('https://');
  const [showYoutubeInput, setShowYoutubeInput] = useState(false);
  const [youtubeUrlDraft, setYoutubeUrlDraft] = useState('');
  const [isHtmlSourceMode, setIsHtmlSourceMode] = useState(false);
  const [showSliderBuilder, setShowSliderBuilder] = useState(false);
  const [sliderDraftImages, setSliderDraftImages] = useState([]);
  const [isUploadingSlider, setIsUploadingSlider] = useState(false);
  const [hasActiveBlock, setHasActiveBlock] = useState(false);
  const activeBlockRef = useRef(null);

  // Admin-only Emma Story Studio drawer state
  const [emmaOpen, setEmmaOpen] = useState(false);
  const [emmaInput, setEmmaInput] = useState('');
  const [emmaMessages, setEmmaMessages] = useState([]);
  const [emmaLoading, setEmmaLoading] = useState(false);
  const [emmaVisualPrompt, setEmmaVisualPrompt] = useState('');
  const [emmaVisualLoading, setEmmaVisualLoading] = useState(false);
  const [emmaStatusMsg, setEmmaStatusMsg] = useState('');
  const emmaScrollRef = useRef(null);

  const editorRef = useRef(null);
  const savedRangeRef = useRef(null);
  const initializedRef = useRef(false);

  // Initialize contentEditable innerHTML once on mount
  useEffect(() => {
    if (editorRef.current && !initializedRef.current) {
      editorRef.current.innerHTML = defaultBodyHtml;
      initializedRef.current = true;
    }
  }, [defaultBodyHtml]);

  // Re-sync contentEditable innerHTML when returning from HTML Source mode
  useEffect(() => {
    if (!isHtmlSourceMode && editorRef.current && initializedRef.current) {
      editorRef.current.innerHTML = hydrateEditorHtmlImages(htmlContent);
    }
  }, [isHtmlSourceMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting && !isUploadingCover && !isUploadingInline) {
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, isSubmitting, isUploadingCover, isUploadingInline]);

  const saveSelection = () => {
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    if (typeof window === 'undefined' || !savedRangeRef.current) return;
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const syncEditorState = () => {
    if (!editorRef.current) return;
    setHtmlContent(editorRef.current.innerHTML);
  };

  const runExecCommand = (command, value = null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    restoreSelection();
    try {
      document.execCommand(command, false, value);
    } catch {
      // ignore fallback errors
    }
    saveSelection();
    syncEditorState();
  };

  const handleFormatBlock = (tag) => {
    runExecCommand('formatBlock', `<${tag}>`);
  };

  const handleInsertLink = (e) => {
    e.preventDefault();
    const cleanUrl = String(linkUrlDraft || '').trim();
    if (!cleanUrl || !/^https?:\/\/\S+$/i.test(cleanUrl)) {
      setError('Please enter a valid http:// or https:// URL.');
      return;
    }
    setError(null);
    restoreSelection();
    runExecCommand('createLink', cleanUrl);
    setShowLinkInput(false);
    setLinkUrlDraft('https://');
  };

  const handleInsertYoutube = (e) => {
    e.preventDefault();
    const videoId = parseYouTubeVideoId(youtubeUrlDraft);
    if (!videoId) {
      setError('Please enter a valid YouTube link (e.g., https://www.youtube.com/watch?v=... or https://youtu.be/...).');
      return;
    }
    setError(null);
    const embedMarkup = `<figure class="story-video-embed"><iframe src="https://www.youtube-nocookie.com/embed/${videoId}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></figure><p><br></p>`;

    if (editorRef.current) {
      editorRef.current.focus();
      restoreSelection();
      const inserted = document.execCommand('insertHTML', false, embedMarkup);
      if (!inserted) {
        editorRef.current.innerHTML += embedMarkup;
      }
      syncEditorState();
    }
    setShowYoutubeInput(false);
    setYoutubeUrlDraft('');
  };

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Please select a valid JPG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Cover image must be 10 MB or smaller.');
      return;
    }

    setError(null);
    setIsUploadingCover(true);
    try {
      const dataUrl = await compressStoryImageFile(file);
      const res = await api.uploadStoryImage(dataUrl, 'cover');
      if (res?.success && res.imageUrl) {
        setCoverImagePath(res.imageUrl);
      } else {
        throw new Error(res?.message || 'Could not upload cover photo.');
      }
    } catch (err) {
      setError(err?.message || 'Cover photo failed moderation or could not be uploaded.');
    } finally {
      setIsUploadingCover(false);
    }
  };

  const clearActiveBlockHighlight = () => {
    if (editorRef.current) {
      editorRef.current.querySelectorAll('.story-active-block').forEach((el) => {
        el.classList.remove('story-active-block');
      });
    }
    activeBlockRef.current = null;
    setHasActiveBlock(false);
  };

  const resolveTopLevelBlock = (targetNode) => {
    const editor = editorRef.current;
    if (!editor || !targetNode) return null;
    let node = targetNode.nodeType === 1 ? targetNode : targetNode.parentElement;
    while (node && node !== editor && node.parentElement !== editor) {
      node = node.parentElement;
    }
    if (!node || node === editor || node.parentElement !== editor) return null;
    return node;
  };

  const selectBlockElement = (targetNode) => {
    const block = resolveTopLevelBlock(targetNode);
    if (!editorRef.current) return;
    editorRef.current.querySelectorAll('.story-active-block').forEach((el) => {
      if (el !== block) el.classList.remove('story-active-block');
    });
    if (block) {
      block.classList.add('story-active-block');
      activeBlockRef.current = block;
      setHasActiveBlock(true);
    } else {
      activeBlockRef.current = null;
      setHasActiveBlock(false);
    }
  };

  const syncCleanEditorHtml = () => {
    if (!editorRef.current) return '';
    const clone = editorRef.current.cloneNode(true);
    clone.querySelectorAll('.story-active-block').forEach((el) => {
      el.classList.remove('story-active-block');
      if (!el.getAttribute('class')?.trim()) el.removeAttribute('class');
    });
    const clean = clone.innerHTML;
    setHtmlContent(clean);
    return clean;
  };

  const handleMoveActiveBlock = (direction) => {
    const editor = editorRef.current;
    const block = activeBlockRef.current;
    if (!editor || !block || !editor.contains(block)) return;
    if (direction === 'up' && block.previousElementSibling) {
      editor.insertBefore(block, block.previousElementSibling);
      syncCleanEditorHtml();
      block.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (direction === 'down' && block.nextElementSibling) {
      editor.insertBefore(block.nextElementSibling, block);
      syncCleanEditorHtml();
      block.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleRemoveActiveBlock = () => {
    const editor = editorRef.current;
    const block = activeBlockRef.current;
    if (!editor || !block || !editor.contains(block)) return;
    const nextFocus = block.nextElementSibling || block.previousElementSibling;
    block.remove();
    if (nextFocus) {
      selectBlockElement(nextFocus);
    } else {
      activeBlockRef.current = null;
      setHasActiveBlock(false);
    }
    syncCleanEditorHtml();
  };

  const handleSliderFilesUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setError(null);
    setIsUploadingSlider(true);
    try {
      const uploaded = [];
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
          throw new Error(`"${file.name}" is not a supported JPG, PNG, WebP, or GIF image.`);
        }
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`"${file.name}" must be 10 MB or smaller.`);
        }
        const dataUrl = await compressStoryImageFile(file);
        const res = await api.uploadStoryImage(dataUrl, 'inline');
        if (res?.success && res.imageUrl) {
          uploaded.push({
            id: `slide_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            url: resolveStoryAssetUrl(res.imageUrl),
            alt: (title || recipe?.title || 'Story gallery photo').replace(/"/g, '&quot;'),
          });
        } else {
          throw new Error(res?.message || `Could not upload "${file.name}".`);
        }
      }
      setSliderDraftImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(err?.message || 'One or more slider images could not be uploaded.');
    } finally {
      setIsUploadingSlider(false);
    }
  };

  const handleMoveSliderDraft = (idx, dir) => {
    setSliderDraftImages((prev) => {
      const next = [...prev];
      const swapIdx = idx + dir;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      return next;
    });
  };

  const handleInsertSlider = () => {
    if (sliderDraftImages.length < 2) {
      setError('Add at least 2 images to create an image slider.');
      return;
    }
    const imgsMarkup = sliderDraftImages
      .map((img) => `<img src="${img.url}" alt="${img.alt}" />`)
      .join('');
    const sliderMarkup = `<figure class="story-image-slider">${imgsMarkup}</figure><p><br></p>`;

    if (editorRef.current) {
      editorRef.current.focus();
      restoreSelection();
      const inserted = document.execCommand('insertHTML', false, sliderMarkup);
      if (!inserted) {
        editorRef.current.innerHTML += sliderMarkup;
      }
      syncCleanEditorHtml();
    }
    setSliderDraftImages([]);
    setShowSliderBuilder(false);
    setError(null);
  };

  const handleInlineImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Please select a valid JPG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Inline photo must be 10 MB or smaller.');
      return;
    }

    setError(null);
    setIsUploadingInline(true);
    try {
      const dataUrl = await compressStoryImageFile(file);
      const res = await api.uploadStoryImage(dataUrl, 'inline');
      if (res?.success && res.imageUrl) {
        const fullImgUrl = resolveStoryAssetUrl(res.imageUrl);
        const safeAlt = (title || recipe?.title || 'Story cooking photo').replace(/"/g, '&quot;');
        const imgMarkup = `<figure><img src="${fullImgUrl}" alt="${safeAlt}" /></figure><p><br></p>`;

        if (editorRef.current) {
          editorRef.current.focus();
          restoreSelection();
          const inserted = document.execCommand('insertHTML', false, imgMarkup);
          if (!inserted) {
            editorRef.current.innerHTML += imgMarkup;
          }
          syncEditorState();
        }
      } else {
        throw new Error(res?.message || 'Could not upload inline photo.');
      }
    } catch (err) {
      setError(err?.message || 'Inline photo failed safety check or could not be uploaded.');
    } finally {
      setIsUploadingInline(false);
    }
  };

  const handleAutoExcerpt = () => {
    const currentHtml = !isHtmlSourceMode && editorRef.current ? editorRef.current.innerHTML : htmlContent;
    const generated = generateExcerptFromHtml(currentHtml);
    if (generated) {
      setExcerpt(generated);
    }
  };

  const handleToggleHtmlSourceMode = () => {
    if (!isAdmin) return;
    if (!isHtmlSourceMode) {
      if (editorRef.current) {
        setHtmlContent(editorRef.current.innerHTML);
      }
      setShowLinkInput(false);
      setShowYoutubeInput(false);
      setIsHtmlSourceMode(true);
    } else {
      setIsHtmlSourceMode(false);
    }
  };

  const handleEditorPaste = (e) => {
    if (!isAdmin) return;
    const plainPaste = e.clipboardData?.getData('text/plain') || '';
    const looksLikeHtml = /<\/?(?:p|h[1-6]|div|section|article|ul|ol|li|blockquote|strong|b|em|i|u|a|img|figure|figcaption|br|hr|table|thead|tbody|tr|td|th|iframe|span)\b[^>]*>/i.test(
      plainPaste
    );
    if (!looksLikeHtml) return;

    e.preventDefault();
    const safeHtml = sanitizePastedHtmlForEditor(plainPaste);
    try {
      document.execCommand('insertHTML', false, safeHtml);
    } catch {
      if (editorRef.current) {
        editorRef.current.innerHTML += safeHtml;
      }
    }
    syncEditorState();
  };

  const handleInsertHtmlFromEmma = (rawHtml, mode = 'insert') => {
    const cleanHtml = sanitizePastedHtmlForEditor(rawHtml);
    if (!cleanHtml) return;

    if (isHtmlSourceMode) {
      setHtmlContent((prev) => (mode === 'replace' ? cleanHtml : `${prev}\n${cleanHtml}`));
      setEmmaStatusMsg(mode === 'replace' ? 'Replaced story body with Emma’s HTML!' : 'Appended HTML to story!');
      return;
    }

    if (editorRef.current) {
      if (mode === 'replace') {
        editorRef.current.innerHTML = cleanHtml;
      } else {
        editorRef.current.focus();
        restoreSelection();
        const inserted = document.execCommand('insertHTML', false, cleanHtml);
        if (!inserted) {
          editorRef.current.innerHTML += cleanHtml;
        }
      }
      syncEditorState();
      setEmmaStatusMsg(mode === 'replace' ? 'Replaced story body with Emma’s HTML!' : 'Inserted HTML into your story!');
    }
  };

  const extractHtmlSnippet = (text = '') => {
    const match = String(text).match(/```html\s*([\s\S]*?)```/i);
    return match ? match[1].trim() : null;
  };

  const handleSendToEmma = async (overrideText = null) => {
    const prompt = String(overrideText ?? emmaInput).trim();
    if (!prompt || emmaLoading || !isAdmin) return;
    if (overrideText === null) setEmmaInput('');
    setEmmaStatusMsg('');

    const nextMessages = [...emmaMessages, { role: 'user', text: prompt }];
    setEmmaMessages(nextMessages);
    setEmmaLoading(true);

    try {
      const currentBodyPlain = stripHtmlToText(htmlContent).slice(0, 1800);
      const systemPrompt = [
        'You are Emma, the witty British editorial co-writer for The Veggie Vault.',
        'You are assisting an Admin author inside the Story Editorial Studio.',
        `Story Title: ${title || '(Untitled yet)'}`,
        recipe ? `Linked Recipe: ${recipe.title}` : 'Standalone Story (not tied to a single recipe).',
        `Current Draft Excerpt: ${currentBodyPlain || '(Empty draft)'}`,
        'RULES:',
        '- Provide helpful writing suggestions, hooks, outlines, or rich HTML sections (using clean tags like <h2>, <h3>, <p>, <ul>, <li>, <blockquote>, <strong>, <em>).',
        '- Whenever you provide HTML meant to go into the story, wrap ONLY the insertable HTML inside a ```html ... ``` code block so the author can insert it with one click.',
        '- Never include <script>, <style>, or inline event handlers.',
      ].join('\n');

      const apiHistory = nextMessages.map((m) => ({
        role: m.role,
        parts: [{ text: m.text }],
      }));
      const reply = await sendChatMessage(apiHistory, systemPrompt, {
        purpose: 'free_chat',
      });
      setEmmaMessages((prev) => [...prev, { role: 'model', text: reply }]);
      setTimeout(() => {
        emmaScrollRef.current?.scrollTo({
          top: emmaScrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }, 60);
    } catch (err) {
      setEmmaMessages((prev) => [
        ...prev,
        { role: 'model', text: err?.message || 'Sorry love, I hit a snag. Try again!' },
      ]);
    } finally {
      setEmmaLoading(false);
    }
  };

  const handleEmmaGenerateVisual = async (target = 'inline') => {
    const prompt = String(emmaVisualPrompt || title || recipe?.title || '').trim();
    if (!prompt || emmaVisualLoading || !isAdmin) return;

    setEmmaVisualLoading(true);
    setEmmaStatusMsg('');
    setError(null);
    try {
      const fullPrompt = `Editorial whole-food plant-based culinary & lifestyle photography for a magazine story: ${prompt}. Warm natural lighting, crisp composition, no text or watermarks.`;
      const genRes = await api.aiGenerateImage(fullPrompt);
      const rawBase64 = genRes?.imageBase64;
      if (!rawBase64) throw new Error('Image generation returned no image.');

      const dataUrl = String(rawBase64).startsWith('data:image/')
        ? rawBase64
        : `data:image/jpeg;base64,${rawBase64}`;

      const uploadRes = await api.uploadStoryImage(dataUrl, target === 'cover' ? 'cover' : 'inline');
      if (!uploadRes?.success || !uploadRes.imageUrl) {
        throw new Error(uploadRes?.message || 'Could not upload generated visual.');
      }

      if (target === 'cover') {
        setCoverImagePath(uploadRes.imageUrl);
        setEmmaStatusMsg('Generated & set as Story Cover Image!');
      } else {
        const fullImgUrl = resolveStoryAssetUrl(uploadRes.imageUrl);
        const safeAlt = prompt.replace(/"/g, '&quot;').slice(0, 120);
        handleInsertHtmlFromEmma(`<figure><img src="${fullImgUrl}" alt="${safeAlt}" /></figure><p><br></p>`, 'insert');
        setEmmaStatusMsg('Generated & inserted visual into your story!');
      }
    } catch (err) {
      setError(err?.message || 'Could not generate story visual.');
    } finally {
      setEmmaVisualLoading(false);
    }
  };

  const handleSubmit = async (targetStatus = 'published') => {
    if (isSubmitting || isUploadingCover || isUploadingInline) return;
    setError(null);

    const currentHtml = !isHtmlSourceMode && editorRef.current ? editorRef.current.innerHTML : htmlContent;
    const plainText = stripHtmlToText(currentHtml);
    const trimmedTitle = title.trim();

    if (trimmedTitle.length < 4) {
      setError('Please enter a story headline (at least 4 characters).');
      return;
    }

    if (plainText.length < 20) {
      setError('Please write at least a sentence or two in your story body before saving.');
      return;
    }

    const recipeId = initialStory?.recipeId || initialStory?.recipe_id || recipe?.id || null;
    if (!recipeId && !allowStandalone && !isAdmin) {
      setError('Missing linked recipe ID.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        id: initialStory?.id,
        recipe_id: recipeId ? Number(recipeId) : null,
        title: trimmedTitle,
        excerpt: excerpt.trim() || generateExcerptFromHtml(currentHtml),
        cover_image: coverImagePath || null,
        content_html: currentHtml,
        status: targetStatus,
      };

      const res = isEditing
        ? await api.updateStory(payload)
        : await api.createStory(payload);

      if (res?.success) {
        if (onSaved) {
          onSaved(res);
        }
      } else {
        throw new Error(res?.message || 'Could not save your story.');
      }
    } catch (err) {
      setError(err?.message || 'Failed to save story. Please check your text and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const { words, minutes } = computeWordCountAndReadTime(htmlContent);
  const recipeTitle = recipe?.title || initialStory?.recipeTitle || (allowStandalone || isAdmin ? 'Standalone Vault Story' : 'this recipe');
  const recipeFallbackCover = recipe?.imageUrl || recipe?.image_url || initialStory?.recipeImageUrl;
  const activeCoverPreview = coverImagePath
    ? resolveStoryAssetUrl(coverImagePath)
    : (recipeFallbackCover ? resolveStoryAssetUrl(recipeFallbackCover) : null);

  return (
    <div
      className="story-editor-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="story-editor-heading"
      onClick={() => {
        if (!isSubmitting && !isUploadingCover && !isUploadingInline) onClose();
      }}
    >
      <div
        className={`story-editor-modal ${emmaOpen ? 'story-editor-modal--with-emma' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="story-editor-header">
          <div className="story-editor-header-text">
            <span className="story-editor-kicker">📖 The Veggie Vault Editorial Studio</span>
            <h2 id="story-editor-heading" className="story-editor-title">
              {isEditing ? 'Edit Your Recipe Story' : 'Write a Recipe Story'}
            </h2>
            <p className="story-editor-subtitle">
              Linked to recipe: <strong>{recipeTitle}</strong>
            </p>
          </div>
          <div className="story-editor-header-actions">
            {isAdmin && (
              <button
                type="button"
                className={`story-emma-toggle-btn ${emmaOpen ? 'active' : ''}`}
                onClick={() => setEmmaOpen((prev) => !prev)}
                disabled={isSubmitting}
              >
                👩‍🍳 {emmaOpen ? 'Hide Emma' : 'Ask Emma'}
              </button>
            )}
            <button
              type="button"
              className="story-editor-close-btn"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Close Story Editor"
            >
              ✕
            </button>
          </div>
        </header>

        <div className={`story-editor-workspace ${emmaOpen ? 'with-emma' : ''}`}>
        <div className="story-editor-form">
          {error && (
            <div className="story-editor-error" role="alert">
              ⚠️ {error}
            </div>
          )}

          {/* 1. Headline */}
          <div className="story-editor-field">
            <label htmlFor="story-headline-input" className="story-editor-label">
              1. Story Headline <span className="story-editor-req">*</span>
            </label>
            <input
              id="story-headline-input"
              type="text"
              className="story-editor-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder={`e.g., Sunday Family Dinner with ${recipeTitle}`}
              disabled={isSubmitting}
            />
          </div>

          {/* 2. Cover Image Upload */}
          <div className="story-editor-field">
            <div className="story-editor-label-row">
              <span className="story-editor-label">2. Hero Cover Image</span>
              <span className="story-editor-hint">
                {coverImagePath
                  ? 'Custom cover photo uploaded (EXIF stripped & AI-verified)'
                  : 'Defaults to the linked recipe photo if none uploaded'}
              </span>
            </div>

            <div className="story-editor-cover-row">
              {activeCoverPreview && (
                <div className="story-editor-cover-preview">
                  <img src={activeCoverPreview} alt="Cover preview" />
                  <span className="story-editor-cover-badge">
                    {coverImagePath ? '📸 Custom Cover' : '🍽️ Recipe Cover Fallback'}
                  </span>
                </div>
              )}

              <div className="story-editor-cover-actions">
                <label className="story-editor-upload-btn">
                  {isUploadingCover ? '🛡️ Checking & Uploading...' : '📸 Upload Cover Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleCoverUpload}
                    disabled={isUploadingCover || isSubmitting}
                    hidden
                  />
                </label>

                {coverImagePath && (
                  <button
                    type="button"
                    className="story-editor-remove-cover-btn"
                    onClick={() => setCoverImagePath('')}
                    disabled={isUploadingCover || isSubmitting}
                  >
                    Use Recipe Photo Instead
                  </button>
                )}
                <small className="story-editor-cover-note">
                  Used as the blog banner and Open Graph social preview card (`og:image`).
                </small>
              </div>
            </div>
          </div>

          {/* 3. Rich-Text Body Editor */}
          <div className="story-editor-field">
            <div className="story-editor-label-row">
              <span className="story-editor-label">
                3. Your Story <span className="story-editor-req">*</span>
              </span>
              <span className="story-editor-stats-pill">
                📝 {words} {words === 1 ? 'word' : 'words'} · 📖 ~{minutes} min read
              </span>
            </div>

            <div className="story-richtext-shell">
              <div className="story-richtext-toolbar" role="toolbar" aria-label="Formatting options">
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleFormatBlock('P')}
                  title="Normal Paragraph"
                >
                  P
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleFormatBlock('H2')}
                  title="Section Heading (H2)"
                >
                  H2
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleFormatBlock('H3')}
                  title="Subheading (H3)"
                >
                  H3
                </button>

                <span className="story-tool-divider" aria-hidden="true" />

                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runExecCommand('bold')}
                  title="Bold"
                >
                  <strong>B</strong>
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runExecCommand('italic')}
                  title="Italic"
                >
                  <em>I</em>
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runExecCommand('underline')}
                  title="Underline"
                >
                  <u>U</u>
                </button>

                <span className="story-tool-divider" aria-hidden="true" />

                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleFormatBlock('BLOCKQUOTE')}
                  title="Blockquote"
                >
                  ❝ Quote
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runExecCommand('insertUnorderedList')}
                  title="Bulleted List"
                >
                  • List
                </button>
                <button
                  type="button"
                  className="story-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runExecCommand('insertOrderedList')}
                  title="Numbered List"
                >
                  1. List
                </button>

                <span className="story-tool-divider" aria-hidden="true" />

                <button
                  type="button"
                  className={`story-tool-btn ${showLinkInput ? 'active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    saveSelection();
                  }}
                  onClick={() => {
                    setShowYoutubeInput(false);
                    setShowLinkInput((prev) => !prev);
                  }}
                  title="Insert Link"
                >
                  🔗 Link
                </button>

                <label
                  className="story-tool-btn story-tool-upload-btn"
                  onMouseDown={() => saveSelection()}
                  title="Upload & insert an inline photo"
                >
                  {isUploadingInline ? '⏳ Uploading...' : '🖼️ Add Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleInlineImageUpload}
                    disabled={isUploadingInline || isSubmitting}
                    hidden
                  />
                </label>

                <button
                  type="button"
                  className={`story-tool-btn story-tool-slider-btn ${showSliderBuilder ? 'active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    saveSelection();
                  }}
                  onClick={() => {
                    setShowLinkInput(false);
                    setShowYoutubeInput(false);
                    setShowSliderBuilder((prev) => !prev);
                  }}
                  disabled={isHtmlSourceMode}
                  title="Insert a multi-image slider / carousel"
                >
                  🎞️ Slider
                </button>

                <button
                  type="button"
                  className={`story-tool-btn story-tool-youtube-btn ${showYoutubeInput ? 'active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    saveSelection();
                  }}
                  onClick={() => {
                    setShowLinkInput(false);
                    setShowSliderBuilder(false);
                    setShowYoutubeInput((prev) => !prev);
                  }}
                  disabled={isHtmlSourceMode}
                  title="Embed a YouTube video"
                >
                  ▶️ YouTube
                </button>

                {!isHtmlSourceMode && (
                  <>
                    <span className="story-tool-divider" aria-hidden="true" />
                    <button
                      type="button"
                      className="story-tool-btn story-tool-block-btn"
                      onClick={() => handleMoveActiveBlock('up')}
                      disabled={!hasActiveBlock}
                      title="Move selected block up"
                      aria-label="Move selected section up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="story-tool-btn story-tool-block-btn"
                      onClick={() => handleMoveActiveBlock('down')}
                      disabled={!hasActiveBlock}
                      title="Move selected block down"
                      aria-label="Move selected section down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="story-tool-btn story-tool-block-btn danger"
                      onClick={handleRemoveActiveBlock}
                      disabled={!hasActiveBlock}
                      title="Remove selected block (heading, paragraph, image, or slider)"
                      aria-label="Remove selected section"
                    >
                      🗑️
                    </button>
                  </>
                )}

                {isAdmin && (
                  <>
                    <span className="story-tool-divider" aria-hidden="true" />
                    <button
                      type="button"
                      className={`story-tool-btn story-tool-html-btn ${isHtmlSourceMode ? 'active' : ''}`}
                      onClick={handleToggleHtmlSourceMode}
                      title={isHtmlSourceMode ? 'Switch back to Visual Rich-Text Editor' : 'Switch to Raw HTML Mode (or paste HTML directly in editor)'}
                    >
                      {isHtmlSourceMode ? '👁️ Visual' : '</> HTML'}
                    </button>
                  </>
                )}
              </div>

              {showLinkInput && (
                <div className="story-link-bar">
                  <input
                    type="url"
                    className="story-link-input"
                    value={linkUrlDraft}
                    onChange={(e) => setLinkUrlDraft(e.target.value)}
                    placeholder="https://example.com"
                  />
                  <button
                    type="button"
                    className="story-link-apply-btn"
                    onClick={handleInsertLink}
                  >
                    Insert Link
                  </button>
                  <button
                    type="button"
                    className="story-link-cancel-btn"
                    onClick={() => setShowLinkInput(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {showSliderBuilder && (
                <div className="story-slider-builder-bar">
                  <div className="story-slider-builder-top">
                    <label className={`story-slider-upload-btn ${isUploadingSlider ? 'disabled' : ''}`}>
                      {isUploadingSlider ? '⏳ Uploading...' : '➕ Add Images (2+)'}
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleSliderFilesUpload}
                        disabled={isUploadingSlider || isSubmitting}
                        hidden
                      />
                    </label>
                    <div className="story-slider-builder-actions">
                      <button
                        type="button"
                        className="story-link-apply-btn"
                        onClick={handleInsertSlider}
                        disabled={sliderDraftImages.length < 2 || isUploadingSlider}
                      >
                        Insert Slider ({sliderDraftImages.length})
                      </button>
                      <button
                        type="button"
                        className="story-link-cancel-btn"
                        onClick={() => {
                          setShowSliderBuilder(false);
                          setSliderDraftImages([]);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  {sliderDraftImages.length > 0 && (
                    <div className="story-slider-draft-strip">
                      {sliderDraftImages.map((img, idx) => (
                        <div key={img.id} className="story-slider-draft-item">
                          <img src={img.url} alt={`Slide ${idx + 1}`} />
                          <div className="story-slider-draft-controls">
                            <button
                              type="button"
                              onClick={() => handleMoveSliderDraft(idx, -1)}
                              disabled={idx === 0}
                              aria-label="Move slide left"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveSliderDraft(idx, 1)}
                              disabled={idx === sliderDraftImages.length - 1}
                              aria-label="Move slide right"
                            >
                              →
                            </button>
                            <button
                              type="button"
                              className="remove"
                              onClick={() =>
                                setSliderDraftImages((prev) => prev.filter((item) => item.id !== img.id))
                              }
                              aria-label="Remove slide"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {showYoutubeInput && (
                <div className="story-link-bar story-youtube-bar">
                  <input
                    type="url"
                    className="story-link-input"
                    value={youtubeUrlDraft}
                    onChange={(e) => setYoutubeUrlDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleInsertYoutube(e);
                      }
                    }}
                    placeholder="Paste YouTube URL (e.g., https://www.youtube.com/watch?v=... or https://youtu.be/...)"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="story-link-apply-btn story-youtube-apply-btn"
                    onClick={handleInsertYoutube}
                  >
                    ▶️ Embed Video
                  </button>
                  <button
                    type="button"
                    className="story-link-cancel-btn"
                    onClick={() => {
                      setShowYoutubeInput(false);
                      setYoutubeUrlDraft('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {isAdmin && isHtmlSourceMode ? (
                <textarea
                  className="story-html-source-textarea"
                  value={htmlContent}
                  onChange={(e) => setHtmlContent(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="<h2>Heading</h2>\n<p>Paste or write raw HTML here...</p>"
                  aria-label="Story raw HTML source"
                />
              ) : (
                <div
                  ref={editorRef}
                  className="story-richtext-canvas"
                  contentEditable={!isSubmitting}
                  suppressContentEditableWarning
                  onInput={() => {
                    syncCleanEditorHtml();
                    const sel = window.getSelection();
                    if (sel?.anchorNode) selectBlockElement(sel.anchorNode);
                  }}
                  onClick={(e) => {
                    selectBlockElement(e.target);
                  }}
                  onPaste={handleEditorPaste}
                  onKeyUp={() => {
                    saveSelection();
                    const sel = window.getSelection();
                    if (sel?.anchorNode) selectBlockElement(sel.anchorNode);
                  }}
                  onMouseUp={() => {
                    saveSelection();
                  }}
                  onBlur={saveSelection}
                  aria-label="Story rich text body"
                />
              )}
            </div>
          </div>

          {/* 4. Excerpt / Summary */}
          <div className="story-editor-field">
            <div className="story-editor-label-row">
              <label htmlFor="story-excerpt-input" className="story-editor-label">
                4. Short Excerpt / Social Preview Summary
              </label>
              <button
                type="button"
                className="story-auto-excerpt-btn"
                onClick={handleAutoExcerpt}
                disabled={isSubmitting}
              >
                ✨ Auto-Fill from Opening Paragraph
              </button>
            </div>
            <textarea
              id="story-excerpt-input"
              className="story-editor-textarea"
              rows={2}
              maxLength={320}
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="Optional — leave blank to auto-generate from your opening paragraph for story cards and Open Graph social previews."
              disabled={isSubmitting}
            />
            <span className="story-editor-char-count">{excerpt.length} / 320 characters</span>
          </div>

          {/* Actions */}
          <footer className="story-editor-footer">
            <button
              type="button"
              className="story-editor-cancel-btn"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>

            <div className="story-editor-submit-group">
              <button
                type="button"
                className="story-editor-draft-btn"
                onClick={() => handleSubmit('draft')}
                disabled={isSubmitting || isUploadingCover || isUploadingInline}
              >
                {isSubmitting ? 'Saving...' : 'Save Draft'}
              </button>
              <button
                type="button"
                className="story-editor-publish-btn"
                onClick={() => handleSubmit('published')}
                disabled={isSubmitting || isUploadingCover || isUploadingInline}
              >
                {isSubmitting ? 'Publishing...' : 'Publish'}
              </button>
            </div>
          </footer>
        </div>

        {isAdmin && emmaOpen && (
          <aside className="story-emma-drawer" aria-label="Emma Story Studio">
            <div className="story-emma-drawer-head">
              <div>
                <strong>👩‍🍳 Emma Story Studio</strong>
                <span>Admin AI Co-Writer · HTML &amp; Visuals</span>
              </div>
              {emmaMessages.length > 0 && (
                <button
                  type="button"
                  className="story-emma-clear-btn"
                  onClick={() => {
                    setEmmaMessages([]);
                    setEmmaStatusMsg('');
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="story-emma-quick-chips">
              <button
                type="button"
                className="story-emma-chip"
                disabled={emmaLoading}
                onClick={() =>
                  handleSendToEmma(
                    'Suggest a compelling 4-section outline and 3 catchy headline ideas for this story.'
                  )
                }
              >
                📝 Outline
              </button>
              <button
                type="button"
                className="story-emma-chip"
                disabled={emmaLoading}
                onClick={() =>
                  handleSendToEmma(
                    'Write a complete, engaging HTML story draft with <h2> headings, <p> paragraphs, and a <blockquote> tip callout box based on my headline and topic.'
                  )
                }
              >
                ✨ Draft Full Story
              </button>
              <button
                type="button"
                className="story-emma-chip"
                disabled={emmaLoading}
                onClick={() =>
                  handleSendToEmma(
                    'Write a punchy, warm HTML intro hook (<p>...</p>) for this story.'
                  )
                }
              >
                🪝 Improve Intro
              </button>
              <button
                type="button"
                className="story-emma-chip"
                disabled={emmaLoading}
                onClick={() =>
                  handleSendToEmma(
                    'Create a helpful HTML tip callout box (<blockquote>...</blockquote>) that fits this story.'
                  )
                }
              >
                💡 Callout Box
              </button>
            </div>

            {emmaStatusMsg && (
              <div className="story-emma-status" role="status">
                ✅ {emmaStatusMsg}
              </div>
            )}

            <div className="story-emma-messages" ref={emmaScrollRef}>
              {emmaMessages.length === 0 ? (
                <div className="story-emma-empty">
                  Ask Emma for writing ideas, full HTML sections, callout boxes, or generate custom editorial visuals below.
                </div>
              ) : (
                emmaMessages.map((msg, idx) => {
                  const htmlSnippet = msg.role === 'model' ? extractHtmlSnippet(msg.text) : null;
                  return (
                    <div
                      key={idx}
                      className={`story-emma-msg ${msg.role === 'user' ? 'user' : 'model'}`}
                    >
                      {msg.role === 'user' ? (
                        <div>{msg.text}</div>
                      ) : (
                        <>
                          <EmmaMarkdown content={msg.text} />
                          {htmlSnippet && (
                            <div className="story-emma-html-actions">
                              <button
                                type="button"
                                className="story-emma-insert-btn"
                                onClick={() => handleInsertHtmlFromEmma(htmlSnippet, 'insert')}
                              >
                                ➕ Insert HTML
                              </button>
                              <button
                                type="button"
                                className="story-emma-replace-btn"
                                onClick={() => handleInsertHtmlFromEmma(htmlSnippet, 'replace')}
                              >
                                🔄 Replace Body
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )}
              {emmaLoading && (
                <div className="story-emma-msg model">
                  <em>Emma is writing...</em>
                </div>
              )}
            </div>

            <form
              className="story-emma-chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleSendToEmma();
              }}
            >
              <input
                type="text"
                className="story-emma-chat-input"
                placeholder="Ask Emma to write, rewrite, or format HTML..."
                value={emmaInput}
                onChange={(e) => setEmmaInput(e.target.value)}
                disabled={emmaLoading}
              />
              <button
                type="submit"
                className="forge-sleek-send-btn"
                disabled={emmaLoading || !emmaInput.trim()}
                aria-label={emmaLoading ? 'Sending...' : 'Send to Emma'}
                title={emmaLoading ? 'Sending...' : 'Send to Emma'}
              >
                {emmaLoading ? (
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
            </form>

            <div className="story-emma-visual-box">
              <div className="story-emma-visual-title">🎨 Generate Story Visual</div>
              <input
                type="text"
                className="story-emma-visual-input"
                placeholder="Describe image (e.g., rustic bowl of roasted veggies)..."
                value={emmaVisualPrompt}
                onChange={(e) => setEmmaVisualPrompt(e.target.value)}
                disabled={emmaVisualLoading}
              />
              <div className="story-emma-visual-actions">
                <button
                  type="button"
                  className="story-emma-visual-btn"
                  onClick={() => handleEmmaGenerateVisual('inline')}
                  disabled={emmaVisualLoading}
                >
                  {emmaVisualLoading ? 'Generating...' : '🖼️ Insert Visual'}
                </button>
                <button
                  type="button"
                  className="story-emma-visual-btn secondary"
                  onClick={() => handleEmmaGenerateVisual('cover')}
                  disabled={emmaVisualLoading}
                >
                  🎨 Set Cover
                </button>
              </div>
            </div>
          </aside>
        )}
        </div>
      </div>
    </div>
  );
};

const StoryEditorModal = ({ isOpen, onClose, recipe, initialStory = null, allowStandalone = false, onSaved }) => {
  if (!isOpen) return null;
  const modalKey = `${initialStory?.id || 'new'}-${recipe?.id || initialStory?.recipeId || 0}`;
  return (
    <StoryEditorInner
      key={modalKey}
      recipe={recipe}
      initialStory={initialStory}
      allowStandalone={allowStandalone}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

export default StoryEditorModal;
