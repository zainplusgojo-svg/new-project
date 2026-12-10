import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  LayoutGrid,
  List,
  Plus,
  Plug,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  type AiChannel,
  type ChannelMode,
  type ChannelResponse,
  type PromptRun,
} from './lib/channels';
import { TopBar, type AppView } from './components/TopBar';
import { ChannelSidebar } from './components/ChannelSidebar';
import { PromptComposer } from './components/PromptComposer';
import { ResponseCard } from './components/ResponseCard';
import { AddChannelModal } from './components/AddChannelModal';
import { ChannelDirectoryView } from './components/ChannelDirectoryView';
import { HistoryView } from './components/HistoryView';
import { HowItWorksView } from './components/HowItWorksView';
import {
  LATEST_EXTENSION_VERSION,
  triggerClientExtensionZipDownload,
} from './lib/extensionBundle';

const CHANNELS_STORAGE_KEY = 'promptbridge_channels_v2';
const HISTORY_STORAGE_KEY = 'promptbridge_history_v2';

function loadStoredChannels(): AiChannel[] {
  try {
    const raw = localStorage.getItem(CHANNELS_STORAGE_KEY);
    if (!raw) return DEFAULT_CHANNELS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_CHANNELS;
    return (parsed as AiChannel[]).map((ch) => ({
      ...ch,
      mode: ch.mode === 'embedded-frame' ? 'embedded-frame' : 'browser-bridge',
    }));
  } catch {
    return DEFAULT_CHANNELS;
  }
}

function loadStoredHistory(): PromptRun[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PromptRun[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('workspace');
  const [channels, setChannels] = useState<AiChannel[]>(loadStoredChannels);
  const [history, setHistory] = useState<PromptRun[]>(loadStoredHistory);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(() => {
    const stored = loadStoredHistory();
    return stored[0]?.id ?? null;
  });

  const [extensionConnected, setExtensionConnected] = useState(false);
  const [extensionVersion, setExtensionVersion] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadingChannelIds, setLoadingChannelIds] = useState<string[]>([]);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
  const [copiedAll, setCopiedAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'single' | 'upload'>('single');
  const [zipDownloaded, setZipDownloaded] = useState(false);
  const [copiedExtUrl, setCopiedExtUrl] = useState(false);

  const activeRunIdRef = useRef<string | null>(selectedRunId);
  const runTimeoutsRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const ackTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => {
    activeRunIdRef.current = selectedRunId;
  }, [selectedRunId]);

  useEffect(() => {
    try {
      localStorage.setItem(CHANNELS_STORAGE_KEY, JSON.stringify(channels));
    } catch {
      // Ignore quota errors
    }
  }, [channels]);

  useEffect(() => {
    const trimmedHistory = history.slice(0, 25);
    try {
      localStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(trimmedHistory),
      );
    } catch {
      try {
        const compacted = trimmedHistory.slice(0, 8).map((run, idx) =>
          idx === 0
            ? run
            : {
                ...run,
                results: run.results.map((r) => ({
                  ...r,
                  answer: r.answer.replace(
                    /!\[([^\]]*)\]\(data:image\/[^)]+\)/g,
                    '[Image omitted from older history]',
                  ),
                })),
              },
        );
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(compacted));
      } catch {
        // Ignore remaining storage quota limits
      }
    }
  }, [history]);

  // Listen for PromptBridge Chrome/Edge extension handshake & live tab responses
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'PROMPTBRIDGE_EXTENSION_READY') {
        setExtensionConnected(true);
        if (typeof data.version === 'string') {
          setExtensionVersion(data.version);
        }
        return;
      }

      if (data.type === 'PROMPTBRIDGE_DISPATCH_ACK') {
        const ackRunId = typeof data.runId === 'string' ? data.runId : activeRunIdRef.current;
        if (ackRunId && ackTimersRef.current[ackRunId]) {
          clearTimeout(ackTimersRef.current[ackRunId]);
          delete ackTimersRef.current[ackRunId];
        }
        return;
      }

      if (data.type === 'PROMPTBRIDGE_EXTENSION_INVALIDATED') {
        const invRunId = typeof data.runId === 'string' ? data.runId : activeRunIdRef.current;
        if (invRunId && ackTimersRef.current[invRunId]) {
          clearTimeout(ackTimersRef.current[invRunId]);
          delete ackTimersRef.current[invRunId];
        }
        Object.keys(runTimeoutsRef.current).forEach((key) => {
          if (!invRunId || key.startsWith(`${invRunId}:`)) {
            clearTimeout(runTimeoutsRef.current[key]);
            delete runTimeoutsRef.current[key];
          }
        });
        setExtensionConnected(false);
        setExtensionVersion(null);
        setLoadingChannelIds([]);
        const errMsg =
          typeof data.error === 'string'
            ? data.error
            : 'Browser Connector was updated or reloaded. Refresh this page once (F5) to reconnect.';
        setValidationError(errMsg);
        if (invRunId) {
          setHistory((prev) =>
            prev.map((run) =>
              run.id !== invRunId
                ? run
                : {
                    ...run,
                    results: run.results.map((r) =>
                      r.status === 'streaming'
                        ? { ...r, status: 'error', errorMessage: errMsg }
                        : r,
                    ),
                  },
            ),
          );
        }
        return;
      }

      if (data.type === 'PROMPTBRIDGE_CHANNEL_UPDATE' && data.result) {
        const result = data.result as ChannelResponse;
        const runId = typeof data.runId === 'string' ? data.runId : activeRunIdRef.current;
        if (!runId) return;

        if (ackTimersRef.current[runId]) {
          clearTimeout(ackTimersRef.current[runId]);
          delete ackTimersRef.current[runId];
        }

        setHistory((prev) =>
          prev.map((run) => {
            if (run.id !== runId) return run;
            const exists = run.results.some((r) => r.channelId === result.channelId);
            return {
              ...run,
              results: exists
                ? run.results.map((r) =>
                    r.channelId === result.channelId ? result : r,
                  )
                : [...run.results, result],
            };
          }),
        );
        return;
      }

      if (data.type === 'PROMPTBRIDGE_CHANNEL_DONE' && data.result) {
        const result = data.result as ChannelResponse;
        const runId = typeof data.runId === 'string' ? data.runId : activeRunIdRef.current;
        if (!runId) return;

        if (ackTimersRef.current[runId]) {
          clearTimeout(ackTimersRef.current[runId]);
          delete ackTimersRef.current[runId];
        }

        const timerKey = `${runId}:${result.channelId}`;
        if (runTimeoutsRef.current[timerKey]) {
          clearTimeout(runTimeoutsRef.current[timerKey]);
          delete runTimeoutsRef.current[timerKey];
        }

        setLoadingChannelIds((prev) =>
          prev.filter((id) => id !== result.channelId),
        );

        setHistory((prev) =>
          prev.map((run) => {
            if (run.id !== runId) return run;
            const exists = run.results.some(
              (r) => r.channelId === result.channelId,
            );
            return {
              ...run,
              results: exists
                ? run.results.map((r) =>
                    r.channelId === result.channelId ? result : r,
                  )
                : [...run.results, result],
            };
          }),
        );
      }

      if (data.type === 'PROMPTBRIDGE_DISPATCH_ERROR') {
        const errRunId = typeof data.runId === 'string' ? data.runId : activeRunIdRef.current;
        if (errRunId && ackTimersRef.current[errRunId]) {
          clearTimeout(ackTimersRef.current[errRunId]);
          delete ackTimersRef.current[errRunId];
        }
        Object.keys(runTimeoutsRef.current).forEach((key) => {
          if (!errRunId || key.startsWith(`${errRunId}:`)) {
            clearTimeout(runTimeoutsRef.current[key]);
            delete runTimeoutsRef.current[key];
          }
        });
        setLoadingChannelIds([]);
        const rawErr =
          typeof data.error === 'string'
            ? data.error
            : 'Browser Connector could not reach your tabs.';
        const isInvalidated = /invalidated|receiving end does not exist/i.test(rawErr);
        const friendlyErr = isInvalidated
          ? 'Extension was updated or reloaded. Click Refresh Page once so PromptBridge reconnects cleanly.'
          : rawErr;
        if (isInvalidated) {
          setExtensionConnected(false);
          setExtensionVersion(null);
        }
        setValidationError(friendlyErr);
        if (errRunId) {
          setHistory((prev) =>
            prev.map((run) =>
              run.id !== errRunId
                ? run
                : {
                    ...run,
                    results: run.results.map((r) =>
                      r.status === 'streaming'
                        ? { ...r, status: 'error', errorMessage: friendlyErr }
                        : r,
                    ),
                  },
            ),
          );
        }
      }
    };

    const sendPing = () => {
      const origin =
        window.location.origin && window.location.origin !== 'null'
          ? window.location.origin
          : '*';
      window.postMessage({ type: 'PROMPTBRIDGE_PING' }, origin);
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('focus', sendPing);
    sendPing();

    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('focus', sendPing);
      Object.values(runTimeoutsRef.current).forEach(clearTimeout);
      Object.values(ackTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  const handleDownloadExtension = () => {
    try {
      triggerClientExtensionZipDownload();
      setZipDownloaded(true);
    } catch {
      setValidationError('Could not prepare extension archive in this browser.');
    }
  };

  const handleCopyExtensionsUrl = async () => {
    try {
      await navigator.clipboard?.writeText('chrome://extensions');
      setCopiedExtUrl(true);
      setTimeout(() => setCopiedExtUrl(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const activeChannels = useMemo(
    () => channels.filter((c) => c.enabled),
    [channels],
  );

  const currentRun = useMemo(
    () => history.find((run) => run.id === selectedRunId) ?? null,
    [history, selectedRunId],
  );

  const openAddModal = (tab: 'single' | 'upload' = 'single') => {
    setModalTab(tab);
    setModalOpen(true);
  };

  const handleToggleChannel = (id: string) => {
    setChannels((prev) =>
      prev.map((ch) => (ch.id === id ? { ...ch, enabled: !ch.enabled } : ch)),
    );
    setValidationError(null);
  };

  const handleChangeMode = (id: string, mode: ChannelMode) => {
    setChannels((prev) =>
      prev.map((ch) => (ch.id === id ? { ...ch, mode } : ch)),
    );
  };

  const handleRemoveChannel = (id: string) => {
    setChannels((prev) => prev.filter((ch) => ch.id !== id));
  };

  const handleAddChannels = (newChannels: AiChannel[]) => {
    setChannels((prev) => [...prev, ...newChannels]);
    setValidationError(null);
  };

  const scheduleDispatchAckCheck = (targetRunId: string, list: AiChannel[]) => {
    if (ackTimersRef.current[targetRunId]) {
      clearTimeout(ackTimersRef.current[targetRunId]);
    }
    ackTimersRef.current[targetRunId] = setTimeout(() => {
      delete ackTimersRef.current[targetRunId];
      for (const ch of list) {
        const timerKey = `${targetRunId}:${ch.id}`;
        if (runTimeoutsRef.current[timerKey]) {
          clearTimeout(runTimeoutsRef.current[timerKey]);
          delete runTimeoutsRef.current[timerKey];
        }
      }
      setLoadingChannelIds((prev) =>
        prev.filter((id) => !list.some((ch) => ch.id === id)),
      );
      const errMsg =
        'Browser Connector did not answer. Refresh this page once (F5) if you recently updated the extension, then click Retry.';
      setValidationError(errMsg);
      setHistory((prev) =>
        prev.map((run) =>
          run.id !== targetRunId
            ? run
            : {
                ...run,
                results: run.results.map((r) =>
                  list.some((ch) => ch.id === r.channelId) && r.status === 'streaming'
                    ? { ...r, status: 'error', errorMessage: errMsg }
                    : r,
                ),
              },
        ),
      );
    }, 2500);
  };

  const scheduleTimeouts = (targetRunId: string, list: AiChannel[]) => {
    for (const ch of list) {
      const timerKey = `${targetRunId}:${ch.id}`;
      if (runTimeoutsRef.current[timerKey]) {
        clearTimeout(runTimeoutsRef.current[timerKey]);
      }
      runTimeoutsRef.current[timerKey] = setTimeout(() => {
        delete runTimeoutsRef.current[timerKey];
        setLoadingChannelIds((prev) => prev.filter((id) => id !== ch.id));
        setHistory((prev) =>
          prev.map((run) => {
            if (run.id !== targetRunId) return run;
            const existing = run.results.find((r) => r.channelId === ch.id);
            if (
              existing &&
              (existing.status === 'success' || existing.status === 'error')
            ) {
              return run;
            }
            const timeoutResult: ChannelResponse = {
              channelId: ch.id,
              channelName: ch.name,
              url: ch.url,
              provider: ch.provider,
              mode: ch.mode,
              status: 'error',
              answer: existing?.answer || '',
              errorMessage: `No reply received from ${ch.name} within 135s. Update extension to v${LATEST_EXTENSION_VERSION}, open ${ch.hostname} to check if it finished, and click Check Reply or Retry.`,
              latencyMs: 135000,
            };
            const hasExisting = Boolean(existing);
            return {
              ...run,
              results: hasExisting
                ? run.results.map((r) =>
                    r.channelId === ch.id ? timeoutResult : r,
                  )
                : [...run.results, timeoutResult],
            };
          }),
        );
      }, 135000);
    }
  };

  const handleBroadcast = () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      setValidationError('Type a question or prompt before sending.');
      return;
    }
    if (activeChannels.length === 0) {
      setValidationError('Enable or add at least one AI URL in the sidebar.');
      return;
    }

    setValidationError(null);

    try {
      void navigator.clipboard?.writeText(trimmed).catch(() => {});
    } catch {
      // Clipboard may require explicit user gesture in iframes
    }

    const runId = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const bridgeChannels = activeChannels.filter(
      (c) => c.mode === 'browser-bridge',
    );

    if (extensionConnected && bridgeChannels.length > 0) {
      const initialRun: PromptRun = {
        id: runId,
        prompt: trimmed,
        createdAt: Date.now(),
        results: bridgeChannels.map((c) => ({
          channelId: c.id,
          channelName: c.name,
          url: c.url,
          provider: c.provider,
          mode: c.mode,
          status: 'streaming',
          statusNote: `Connecting to ${c.name} tab...`,
          answer: '',
          latencyMs: 0,
        })),
      };
      activeRunIdRef.current = runId;
      setHistory((prev) => [initialRun, ...prev].slice(0, 25));
      setSelectedRunId(runId);
      setLoadingChannelIds(bridgeChannels.map((c) => c.id));
      scheduleTimeouts(runId, bridgeChannels);
      scheduleDispatchAckCheck(runId, bridgeChannels);

      window.postMessage(
        {
          type: 'PROMPTBRIDGE_DISPATCH',
          runId,
          prompt: trimmed,
          channels: bridgeChannels.map((c) => ({
            id: c.id,
            name: c.name,
            url: c.url,
            provider: c.provider,
          })),
        },
        window.location.origin && window.location.origin !== 'null'
          ? window.location.origin
          : '*',
      );
      return;
    }

    // When Browser Connector extension is not active yet, create honest portal-dispatch cards
    const portalRun: PromptRun = {
      id: runId,
      prompt: trimmed,
      createdAt: Date.now(),
      results: activeChannels.map((c) => ({
        channelId: c.id,
        channelName: c.name,
        url: c.url,
        provider: c.provider,
        mode: c.mode,
        status: 'waiting-portal',
        answer: '',
        latencyMs: 0,
      })),
    };

    activeRunIdRef.current = runId;
    setHistory((prev) => [portalRun, ...prev].slice(0, 25));
    setSelectedRunId(runId);
  };

  const handleRetryChannel = (channel: AiChannel) => {
    const targetPrompt = currentRun?.prompt || prompt.trim();
    if (!targetPrompt || !currentRun) return;

    if (!extensionConnected) {
      setValidationError(
        'Install and enable the Browser Connector extension to send prompts directly to open tabs.',
      );
      return;
    }

    setLoadingChannelIds((prev) =>
      prev.includes(channel.id) ? prev : [...prev, channel.id],
    );
    setHistory((prev) =>
      prev.map((run) => {
        if (run.id !== currentRun.id) return run;
        const retryState: ChannelResponse = {
          channelId: channel.id,
          channelName: channel.name,
          url: channel.url,
          provider: channel.provider,
          mode: channel.mode,
          status: 'streaming',
          statusNote: `Retrying ${channel.name} tab...`,
          answer: '',
          latencyMs: 0,
        };
        const exists = run.results.some((r) => r.channelId === channel.id);
        return {
          ...run,
          results: exists
            ? run.results.map((r) =>
                r.channelId === channel.id ? retryState : r,
              )
            : [...run.results, retryState],
        };
      }),
    );
    scheduleTimeouts(currentRun.id, [channel]);
    scheduleDispatchAckCheck(currentRun.id, [channel]);
    window.postMessage(
      {
        type: 'PROMPTBRIDGE_DISPATCH',
        runId: currentRun.id,
        prompt: targetPrompt,
        channels: [
          {
            id: channel.id,
            name: channel.name,
            url: channel.url,
            provider: channel.provider,
          },
        ],
      },
      window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '*',
    );
  };

  const handleRefreshChannelReply = (channel: AiChannel) => {
    if (!extensionConnected) return;

    const targetRunId = currentRun?.id ?? `run_${Date.now().toString(36)}_poll`;
    const targetPrompt = currentRun?.prompt || prompt.trim();

    if (!currentRun) {
      const pollRun: PromptRun = {
        id: targetRunId,
        prompt: targetPrompt || '(Latest tab reply)',
        createdAt: Date.now(),
        results: [
          {
            channelId: channel.id,
            channelName: channel.name,
            url: channel.url,
            provider: channel.provider,
            mode: channel.mode,
            status: 'streaming',
            statusNote: `Reading latest answer from ${channel.name} tab...`,
            answer: '',
            latencyMs: 0,
          },
        ],
      };
      activeRunIdRef.current = targetRunId;
      setHistory((prev) => [pollRun, ...prev].slice(0, 25));
      setSelectedRunId(targetRunId);
    } else {
      setHistory((prev) =>
        prev.map((run) => {
          if (run.id !== targetRunId) return run;
          const prevRes = run.results.find((r) => r.channelId === channel.id);
          const nextRes: ChannelResponse = {
            channelId: channel.id,
            channelName: channel.name,
            url: channel.url,
            provider: channel.provider,
            mode: channel.mode,
            status: 'streaming',
            statusNote: `Checking latest answer in ${channel.name} tab...`,
            answer: prevRes?.answer || '',
            latencyMs: 0,
          };
          const exists = Boolean(prevRes);
          return {
            ...run,
            results: exists
              ? run.results.map((r) =>
                  r.channelId === channel.id ? nextRes : r,
                )
              : [...run.results, nextRes],
          };
        }),
      );
    }

    setLoadingChannelIds((prev) =>
      prev.includes(channel.id) ? prev : [...prev, channel.id],
    );
    scheduleTimeouts(targetRunId, [channel]);
    scheduleDispatchAckCheck(targetRunId, [channel]);
    window.postMessage(
      {
        type: 'PROMPTBRIDGE_POLL_LATEST',
        runId: targetRunId,
        prompt: targetPrompt,
        channels: [
          {
            id: channel.id,
            name: channel.name,
            url: channel.url,
            provider: channel.provider,
          },
        ],
      },
      window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '*',
    );
  };

  const handleSaveManualAnswer = (channel: AiChannel, answerText: string) => {
    if (!currentRun) return;
    const savedResult: ChannelResponse = {
      channelId: channel.id,
      channelName: channel.name,
      url: channel.url,
      provider: channel.provider,
      mode: channel.mode,
      status: 'success',
      answer: answerText,
      latencyMs: 0,
    };

    setHistory((prev) =>
      prev.map((run) => {
        if (run.id !== currentRun.id) return run;
        const exists = run.results.some((r) => r.channelId === channel.id);
        return {
          ...run,
          results: exists
            ? run.results.map((r) =>
                r.channelId === channel.id ? savedResult : r,
              )
            : [...run.results, savedResult],
        };
      }),
    );
  };

  const handleCopyAllAnswers = async () => {
    if (!currentRun) return;
    const text = currentRun.results
      .filter((r) => r.status === 'success' && r.answer)
      .map((r) => `## ${r.channelName} (${r.url})\n${r.answer}`)
      .join('\n\n---\n\n');
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const successfulResponsesCount = currentRun
    ? currentRun.results.filter((r) => r.status === 'success' && r.answer).length
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenAddModal={() => openAddModal('single')}
      />

      {activeView === 'workspace' && (
        <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
          <ChannelSidebar
            channels={channels}
            history={history}
            selectedRunId={selectedRunId}
            onToggleChannel={handleToggleChannel}
            onRemoveChannel={handleRemoveChannel}
            onOpenAddModal={openAddModal}
            onSelectRun={(runId) => {
              setSelectedRunId(runId);
              const found = history.find((h) => h.id === runId);
              if (found) setPrompt(found.prompt);
            }}
          />

          <main className="min-w-0 flex-1 space-y-5 p-4 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  Direct Multi-AI Website Router
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Connect your Meta AI, ChatGPT, Claude AI, and custom AI website URLs directly in your browser without using APIs.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Response layout mode"
                  className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
                >
                  <button
                    type="button"
                    onClick={() => setLayoutMode('grid')}
                    aria-pressed={layoutMode === 'grid'}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      layoutMode === 'grid'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutMode('list')}
                    aria-pressed={layoutMode === 'list'}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      layoutMode === 'list'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stacked</span>
                  </button>
                </div>
              </div>
            </div>

            {!extensionConnected ? (
              <section
                aria-label="Browser Connector setup"
                className="space-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700">
                      <Plug className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Browser Connector Not Active Yet (Direct Tab Mode)
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                        Meta AI, ChatGPT, and Claude AI block normal websites from reading them without an API. Install the lightweight Browser Connector in Chrome/Edge so PromptBridge can send your prompt straight to your open tabs and pull their real answers here.
                      </p>
                    </div>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
                    <button
                      type="button"
                      onClick={handleDownloadExtension}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Connector (.zip)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyExtensionsUrl}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {copiedExtUrl ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                          <span className="text-green-700">Copied chrome://extensions</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy chrome://extensions</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('guide')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Setup Steps
                    </button>
                  </div>
                </div>

                {zipDownloaded && (
                  <p
                    role="status"
                    className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900"
                  >
                    Downloaded <strong>promptbridge-extension.zip</strong>. Right-click and extract it into a folder, paste <span className="font-mono">chrome://extensions</span> in a new tab, turn ON <strong>Developer mode</strong>, click <strong>Load unpacked</strong>, pick the folder that has <span className="font-mono">manifest.json</span> inside it, and refresh this page.
                  </p>
                )}
              </section>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                <span>
                  Browser Connector active{extensionVersion ? ` (v${extensionVersion})` : ''} — prompts will be sent directly to your open AI website tabs and their real answers will appear below.
                </span>
                {extensionVersion && extensionVersion !== LATEST_EXTENSION_VERSION && (
                  <button
                    type="button"
                    onClick={handleDownloadExtension}
                    className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 whitespace-nowrap"
                  >
                    Update Connector to v{LATEST_EXTENSION_VERSION} (.zip)
                  </button>
                )}
              </div>
            )}

            <PromptComposer
              prompt={prompt}
              onChangePrompt={(val) => {
                setPrompt(val);
                if (validationError) setValidationError(null);
              }}
              onSubmit={handleBroadcast}
              isSending={loadingChannelIds.length > 0}
              activeCount={activeChannels.length}
              validationError={validationError}
              onRefreshPage={() => window.location.reload()}
            />

            {currentRun && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-500">
                    Active Prompt ·{' '}
                    <span className="tabular-nums">
                      {new Date(currentRun.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </p>
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {currentRun.prompt}
                  </p>
                </div>

                {successfulResponsesCount > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyAllAnswers}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copiedAll ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-green-600"
                          aria-hidden="true"
                        />
                        <span className="text-green-700">Copied All</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy All</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}

            {channels.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  No AI URLs connected yet
                </h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  Add Meta AI, ChatGPT, Claude AI, or upload a list of AI website URLs to begin.
                </p>
                <button
                  type="button"
                  onClick={() => openAddModal('single')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add AI URL</span>
                </button>
              </div>
            ) : activeChannels.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                <p className="text-sm font-medium text-slate-800">
                  All channels are currently paused.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Check at least one AI URL in the sidebar to route prompts and view responses.
                </p>
              </div>
            ) : (
              <div
                data-testid="response-grid"
                className={
                  layoutMode === 'grid'
                    ? 'grid grid-cols-1 gap-4 md:grid-cols-2'
                    : 'flex flex-col gap-4'
                }
              >
                {activeChannels.map((channel) => {
                  const matchedResponse = currentRun?.results.find(
                    (r) => r.channelId === channel.id,
                  );
                  const isChannelLoading = loadingChannelIds.includes(
                    channel.id,
                  );
                  return (
                    <ResponseCard
                      key={channel.id}
                      channel={channel}
                      response={matchedResponse}
                      isLoading={isChannelLoading}
                      extensionConnected={extensionConnected}
                      activePrompt={currentRun?.prompt || prompt.trim()}
                      onRetryChannel={handleRetryChannel}
                      onRefreshReply={handleRefreshChannelReply}
                      onSaveManualAnswer={handleSaveManualAnswer}
                    />
                  );
                })}
              </div>
            )}
          </main>
        </div>
      )}

      {activeView === 'channels' && (
        <ChannelDirectoryView
          channels={channels}
          onToggleChannel={handleToggleChannel}
          onChangeMode={handleChangeMode}
          onRemoveChannel={handleRemoveChannel}
          onOpenAddModal={openAddModal}
        />
      )}

      {activeView === 'history' && (
        <HistoryView
          history={history}
          onOpenRun={(runId) => {
            setSelectedRunId(runId);
            const found = history.find((h) => h.id === runId);
            if (found) setPrompt(found.prompt);
            setActiveView('workspace');
          }}
          onDeleteRun={(runId) => {
            setHistory((prev) => prev.filter((r) => r.id !== runId));
            if (selectedRunId === runId) setSelectedRunId(null);
          }}
          onClearAll={() => {
            setHistory([]);
            setSelectedRunId(null);
          }}
        />
      )}

      {activeView === 'guide' && (
        <HowItWorksView onGoToWorkspace={() => setActiveView('workspace')} />
      )}

      <AddChannelModal
        key={modalOpen ? `open-${modalTab}` : 'closed'}
        isOpen={modalOpen}
        initialTab={modalTab}
        existingUrls={channels.map((c) => c.url)}
        onClose={() => setModalOpen(false)}
        onAddChannels={handleAddChannels}
      />
    </div>
  );
}
