function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, timeoutMs);

    function finish() {
      setTimeout(resolve, 1200);
    }

    function listener(updatedId, info, updatedTab) {
      if (
        updatedId === tabId &&
        info.status === 'complete' &&
        updatedTab?.url &&
        !updatedTab.url.startsWith('about:')
      ) {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        finish();
      }
    }

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        clearTimeout(timer);
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (
        tab &&
        tab.status === 'complete' &&
        tab.url &&
        !tab.url.startsWith('about:')
      ) {
        clearTimeout(timer);
        resolve();
      } else {
        chrome.tabs.onUpdated.addListener(listener);
      }
    });
  });
}

function normalizeHost(hostname) {
  const clean = hostname.replace(/^www\./, '').toLowerCase();
  if (clean === 'chat.openai.com') return 'chatgpt.com';
  return clean;
}

async function findOrCreateTabForUrl(targetUrl, onStatus) {
  let targetHost = '';
  try {
    targetHost = normalizeHost(new URL(targetUrl).hostname);
  } catch {
    throw new Error('Invalid URL: ' + targetUrl);
  }

  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((t) => {
    if (!t.url) return false;
    try {
      const h = normalizeHost(new URL(t.url).hostname);
      return h === targetHost || h.endsWith('.' + targetHost);
    } catch {
      return false;
    }
  });

  if (existing && existing.id) {
    onStatus('Found open browser tab, checking readiness...');
    if (existing.discarded) {
      onStatus('Waking up sleeping browser tab...');
      await chrome.tabs.reload(existing.id);
    }
    await waitForTabComplete(existing.id);
    return { tabId: existing.id, created: false };
  }

  onStatus('Opening AI website tab...');
  const created = await chrome.tabs.create({ url: targetUrl, active: false });
  if (!created || !created.id) {
    throw new Error('Could not open tab for ' + targetUrl);
  }
  await waitForTabComplete(created.id);
  return { tabId: created.id, created: true };
}

/**
 * Phase 1 (fast): Runs in page MAIN world so React, ProseMirror, Lexical,
 * and Quill see genuine events. Finds composer, injects prompt, clicks enabled Send,
 * verifies submission cleared the box or triggered streaming, and returns fast.
 */
async function submitPromptInTabScript(promptText, provider) {
  function isNonMessageContainer(el) {
    return Boolean(
      el.closest('form, textarea, [contenteditable="true"], nav, header, aside, footer'),
    );
  }

  function findVisible(selectors, root = document) {
    for (const sel of selectors) {
      let nodes;
      try {
        nodes = root.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const disabledAttr =
          el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
        if (
          !disabledAttr &&
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none'
        ) {
          return el;
        }
      }
    }
    return null;
  }

  async function waitForPromptBox(selectors, maxWaitMs = 9000) {
    const started = Date.now();
    while (Date.now() - started < maxWaitMs) {
      for (const sel of selectors) {
        const nodes = document.querySelectorAll(sel);
        for (const el of nodes) {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          if (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none'
          ) {
            return el;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    return null;
  }

  function getResponseSelectors(prov) {
    switch (prov) {
      case 'chatgpt':
        return [
          '[data-message-author-role="assistant"]',
          'article[data-turn="assistant"]',
          '[data-testid^="conversation-turn"]',
        ];
      case 'claude':
        return [
          '[data-testid="chat-message-content"]',
          '.font-claude-response',
          '.standard-markdown',
          '.font-claude-message',
        ];
      case 'meta':
        return [
          '[data-testid*="assistant" i]',
          '[data-message-author-role="assistant"]',
          'main [role="article"]',
          'main [class*="markdown" i]',
          'main div[dir="auto"]',
        ];
      case 'gemini':
        return [
          'model-response',
          'model-response message-content',
          'model-response .markdown',
        ];
      case 'perplexity':
        return ['.prose'];
      case 'deepseek':
        return ['.ds-markdown'];
      case 'grok':
        return [
          '.response-content-markdown',
          '.message-bubble .markdown',
          '.markdown',
        ];
      default:
        return [
          '[data-message-author-role="assistant"]',
          '.prose',
          '.markdown',
          'main article',
        ];
    }
  }

  function expandMetaTurnContainer(node, sel, cleanPrompt) {
    if (sel !== 'main div[dir="auto"]') return node;
    let cur = node;
    for (let depth = 0; depth < 3; depth += 1) {
      const parent = cur.parentElement;
      if (!parent || parent.tagName === 'MAIN' || parent.tagName === 'BODY') break;
      if (parent.querySelector('form, textarea, [contenteditable="true"], [data-message-author-role="user"]')) {
        break;
      }
      const directChildMatchesPrompt = Array.from(parent.children).some(
        (child) => (child.innerText || child.textContent || '').trim() === cleanPrompt,
      );
      if (directChildMatchesPrompt) break;
      const hasRichChild = Boolean(parent.querySelector('pre, img, code-block, .cm-editor'));
      if (hasRichChild) {
        cur = parent;
        break;
      }
      cur = parent;
    }
    return cur;
  }

  function getLatestTurnSnapshot(selectors, sentPrompt) {
    const cleanPrompt = sentPrompt.trim();
    for (const sel of selectors) {
      const nodes = Array.from(document.querySelectorAll(sel)).filter((node) => {
        if (isNonMessageContainer(node)) return false;
        if (
          sel === '[data-testid^="conversation-turn"]' &&
          node.querySelector('[data-message-author-role="user"]')
        ) {
          return false;
        }
        return true;
      });
      if (nodes.length === 0) continue;
      const last = expandMetaTurnContainer(nodes[nodes.length - 1], sel, cleanPrompt);
      const txt = (last.innerText || last.textContent || '').trim();
      const hasMedia = Boolean(last.querySelector('pre, img, canvas'));
      return {
        count: nodes.length,
        text: txt === cleanPrompt && !hasMedia ? '' : txt,
      };
    }
    return { count: 0, text: '' };
  }

  function getBoxText(el) {
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return (el.value || '').trim();
    }
    return (el.innerText || el.textContent || '').trim();
  }

  function setInputValue(el, text) {
    el.focus();

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return getBoxText(el).includes(text.trim());
    }

    try {
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch {
      // Ignore selection error
    }

    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      el.dispatchEvent(pasteEvent);
    } catch {
      // ClipboardEvent blocked or failed
    }

    if (getBoxText(el).includes(text.trim())) {
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertFromPaste',
          data: text,
        }),
      );
      return true;
    }

    try {
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, text);
    } catch {
      // Fallback
    }

    if (getBoxText(el).includes(text.trim())) {
      return true;
    }

    try {
      el.dispatchEvent(
        new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }),
      );
    } catch {
      // Ignore
    }

    if (!getBoxText(el).includes(text.trim())) {
      el.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      el.appendChild(p);
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }),
      );
    }

    return getBoxText(el).length > 0;
  }

  const inputSelectors = [
    '#prompt-textarea',
    'div.ProseMirror[contenteditable="true"]',
    'div[data-lexical-editor="true"]',
    'rich-textarea .ql-editor',
    'div.ql-editor[contenteditable="true"]',
    'textarea[placeholder]',
    'textarea',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
  ];

  const inputEl = await waitForPromptBox(inputSelectors, 9000);
  if (!inputEl) {
    const title = (document.title || '').toLowerCase();
    const bodySample = (document.body?.innerText || '').slice(0, 700).toLowerCase();
    const needsCheck =
      title.includes('just a moment') ||
      title.includes('security') ||
      bodySample.includes('verify you are human') ||
      bodySample.includes('cloudflare');
    const needsLogin =
      bodySample.includes('log in') ||
      bodySample.includes('sign in') ||
      bodySample.includes('sign up');

    return {
      ok: false,
      needsFocus: false,
      error: needsCheck
        ? 'Site is showing a human verification check. Open the tab once, complete it, and click Retry.'
        : needsLogin
          ? 'Please sign in on this AI website tab once, then click Retry.'
          : 'Could not find the prompt box on this page. Open the tab to check it, then click Retry.',
    };
  }

  const responseSelectors = getResponseSelectors(provider);
  const before = getLatestTurnSnapshot(responseSelectors, promptText);

  const typed = setInputValue(inputEl, promptText);
  if (!typed) {
    return {
      ok: false,
      needsFocus: true,
      error: 'Could not type into prompt box while tab was in background.',
    };
  }

  const sendSelectors = [
    'button#composer-submit-button:not([disabled]):not([aria-disabled="true"])',
    'button[data-testid="send-button"]:not([disabled]):not([aria-disabled="true"])',
    'button.send-button:not([disabled]):not([aria-disabled="true"])',
    'button[aria-label*="Send" i]:not([disabled]):not([aria-disabled="true"])',
    '[role="button"][aria-label*="Send" i]:not([disabled]):not([aria-disabled="true"])',
    'button[mattooltip*="Send" i]:not([disabled]):not([aria-disabled="true"])',
    'button[aria-label*="Submit" i]:not([disabled]):not([aria-disabled="true"])',
    'button[aria-label*="Ask" i]:not([disabled]):not([aria-disabled="true"])',
    'button[type="submit"]:not([disabled]):not([aria-disabled="true"])',
  ];

  let submitted = false;
  for (const delay of [250, 350, 500]) {
    await new Promise((r) => setTimeout(r, delay));
    const formScope = inputEl.closest('form');
    const sendBtn =
      (formScope && findVisible(sendSelectors, formScope)) ||
      findVisible(sendSelectors);
    if (sendBtn) {
      sendBtn.click();
      submitted = true;
      break;
    }
  }

  if (!submitted) {
    inputEl.focus();
    const enterInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    inputEl.dispatchEvent(new KeyboardEvent('keydown', enterInit));
    inputEl.dispatchEvent(new KeyboardEvent('keypress', enterInit));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', enterInit));
  }

  await new Promise((r) => setTimeout(r, 550));
  const remainingText = getBoxText(inputEl);
  const after = getLatestTurnSnapshot(responseSelectors, promptText);
  const stopVisible = Boolean(
    findVisible([
      'button[data-testid="stop-button"]',
      'button[aria-label*="Stop" i]',
      '.result-streaming',
      '[data-is-streaming="true"]',
    ]),
  );

  if (
    remainingText === promptText.trim() &&
    !stopVisible &&
    after.count <= before.count
  ) {
    return {
      ok: false,
      needsFocus: true,
      error: 'Prompt box did not accept background submit — needs brief active tab focus.',
    };
  }

  return {
    ok: true,
    beforeCount: before.count,
    beforeText: before.text,
  };
}

/**
 * Phase 2 (fast DOM read): Extracts formatted markdown text + clean fenced <pre><code>
 * blocks + open Canvas/Artifact HTML panels so code replies aren't mangled or stripped.
 */
async function pollResponseInTabScript(promptText, provider) {
  function isNonMessageContainer(el) {
    return Boolean(
      el.closest('form, textarea, [contenteditable="true"], nav, header, aside, footer'),
    );
  }

  function findVisible(selectors) {
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return el;
      }
    }
    return null;
  }

  function queryAllDeep(root, selector) {
    const out = [];
    const seen = new Set();
    function walk(scope) {
      if (!scope || typeof scope.querySelectorAll !== 'function') return;
      try {
        for (const el of scope.querySelectorAll(selector)) {
          if (!seen.has(el)) {
            seen.add(el);
            out.push(el);
          }
        }
        for (const host of scope.querySelectorAll('*')) {
          if (host.shadowRoot) {
            walk(host.shadowRoot);
          }
        }
      } catch {
        // Ignore invalid selectors or inaccessible roots
      }
    }
    walk(root);
    return out;
  }

  function inferCodeLanguage(codeEl, preEl, rawCode) {
    const cls = `${codeEl?.className || ''} ${preEl?.className || ''}`;
    const langMatch = /language-([a-z0-9_-]+)/i.exec(cls);
    if (langMatch) return langMatch[1].toLowerCase();
    const txt = (rawCode || codeEl?.textContent || preEl?.textContent || '').trim().toLowerCase();
    if (txt.includes('<!doctype html') || txt.includes('<html') || (txt.includes('<body') && txt.includes('</body>'))) {
      return 'html';
    }
    if (txt.startsWith('<svg') && txt.includes('</svg>')) {
      return 'svg';
    }
    return '';
  }

  function readCodeElementText(preOrEditor) {
    const cmLines = preOrEditor.querySelectorAll('.cm-line');
    if (cmLines.length > 0) {
      return Array.from(cmLines)
        .map((line) => line.textContent || '')
        .join('\n')
        .replace(/^\n+|\n+$/g, '');
    }
    const codeEl = preOrEditor.querySelector('code');
    const source = codeEl || preOrEditor;
    const clone = source.cloneNode(true);
    for (const junk of clone.querySelectorAll('button, [role="button"], .sr-only')) {
      junk.remove();
    }
    return (clone.textContent || '').replace(/^\n+|\n+$/g, '');
  }

  function extractFormattedMessage(rootEl) {
    if (!rootEl) return '';

    const clone = rootEl.cloneNode(true);

    // Replace <pre>, <code-block>, and .cm-editor blocks with fenced markdown before reading text
    const codeContainers = clone.querySelectorAll('pre, code-block, .cm-editor');
    for (const container of codeContainers) {
      if (!container.isConnected) continue;
      if (container.parentElement?.closest('pre, code-block, .cm-editor')) continue;
      const rawCode = readCodeElementText(container);
      if (!rawCode) continue;
      const lang = inferCodeLanguage(container.querySelector('code'), container, rawCode);
      const fenceText = document.createTextNode(
        '\n\n```' + lang + '\n' + rawCode + '\n```\n\n',
      );
      container.replaceWith(fenceText);
    }

    // Remove UI chrome buttons, accessibility labels, avatars, and collapsed thinking headers
    const uiJunkSelectors = [
      'button',
      '.sr-only',
      'bard-avatar',
      'mat-icon',
      '.response-container-header',
      '.model-thoughts',
    ];
    for (const junk of clone.querySelectorAll(uiJunkSelectors.join(', '))) {
      junk.remove();
    }

    let text = (clone.textContent || '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // Capture code blocks inside open Shadow DOMs (e.g. Gemini <code-block>) missed by cloneNode
    const deepBlocks = queryAllDeep(rootEl, 'pre, code-block, .cm-editor');
    for (const block of deepBlocks) {
      if (block.closest('[data-message-author-role="user"], user-query')) continue;
      const rawCode = readCodeElementText(block);
      if (rawCode.length < 12) continue;
      const probe = rawCode.slice(0, 64);
      if (text.includes(probe)) continue;
      const lang = inferCodeLanguage(block.querySelector('code'), block, rawCode);
      text = text
        ? `${text}\n\n\`\`\`${lang}\n${rawCode}\n\`\`\``
        : `\`\`\`${lang}\n${rawCode}\n\`\`\``;
    }

    return text;
  }

  function extractOpenCanvasOrArtifactCode(rootEl) {
    const found = [];
    const seenProbes = new Set();

    function pushCode(lang, code) {
      const cleaned = (code || '').trim();
      if (cleaned.length < 25) return;
      const probe = cleaned.slice(0, 80);
      if (seenProbes.has(probe)) return;
      seenProbes.add(probe);
      let resolvedLang = lang;
      const lower = cleaned.toLowerCase();
      if (!resolvedLang) {
        if (lower.includes('<!doctype html') || lower.includes('<html') || (lower.includes('<body') && lower.includes('</body>'))) {
          resolvedLang = 'html';
        } else if (lower.startsWith('<svg') && lower.includes('</svg>')) {
          resolvedLang = 'svg';
        }
      }
      found.push({ lang: resolvedLang, code: cleaned });
    }

    const canvasSelectors = [
      '[data-testid="canvas-editor"] .cm-content',
      'section [data-testid*="artifact"] pre code',
      '[data-testid*="artifact"] .cm-content',
      '[data-testid*="artifact"] .code-block__code',
      '[class*="artifact" i] pre code',
      '[class*="artifact" i] .cm-content',
      'immersive-editor .cm-content',
      'code-editor .cm-content',
      'code-block pre code',
    ];

    for (const sel of canvasSelectors) {
      const els = queryAllDeep(document, sel);
      if (els.length === 0) continue;
      const last = els[els.length - 1];
      const code = readCodeElementText(last);
      if (code.includes('<') || code.includes('function') || code.includes('{')) {
        pushCode('', code);
      }
    }

    // Check rendered HTML/SVG artifact preview iframes (Claude Artifacts, Canvas, etc.)
    const iframes = queryAllDeep(document, 'iframe[srcdoc]');
    for (const frame of iframes) {
      if (frame.closest('nav, header, aside, footer')) continue;
      const rect = frame.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 80) continue;
      const srcdoc = (frame.getAttribute('srcdoc') || '').trim();
      if (srcdoc.length > 40 && srcdoc.includes('<')) {
        pushCode('', srcdoc);
      }
    }

    // Check standalone large SVG diagrams inside artifacts or response turn
    const svgScopes = [rootEl, ...queryAllDeep(document, '[data-testid*="artifact"], [class*="artifact" i]')].filter(Boolean);
    for (const scope of svgScopes) {
      for (const svg of queryAllDeep(scope, 'svg')) {
        if (svg.closest('button, [role="button"], nav, pre, code-block')) continue;
        const rect = svg.getBoundingClientRect();
        if (rect.width < 140 || rect.height < 140) continue;
        pushCode('svg', svg.outerHTML);
      }
    }

    return found;
  }

  function compressCanvasToDataUrl(canvas) {
    try {
      const webp = canvas.toDataURL('image/webp', 0.82);
      if (webp && webp.startsWith('data:image/webp') && webp.length <= 360000) {
        return webp;
      }
      const jpeg = canvas.toDataURL('image/jpeg', 0.8);
      if (jpeg && jpeg.startsWith('data:image/jpeg') && jpeg.length <= 360000) {
        return jpeg;
      }
    } catch {
      // SecurityError when tainted by cross-origin image without CORS
    }
    return '';
  }

  function imgElementToDataUrl(img) {
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w < 64 || h < 64) return '';
    const maxDim = 860;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    try {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return compressCanvasToDataUrl(canvas);
    } catch {
      return '';
    }
  }

  async function blobUrlOrSameOriginToDataUrl(url) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(url, { credentials: 'include', signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return '';
      const blob = await res.blob();
      if (!blob.type.startsWith('image/') || blob.size > 4_000_000) return '';
      if (typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(blob);
        const maxDim = 860;
        const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
          bmp.close?.();
          return compressCanvasToDataUrl(canvas);
        }
      }
    } catch {
      // Ignore fetch/decode failure
    }
    return '';
  }

  function isContentImage(img) {
    if (img.closest('button, [role="button"], nav, [data-message-author-role="user"], user-query, bard-avatar')) {
      return false;
    }
    const cls = `${img.className || ''} ${img.getAttribute('alt') || ''}`.toLowerCase();
    if (/\b(avatar|profile|logo|icon|favicon|emoji)\b/.test(cls)) return false;
    const rect = img.getBoundingClientRect();
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    if (!img.complete) return false;
    if (nw > 0 && nh > 0) {
      return nw >= 96 && nh >= 96;
    }
    return rect.width >= 96 && rect.height >= 96;
  }

  async function extractResponseImagesMarkdown(rootEl) {
    if (!rootEl) return [];
    const candidates = [...queryAllDeep(rootEl, 'img')];

    // Also inspect sibling image containers inside the same turn wrapper (Gemini/Meta)
    if (rootEl.parentElement && rootEl.parentElement.tagName !== 'MAIN') {
      for (const extra of queryAllDeep(
        rootEl.parentElement,
        'generated-image img, single-image img, [data-testid*="image" i] img',
      )) {
        if (!candidates.includes(extra)) candidates.push(extra);
      }
    }

    const lines = [];
    const seenSrc = new Set();

    for (const img of candidates) {
      if (lines.length >= 4) break;
      if (!isContentImage(img)) continue;
      const rawSrc = (img.currentSrc || img.getAttribute('src') || '').trim();
      if (!rawSrc || seenSrc.has(rawSrc)) continue;
      seenSrc.add(rawSrc);

      const cleanAlt = (img.getAttribute('alt') || 'AI Generated Image')
        .replace(/[\r\n[\]()]/g, ' ')
        .trim()
        .slice(0, 80) || 'AI Generated Image';

      if (rawSrc.startsWith('data:image/')) {
        if (rawSrc.length <= 360000) {
          lines.push(`![${cleanAlt}](${rawSrc})`);
        } else {
          const shrunk = imgElementToDataUrl(img);
          if (shrunk) lines.push(`![${cleanAlt}](${shrunk})`);
        }
        continue;
      }

      let isSameOrigin = false;
      try {
        isSameOrigin = new URL(rawSrc, window.location.href).origin === window.location.origin;
      } catch {
        isSameOrigin = false;
      }

      if (rawSrc.startsWith('blob:') || isSameOrigin) {
        let dataUri = imgElementToDataUrl(img);
        if (!dataUri) {
          dataUri = await blobUrlOrSameOriginToDataUrl(rawSrc);
        }
        if (dataUri) {
          lines.push(`![${cleanAlt}](${dataUri})`);
          continue;
        }
      }

      if (/^https?:\/\//i.test(rawSrc)) {
        const inlineData = imgElementToDataUrl(img);
        lines.push(`![${cleanAlt}](${inlineData || rawSrc})`);
      }
    }

    // Also check large generated <canvas> graphics inside the response
    for (const cvs of queryAllDeep(rootEl, 'canvas')) {
      if (lines.length >= 4) break;
      if (cvs.closest('button, [role="button"], nav')) continue;
      const rect = cvs.getBoundingClientRect();
      if (Math.max(cvs.width, rect.width) < 140 || Math.max(cvs.height, rect.height) < 140) {
        continue;
      }
      const dataUri = compressCanvasToDataUrl(cvs);
      if (dataUri) {
        lines.push(`![Generated Canvas](${dataUri})`);
      }
    }

    return lines;
  }

  function getResponseSelectors(prov) {
    switch (prov) {
      case 'chatgpt':
        return [
          '[data-message-author-role="assistant"]',
          'article[data-turn="assistant"]',
          '[data-testid^="conversation-turn"]',
        ];
      case 'claude':
        return [
          '[data-testid="chat-message-content"]',
          '.font-claude-response',
          '.standard-markdown',
          '.font-claude-message',
        ];
      case 'meta':
        return [
          '[data-testid*="assistant" i]',
          '[data-message-author-role="assistant"]',
          'main [role="article"]',
          'main [class*="markdown" i]',
          'main div[dir="auto"]',
        ];
      case 'gemini':
        return [
          'model-response',
          'model-response message-content',
          'model-response .markdown',
        ];
      case 'perplexity':
        return ['.prose'];
      case 'deepseek':
        return ['.ds-markdown'];
      case 'grok':
        return [
          '.response-content-markdown',
          '.message-bubble .markdown',
          '.markdown',
        ];
      default:
        return [
          '[data-message-author-role="assistant"]',
          '.prose',
          '.markdown',
          'main article',
        ];
    }
  }

  function expandMetaTurnContainer(node, sel, cleanPrompt) {
    if (sel !== 'main div[dir="auto"]') return node;
    let cur = node;
    for (let depth = 0; depth < 3; depth += 1) {
      const parent = cur.parentElement;
      if (!parent || parent.tagName === 'MAIN' || parent.tagName === 'BODY') break;
      if (parent.querySelector('form, textarea, [contenteditable="true"], [data-message-author-role="user"]')) {
        break;
      }
      const directChildMatchesPrompt = Array.from(parent.children).some(
        (child) => (child.innerText || child.textContent || '').trim() === cleanPrompt,
      );
      if (directChildMatchesPrompt) break;
      const hasRichChild = Boolean(parent.querySelector('pre, img, code-block, .cm-editor'));
      if (hasRichChild) {
        cur = parent;
        break;
      }
      cur = parent;
    }
    return cur;
  }

  const cleanPrompt = promptText.trim();
  const selectors = getResponseSelectors(provider);
  let latest = { count: 0, text: '' };
  let newestNode = null;

  for (const sel of selectors) {
    const nodes = Array.from(document.querySelectorAll(sel)).filter((node) => {
      if (isNonMessageContainer(node)) return false;
      if (
        sel === '[data-testid^="conversation-turn"]' &&
        node.querySelector('[data-message-author-role="user"]')
      ) {
        return false;
      }
      return true;
    });
    if (nodes.length === 0) continue;

    // Always inspect ONLY the newest assistant node so an empty/streaming new turn never falls back to old turns
    newestNode = expandMetaTurnContainer(nodes[nodes.length - 1], sel, cleanPrompt);
    let txt = extractFormattedMessage(newestNode);
    if (txt === cleanPrompt) {
      txt = '';
    }
    const imageLines = await extractResponseImagesMarkdown(newestNode);
    if (imageLines.length > 0) {
      const imgBlock = imageLines.join('\n\n');
      txt = txt ? `${txt}\n\n${imgBlock}` : imgBlock;
    }
    latest = { count: nodes.length, text: txt };
    if (txt) break;
  }

  // Append open Canvas / Artifact / iframe[srcdoc] / large SVG blocks if not already in text
  const panelBlocks = extractOpenCanvasOrArtifactCode(newestNode);
  for (const panelCode of panelBlocks) {
    if (!panelCode.code) continue;
    const probe = panelCode.code.slice(0, 60);
    if (latest.text.includes(probe)) continue;
    const fence = '```' + panelCode.lang + '\n' + panelCode.code + '\n```';
    latest.text = latest.text ? `${latest.text}\n\n${fence}` : fence;
  }

  const streaming = Boolean(
    document.querySelector('[data-is-streaming="true"], .result-streaming') ||
      findVisible([
        'button[data-testid="stop-button"]',
        'button[aria-label*="Stop" i]',
        'button[aria-label*="Cancel" i]',
      ]),
  );

  return {
    count: latest.count,
    text: latest.text,
    streaming,
  };
}

let activeJobsCount = 0;
let keepAliveInterval = null;
let focusQueue = Promise.resolve();

function enqueueFocus(task) {
  const next = focusQueue.then(task, task);
  focusQueue = next.catch(() => {});
  return next;
}

function retainServiceWorker() {
  activeJobsCount += 1;
  if (!keepAliveInterval) {
    keepAliveInterval = setInterval(() => {
      chrome.runtime.getPlatformInfo(() => {
        void chrome.runtime.lastError;
      });
    }, 15000);
  }
}

function releaseServiceWorker() {
  activeJobsCount = Math.max(0, activeJobsCount - 1);
  if (activeJobsCount === 0 && keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

async function execSubmitScript(tabId, prompt, provider) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const mainRes = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: submitPromptInTabScript,
        args: [prompt, provider],
      });
      if (mainRes?.[0]?.result) {
        return mainRes[0].result;
      }
    } catch {
      // Fallback to default isolated world or retry after redirect
    }

    try {
      const isoRes = await chrome.scripting.executeScript({
        target: { tabId },
        func: submitPromptInTabScript,
        args: [prompt, provider],
      });
      if (isoRes?.[0]?.result) {
        return isoRes[0].result;
      }
    } catch {
      // Tab may still be mid-redirect
    }

    await sleep(1500);
    await waitForTabComplete(tabId, 6000).catch(() => {});
  }
  return null;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchImageAsCompactDataUrl(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { credentials: 'include', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return url;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) return url;
    const blob = await res.blob();
    if (blob.size > 5_000_000) return url;

    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
      const bmp = await createImageBitmap(blob);
      const maxDim = 860;
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(bmp.width * scale)),
        Math.max(1, Math.round(bmp.height * scale)),
      );
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        bmp.close?.();
        const outBlob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
        if (outBlob.size <= 270000) {
          const b64 = arrayBufferToBase64(await outBlob.arrayBuffer());
          return `data:image/webp;base64,${b64}`;
        }
      }
    }

    if (blob.size <= 270000) {
      const mime = contentType.split(';')[0] || 'image/png';
      const b64 = arrayBufferToBase64(await blob.arrayBuffer());
      return `data:${mime};base64,${b64}`;
    }
  } catch {
    // Keep original URL fallback if fetch/decode fails
  }
  return url;
}

async function hydrateExternalImagesInText(markdownText) {
  if (!markdownText || !markdownText.includes('![')) return markdownText;
  const imgRegex = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
  const matches = Array.from(markdownText.matchAll(imgRegex));
  if (matches.length === 0) return markdownText;

  let updated = markdownText;
  for (const m of matches.slice(0, 4)) {
    const fullMatch = m[0];
    const alt = m[1];
    const url = m[2];
    const resolved = await fetchImageAsCompactDataUrl(url);
    if (resolved && resolved !== url) {
      updated = updated.replace(fullMatch, `![${alt}](${resolved})`);
    }
  }
  return updated;
}

async function runPollOnlyChannel(channel, runId, prompt, emit) {
  const startedAt = Date.now();
  retainServiceWorker();

  try {
    const { tabId } = await findOrCreateTabForUrl(channel.url, () => {});
    const pollRes = (
      await chrome.scripting
        .executeScript({
          target: { tabId },
          func: pollResponseInTabScript,
          args: [prompt || '', channel.provider],
        })
        .catch(() => null)
    )?.[0]?.result;

    if (pollRes && pollRes.text) {
      const hydratedText = await hydrateExternalImagesInText(pollRes.text);
      emit({
        type: 'PROMPTBRIDGE_CHANNEL_DONE',
        runId,
        result: {
          channelId: channel.id,
          channelName: channel.name,
          url: channel.url,
          provider: channel.provider,
          mode: 'browser-bridge',
          status: 'success',
          answer: hydratedText,
          latencyMs: Date.now() - startedAt,
        },
      });
    } else {
      emit({
        type: 'PROMPTBRIDGE_CHANNEL_DONE',
        runId,
        result: {
          channelId: channel.id,
          channelName: channel.name,
          url: channel.url,
          provider: channel.provider,
          mode: 'browser-bridge',
          status: 'error',
          answer: '',
          errorMessage: `No reply found yet on ${channel.name} tab. Open ${channel.name} tab to check if it finished generating.`,
          latencyMs: Date.now() - startedAt,
        },
      });
    }
  } catch (err) {
    emit({
      type: 'PROMPTBRIDGE_CHANNEL_DONE',
      runId,
      result: {
        channelId: channel.id,
        channelName: channel.name,
        url: channel.url,
        provider: channel.provider,
        mode: 'browser-bridge',
        status: 'error',
        answer: '',
        errorMessage:
          err instanceof Error
            ? err.message
            : `Could not read ${channel.name} tab.`,
        latencyMs: Date.now() - startedAt,
      },
    });
  } finally {
    releaseServiceWorker();
  }
}

async function runSingleChannel(channel, runId, prompt, sourceTabId, emit) {
  const startedAt = Date.now();
  retainServiceWorker();

  const sendUpdate = (statusNote, answer = '') => {
    emit({
      type: 'PROMPTBRIDGE_CHANNEL_UPDATE',
      runId,
      result: {
        channelId: channel.id,
        channelName: channel.name,
        url: channel.url,
        provider: channel.provider,
        mode: 'browser-bridge',
        status: 'streaming',
        statusNote,
        answer,
        latencyMs: Date.now() - startedAt,
      },
    });
  };

  const sendError = (errorMessage) => {
    emit({
      type: 'PROMPTBRIDGE_CHANNEL_DONE',
      runId,
      result: {
        channelId: channel.id,
        channelName: channel.name,
        url: channel.url,
        provider: channel.provider,
        mode: 'browser-bridge',
        status: 'error',
        answer: '',
        errorMessage,
        latencyMs: Date.now() - startedAt,
      },
    });
  };

  const sendSuccess = (answer) => {
    emit({
      type: 'PROMPTBRIDGE_CHANNEL_DONE',
      runId,
      result: {
        channelId: channel.id,
        channelName: channel.name,
        url: channel.url,
        provider: channel.provider,
        mode: 'browser-bridge',
        status: 'success',
        answer,
        latencyMs: Date.now() - startedAt,
      },
    });
  };

  try {
    sendUpdate('Finding or opening browser tab...');
    const { tabId } = await findOrCreateTabForUrl(channel.url, sendUpdate);

    sendUpdate(`Typing prompt into ${channel.name}...`);
    let submitRes = await execSubmitScript(tabId, prompt, channel.provider);

    if (submitRes && !submitRes.ok && submitRes.needsFocus) {
      submitRes = await enqueueFocus(async () => {
        sendUpdate(`Focusing ${channel.name} tab briefly to submit prompt...`);
        await chrome.tabs.update(tabId, { active: true });
        await sleep(500);
        const focusedRes = await execSubmitScript(tabId, prompt, channel.provider);
        await chrome.tabs.update(sourceTabId, { active: true }).catch(() => {});
        return focusedRes;
      });
    }

    if (!submitRes || !submitRes.ok) {
      sendError(
        (submitRes && submitRes.error) ||
          `Could not submit prompt on ${channel.name}. Make sure you are signed in.`,
      );
      return;
    }

    sendUpdate(`Prompt sent to ${channel.name} — waiting for reply...`);

    const pollStarted = Date.now();
    const maxWaitMs = 120000;
    let lastText = '';
    let stableTicks = 0;

    while (Date.now() - pollStarted < maxWaitMs) {
      await sleep(1200);
      const pollRes = (
        await chrome.scripting
          .executeScript({
            target: { tabId },
            func: pollResponseInTabScript,
            args: [prompt, channel.provider],
          })
          .catch(() => null)
      )?.[0]?.result;

      if (!pollRes) continue;

      const isNewTurnText =
        pollRes.text &&
        (pollRes.count > submitRes.beforeCount ||
          pollRes.text !== submitRes.beforeText);

      if (isNewTurnText) {
        if (pollRes.text === lastText) {
          stableTicks += 1;
        } else {
          lastText = pollRes.text;
          stableTicks = 0;
          sendUpdate(`Receiving reply from ${channel.name}...`, lastText);
        }

        // Wait cleanly while streaming is active; finish 3.6s after streaming stops or after 24s idle
        if ((!pollRes.streaming && stableTicks >= 3) || stableTicks >= 20) {
          const finalText = await hydrateExternalImagesInText(lastText);
          sendSuccess(finalText);
          return;
        }
      }
    }

    if (lastText) {
      const finalText = await hydrateExternalImagesInText(lastText);
      sendSuccess(finalText);
    } else {
      sendError(
        `Timed out waiting for ${channel.name} to answer. Open the ${channel.name} tab to check if sign-in or captcha is required, or click Check Reply.`,
      );
    }
  } catch (err) {
    sendError(
      err instanceof Error
        ? err.message
        : `Browser automation failed for ${channel.name}.`,
    );
  } finally {
    releaseServiceWorker();
  }
}

function handleMessage(msg, sourceTabId, emit) {
  if (!msg || typeof msg !== 'object') return;
  const { runId, prompt, channels } = msg;
  if (!sourceTabId || !Array.isArray(channels)) {
    emit({
      type: 'PROMPTBRIDGE_DISPATCH_ERROR',
      runId,
      error: 'Invalid dispatch request.',
    });
    return;
  }

  if (msg.type === 'POLL_LATEST_REPLY') {
    for (const channel of channels) {
      void runPollOnlyChannel(channel, runId, prompt, emit);
    }
    return;
  }

  if (msg.type === 'DISPATCH_PROMPT') {
    for (const channel of channels) {
      void runSingleChannel(channel, runId, prompt, sourceTabId, emit);
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'promptbridge') return;
  let disconnected = false;
  const sourceTabId = port.sender?.tab?.id;
  const sourceFrameId = port.sender?.frameId;

  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    disconnected = true;
  });

  const emit = (payload) => {
    if (!disconnected) {
      try {
        port.postMessage(payload);
        return;
      } catch {
        disconnected = true;
      }
    }
    if (sourceTabId) {
      const cb = () => {
        void chrome.runtime.lastError;
      };
      if (typeof sourceFrameId === 'number') {
        chrome.tabs.sendMessage(sourceTabId, payload, { frameId: sourceFrameId }, cb);
      } else {
        chrome.tabs.sendMessage(sourceTabId, payload, cb);
      }
    }
  };

  port.onMessage.addListener((msg) => {
    if (
      !msg ||
      (msg.type !== 'DISPATCH_PROMPT' && msg.type !== 'POLL_LATEST_REPLY')
    ) {
      return;
    }
    handleMessage(msg, sourceTabId, emit);
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (
    !msg ||
    (msg.type !== 'DISPATCH_PROMPT' && msg.type !== 'POLL_LATEST_REPLY')
  ) {
    return false;
  }
  const sourceTabId = sender.tab?.id;
  const sourceFrameId = sender.frameId;

  const emit = (payload) => {
    if (!sourceTabId) return;
    const cb = () => {
      void chrome.runtime.lastError;
    };
    if (typeof sourceFrameId === 'number') {
      chrome.tabs.sendMessage(sourceTabId, payload, { frameId: sourceFrameId }, cb);
    } else {
      chrome.tabs.sendMessage(sourceTabId, payload, cb);
    }
  };

  sendResponse({ started: true });
  handleMessage(msg, sourceTabId, emit);
  return false;
});
