(function () {
  try {
    if (!document.querySelector('meta[name="promptbridge-app"]')) return;
    if (window.__promptBridgeExtensionLoaded) return;
    window.__promptBridgeExtensionLoaded = true;
  } catch {
    return;
  }

  const EXTENSION_VERSION = '1.0.6';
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
        'Browser Connector was updated or reloaded. Click Refresh Page once to reconnect.',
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

  function forwardToExtension(messagePayload, runId) {
    if (!hasValidRuntime()) {
      cleanupInvalidated(runId);
      return;
    }

    const activePort = ensurePort();
    if (activePort) {
      try {
        activePort.postMessage(messagePayload);
        postToPage({
          type: 'PROMPTBRIDGE_DISPATCH_ACK',
          runId,
        });
        return;
      } catch {
        port = null;
      }
    }

    if (!hasValidRuntime()) {
      cleanupInvalidated(runId);
      return;
    }

    try {
      chrome.runtime.sendMessage(messagePayload, (reply) => {
        try {
          if (!hasValidRuntime()) {
            cleanupInvalidated(runId);
            return;
          }
          if (chrome.runtime.lastError) {
            postToPage({
              type: 'PROMPTBRIDGE_DISPATCH_ERROR',
              runId,
              error: chrome.runtime.lastError.message,
            });
            return;
          }
          if (reply && reply.error) {
            postToPage({
              type: 'PROMPTBRIDGE_DISPATCH_ERROR',
              runId,
              error: reply.error,
            });
            return;
          }
          postToPage({
            type: 'PROMPTBRIDGE_DISPATCH_ACK',
            runId,
          });
        } catch {
          cleanupInvalidated(runId);
        }
      });
    } catch (err) {
      if (!hasValidRuntime()) {
        cleanupInvalidated(runId);
      } else {
        postToPage({
          type: 'PROMPTBRIDGE_DISPATCH_ERROR',
          runId,
          error:
            err instanceof Error
              ? err.message
              : 'Extension connection lost. Refresh page.',
        });
      }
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
      forwardToExtension(
        {
          type: 'DISPATCH_PROMPT',
          runId: data.runId,
          prompt: data.prompt,
          channels: data.channels,
        },
        data.runId,
      );
      return;
    }

    if (data.type === 'PROMPTBRIDGE_POLL_LATEST') {
      forwardToExtension(
        {
          type: 'POLL_LATEST_REPLY',
          runId: data.runId,
          prompt: data.prompt,
          channels: data.channels,
        },
        data.runId,
      );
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
