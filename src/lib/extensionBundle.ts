import { buildStoreZip, isValidZipBytes, type ZipEntryBytes } from './zipBuilder';

export const LATEST_EXTENSION_VERSION = '1.0.4';

export const EXTENSION_MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "PromptBridge Browser Connector",
  "version": "1.0.4",
  "description": "Connects your PromptBridge website directly to your open ChatGPT, Claude AI, Meta AI, and custom AI website tabs without API keys.",
  "permissions": [
    "tabs",
    "scripting"
  ],
  "host_permissions": [
    "https://*/*",
    "http://*/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": [
        "https://*/*",
        "http://*/*"
      ],
      "js": ["bridge.js"],
      "run_at": "document_idle",
      "all_frames": true
    }
  ]
}
`;

export const EXTENSION_BRIDGE_JS = `(function () {
  try {
    if (!document.querySelector('meta[name="promptbridge-app"]')) return;
    if (window.__promptBridgeExtensionLoaded) return;
    window.__promptBridgeExtensionLoaded = true;
  } catch {
    return;
  }

  const EXTENSION_VERSION = '1.0.4';
  let port = null;
  let tornDown = false;

  function hasValidRuntime() {
    try {
      return Boolean(
        typeof chrome !== 'undefined' &&
          chrome.runtime &&
          typeof chrome.runtime.id === 'string' &&
          chrome.runtime.id.length > 0,
      );
    } catch {
      return false;
    }
  }

  function targetOrigin() {
    try {
      return window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '*';
    } catch {
      return '*';
    }
  }

  function postToPage(payload) {
    try {
      window.postMessage(payload, targetOrigin());
    } catch {
      try {
        window.postMessage(payload, '*');
      } catch {
        // Ignore cross-window errors
      }
    }
  }

  function cleanupInvalidated(runId) {
    if (!tornDown) {
      tornDown = true;
      port = null;
      try {
        window.removeEventListener('message', onWindowMessage);
      } catch {
        // Ignore
      }
    }
    postToPage({
      type: 'PROMPTBRIDGE_EXTENSION_INVALIDATED',
      runId: typeof runId === 'string' ? runId : undefined,
      error:
        'Browser Connector was updated or reloaded. Refresh this page once (F5) to reconnect.',
    });
  }

  function announceReady() {
    if (!hasValidRuntime()) {
      cleanupInvalidated();
      return;
    }
    postToPage({
      type: 'PROMPTBRIDGE_EXTENSION_READY',
      version: EXTENSION_VERSION,
    });
  }

  function ensurePort() {
    if (!hasValidRuntime()) return null;
    if (port) return port;
    try {
      const nextPort = chrome.runtime.connect({ name: 'promptbridge' });
      nextPort.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (
          msg.type === 'PROMPTBRIDGE_CHANNEL_UPDATE' ||
          msg.type === 'PROMPTBRIDGE_CHANNEL_DONE' ||
          msg.type === 'PROMPTBRIDGE_DISPATCH_ERROR'
        ) {
          postToPage(msg);
        }
      });
      nextPort.onDisconnect.addListener(() => {
        try {
          if (hasValidRuntime()) {
            void chrome.runtime.lastError;
          }
        } catch {
          // Ignore invalidated context errors
        }
        if (port === nextPort) {
          port = null;
        }
      });
      port = nextPort;
      return port;
    } catch {
      port = null;
      return null;
    }
  }

  function onWindowMessage(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'PROMPTBRIDGE_PING') {
      if (!hasValidRuntime()) {
        cleanupInvalidated();
        return;
      }
      ensurePort();
      announceReady();
      return;
    }

    if (data.type === 'PROMPTBRIDGE_DISPATCH') {
      if (!hasValidRuntime()) {
        cleanupInvalidated(data.runId);
        return;
      }

      const activePort = ensurePort();
      if (activePort) {
        try {
          activePort.postMessage({
            type: 'DISPATCH_PROMPT',
            runId: data.runId,
            prompt: data.prompt,
            channels: data.channels,
          });
          postToPage({
            type: 'PROMPTBRIDGE_DISPATCH_ACK',
            runId: data.runId,
          });
          return;
        } catch {
          port = null;
        }
      }

      if (!hasValidRuntime()) {
        cleanupInvalidated(data.runId);
        return;
      }

      try {
        chrome.runtime.sendMessage(
          {
            type: 'DISPATCH_PROMPT',
            runId: data.runId,
            prompt: data.prompt,
            channels: data.channels,
          },
          (reply) => {
            try {
              if (!hasValidRuntime()) {
                cleanupInvalidated(data.runId);
                return;
              }
              if (chrome.runtime.lastError) {
                postToPage({
                  type: 'PROMPTBRIDGE_DISPATCH_ERROR',
                  runId: data.runId,
                  error: chrome.runtime.lastError.message,
                });
                return;
              }
              if (reply && reply.error) {
                postToPage({
                  type: 'PROMPTBRIDGE_DISPATCH_ERROR',
                  runId: data.runId,
                  error: reply.error,
                });
                return;
              }
              postToPage({
                type: 'PROMPTBRIDGE_DISPATCH_ACK',
                runId: data.runId,
              });
            } catch {
              cleanupInvalidated(data.runId);
            }
          },
        );
      } catch (err) {
        if (!hasValidRuntime()) {
          cleanupInvalidated(data.runId);
        } else {
          postToPage({
            type: 'PROMPTBRIDGE_DISPATCH_ERROR',
            runId: data.runId,
            error:
              err instanceof Error
                ? err.message
                : 'Extension connection lost. Refresh page.',
          });
        }
      }
    }
  }

  window.addEventListener('message', onWindowMessage);

  try {
    if (hasValidRuntime()) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (
          msg.type === 'PROMPTBRIDGE_CHANNEL_UPDATE' ||
          msg.type === 'PROMPTBRIDGE_CHANNEL_DONE'
        ) {
          postToPage(msg);
        }
      });
    }
  } catch {
    // Ignore listener registration errors if invalidated
  }

  announceReady();
  setTimeout(() => {
    if (!tornDown && hasValidRuntime()) {
      announceReady();
    }
  }, 500);
})();
`;

export const EXTENSION_BACKGROUND_JS = `function sleep(ms) {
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

async function findOrCreateTabForUrl(targetUrl, onStatus) {
  let targetHost = '';
  try {
    targetHost = new URL(targetUrl).hostname.replace(/^www\\./, '').toLowerCase();
  } catch {
    throw new Error('Invalid URL: ' + targetUrl);
  }

  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((t) => {
    if (!t.url) return false;
    try {
      const h = new URL(t.url).hostname.replace(/^www\\./, '').toLowerCase();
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
          '[data-message-author-role="assistant"] .markdown',
          '[data-message-author-role="assistant"]',
          'article[data-turn="assistant"]',
        ];
      case 'claude':
        return [
          '.font-claude-response',
          '.standard-markdown',
          '.font-claude-message',
          '[data-testid="chat-message-content"]',
        ];
      case 'meta':
        return [
          '[data-testid*="assistant" i]',
          '[data-message-author-role="assistant"]',
          'main [class*="markdown" i]',
          'main [role="article"]',
          'main div[dir="auto"]',
        ];
      case 'gemini':
        return [
          'model-response message-content',
          'model-response .markdown',
          'model-response',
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

  function getLatestAssistantText(selectors, sentPrompt) {
    const cleanPrompt = sentPrompt.trim();
    for (const sel of selectors) {
      const nodes = Array.from(document.querySelectorAll(sel)).filter(
        (node) => !isNonMessageContainer(node),
      );
      if (nodes.length === 0) continue;
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const txt = (nodes[i].innerText || nodes[i].textContent || '').trim();
        if (!txt || txt === cleanPrompt) continue;
        return { count: nodes.length, text: txt };
      }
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

    // Place caret / select all inside contenteditable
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

    // 1) Synthetic paste in MAIN world (handled natively by ProseMirror, Lexical, and Quill)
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

    // 2) execCommand insertText (works reliably when focused)
    try {
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, text);
    } catch {
      // Fallback
    }

    if (getBoxText(el).includes(text.trim())) {
      return true;
    }

    // 3) beforeinput + InputEvent (Lexical / Slate listener)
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
  const before = getLatestAssistantText(responseSelectors, promptText);

  const typed = setInputValue(inputEl, promptText);
  if (!typed) {
    return {
      ok: false,
      needsFocus: true,
      error: 'Could not type into prompt box while tab was in background.',
    };
  }

  const sendSelectors = [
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
  const after = getLatestAssistantText(responseSelectors, promptText);
  const stopVisible = Boolean(
    findVisible([
      'button[data-testid="stop-button"]',
      'button[aria-label*="Stop" i]',
      '[data-is-streaming="true"]',
    ]),
  );

  // If the text is STILL sitting verbatim inside the box and nothing started, focus-submit is required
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
 * Phase 2 (10ms poll): Reads latest assistant reply text and streaming flag.
 */
function pollResponseInTabScript(promptText, provider) {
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

  function getResponseSelectors(prov) {
    switch (prov) {
      case 'chatgpt':
        return [
          '[data-message-author-role="assistant"] .markdown',
          '[data-message-author-role="assistant"]',
          'article[data-turn="assistant"]',
        ];
      case 'claude':
        return [
          '.font-claude-response',
          '.standard-markdown',
          '.font-claude-message',
          '[data-testid="chat-message-content"]',
        ];
      case 'meta':
        return [
          '[data-testid*="assistant" i]',
          '[data-message-author-role="assistant"]',
          'main [class*="markdown" i]',
          'main [role="article"]',
          'main div[dir="auto"]',
        ];
      case 'gemini':
        return [
          'model-response message-content',
          'model-response .markdown',
          'model-response',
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

  const cleanPrompt = promptText.trim();
  const selectors = getResponseSelectors(provider);
  let latest = { count: 0, text: '' };

  for (const sel of selectors) {
    const nodes = Array.from(document.querySelectorAll(sel)).filter(
      (node) => !isNonMessageContainer(node),
    );
    if (nodes.length === 0) continue;
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const txt = (nodes[i].innerText || nodes[i].textContent || '').trim();
      if (!txt || txt === cleanPrompt) continue;
      latest = { count: nodes.length, text: txt };
      break;
    }
    if (latest.text) break;
  }

  const streaming = Boolean(
    document.querySelector('[data-is-streaming="true"]') ||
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

    sendUpdate(\`Typing prompt into \${channel.name}...\`);
    let submitRes = await execSubmitScript(tabId, prompt, channel.provider);

    // Serialize focus-required tab switches so concurrent tabs never steal focus from each other
    if (submitRes && !submitRes.ok && submitRes.needsFocus) {
      submitRes = await enqueueFocus(async () => {
        sendUpdate(\`Focusing \${channel.name} tab briefly to submit prompt...\`);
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
          \`Could not submit prompt on \${channel.name}. Make sure you are signed in.\`,
      );
      return;
    }

    sendUpdate(\`Prompt sent to \${channel.name} — waiting for reply...\`);

    const pollStarted = Date.now();
    const maxWaitMs = 55000;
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

      const changed =
        pollRes.text &&
        (pollRes.count > submitRes.beforeCount ||
          pollRes.text !== submitRes.beforeText);

      if (changed) {
        if (pollRes.text === lastText) {
          stableTicks += 1;
        } else {
          lastText = pollRes.text;
          stableTicks = 0;
          sendUpdate(\`Receiving reply from \${channel.name}...\`, lastText);
        }

        if ((!pollRes.streaming && stableTicks >= 2) || stableTicks >= 4) {
          sendSuccess(lastText);
          return;
        }
      }
    }

    if (lastText) {
      sendSuccess(lastText);
    } else {
      sendError(
        \`Timed out waiting for \${channel.name} to answer. Open the \${channel.name} tab to check if sign-in or captcha is required.\`,
      );
    }
  } catch (err) {
    sendError(
      err instanceof Error
        ? err.message
        : \`Browser automation failed for \${channel.name}.\`,
    );
  } finally {
    releaseServiceWorker();
  }
}

function handleDispatch(msg, sourceTabId, emit) {
  const { runId, prompt, channels } = msg;
  if (!sourceTabId || !Array.isArray(channels)) {
    emit({
      type: 'PROMPTBRIDGE_DISPATCH_ERROR',
      runId,
      error: 'Invalid dispatch request.',
    });
    return;
  }

  for (const channel of channels) {
    void runSingleChannel(channel, runId, prompt, sourceTabId, emit);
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
    if (!msg || msg.type !== 'DISPATCH_PROMPT') return;
    handleDispatch(msg, sourceTabId, emit);
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'DISPATCH_PROMPT') return false;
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
  handleDispatch(msg, sourceTabId, emit);
  return false;
});
`;

export const EXTENSION_README_TXT = `PromptBridge Browser Connector (No API Required)
==================================================

How to install in Chrome or Edge (30 seconds):
1. Right-click this ZIP file and extract it into a folder (for example, "Extract All..." in Windows).
2. Make sure the folder you select contains "manifest.json" directly inside it.
3. Open chrome://extensions (or edge://extensions) in your browser.
4. Turn ON "Developer mode" (top right switch).
5. Click "Load unpacked" and select that extracted folder.
6. Refresh your PromptBridge page, sign in once on ChatGPT, Claude AI, Meta AI, or Gemini, and type your prompt!
`;

// Files placed directly at the root of the ZIP so extracting to any folder
// (even "promptbridge-extension (1)") puts manifest.json directly inside it
// with zero double-nested folders.
export const EXTENSION_ENTRIES: ZipEntryBytes[] = [
  { name: 'manifest.json', content: EXTENSION_MANIFEST_JSON },
  { name: 'bridge.js', content: EXTENSION_BRIDGE_JS },
  { name: 'background.js', content: EXTENSION_BACKGROUND_JS },
  { name: 'README.txt', content: EXTENSION_README_TXT },
];

export function createExtensionZipBytes(): Uint8Array {
  const bytes = buildStoreZip(EXTENSION_ENTRIES);
  if (!isValidZipBytes(bytes)) {
    throw new Error('Generated extension archive failed PKZIP header check.');
  }
  return bytes;
}

export function triggerClientExtensionZipDownload(): void {
  const bytes = createExtensionZipBytes();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'promptbridge-extension.zip';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
