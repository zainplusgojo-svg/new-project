import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  RotateCw,
  AlertCircle,
  ClipboardPaste,
  RefreshCw,
} from 'lucide-react';
import type { AiChannel, ChannelResponse } from '../lib/channels';
import { ProviderMark } from './ProviderMark';
import { FormattedText } from './FormattedText';

interface ResponseCardProps {
  channel: AiChannel;
  response?: ChannelResponse;
  isLoading: boolean;
  extensionConnected: boolean;
  activePrompt?: string;
  onRetryChannel: (channel: AiChannel) => void;
  onRefreshReply?: (channel: AiChannel) => void;
  onSaveManualAnswer: (channel: AiChannel, answerText: string) => void;
}

export function ResponseCard({
  channel,
  response,
  isLoading,
  extensionConnected,
  activePrompt,
  onRetryChannel,
  onRefreshReply,
  onSaveManualAnswer,
}: ResponseCardProps) {
  const [copied, setCopied] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [manualText, setManualText] = useState('');

  const handleCopyAnswer = async () => {
    if (!response?.answer) return;
    try {
      await navigator.clipboard.writeText(response.answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyPrompt = async () => {
    if (!activePrompt) return;
    try {
      await navigator.clipboard.writeText(activePrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = manualText.trim();
    if (!trimmed) return;
    onSaveManualAnswer(channel, trimmed);
    setManualText('');
    setPasteOpen(false);
  };

  const modeLabel =
    channel.mode === 'embedded-frame'
      ? 'Embedded Frame'
      : extensionConnected
        ? 'Browser Tab Connected'
        : 'Browser Connector';

  return (
    <article
      data-testid={`response-card-${channel.id}`}
      className="flex flex-col rounded-xl border border-slate-200 bg-white"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3.5">
        <div className="flex min-w-[180px] flex-1 items-center gap-3">
          <ProviderMark provider={channel.provider} name={channel.name} />
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900">
              {channel.name}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="truncate font-mono">{channel.hostname}</span>
              <span aria-hidden="true">·</span>
              <span>{modeLabel}</span>
              {response && response.latencyMs > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {response.latencyMs} ms
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1">
          {extensionConnected && onRefreshReply && channel.mode === 'browser-bridge' && !isLoading && (
            <button
              type="button"
              onClick={() => onRefreshReply(channel)}
              aria-label={`Check latest reply from ${channel.name}`}
              title="Pull latest finished answer from this open tab without re-sending"
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Check Reply</span>
            </button>
          )}

          {response?.status === 'success' && response.answer && (
            <button
              type="button"
              onClick={handleCopyAnswer}
              aria-label={`Copy answer from ${channel.name}`}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                  <span className="text-green-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}

          <a
            href={channel.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${channel.name} portal in new tab`}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
          >
            <span>Open</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </header>

      <div className="flex-1 px-4 py-4">
        {channel.mode === 'embedded-frame' ? (
          <div className="space-y-2.5">
            {activePrompt && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span className="truncate">Prompt ready: {activePrompt}</span>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="shrink-0 font-semibold text-blue-600 hover:text-blue-700"
                >
                  {copiedPrompt ? 'Copied!' : 'Copy Prompt'}
                </button>
              </div>
            )}
            <iframe
              src={channel.url}
              title={channel.name}
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              className="h-[340px] w-full rounded-lg border border-slate-200 bg-slate-50"
            />
          </div>
        ) : isLoading || response?.status === 'streaming' ? (
          <div className="space-y-2.5" aria-label={`Waiting for ${channel.name} tab`}>
            <p className="text-xs font-medium text-blue-700">
              {response?.statusNote || `Sending prompt to your ${channel.name} browser tab...`}
            </p>
            {response?.answer ? (
              <FormattedText text={response.answer} />
            ) : (
              <>
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-200" />
                <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
                <div className="h-3.5 w-5/6 animate-pulse rounded bg-slate-100" />
              </>
            )}
          </div>
        ) : !response ? (
          <div className="text-sm text-slate-500">
            <p>
              {extensionConnected
                ? `Connected to your ${channel.name} tab. Type a prompt above and click Send to All.`
                : `Ready to open ${channel.name} or connect via the Browser Connector extension.`}
            </p>
            {channel.notes && (
              <p className="mt-1.5 text-xs text-slate-400">{channel.notes}</p>
            )}
          </div>
        ) : response.status === 'waiting-portal' ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-slate-700">
              Browser Connector extension is not active in this browser yet, so websites like{' '}
              <span className="font-mono text-xs">{channel.hostname}</span> block automatic background access.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={channel.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleCopyPrompt}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Prompt &amp; Open {channel.name}</span>
              </a>

              <button
                type="button"
                onClick={() => setPasteOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pasteOpen ? 'Hide Paste Box' : 'Paste Answer Here'}</span>
              </button>
            </div>

            {pasteOpen && (
              <form onSubmit={handleManualSubmit} className="space-y-2 pt-1">
                <label
                  htmlFor={`paste-${channel.id}`}
                  className="block text-xs font-medium text-slate-600"
                >
                  Paste {channel.name}&apos;s reply to compare it side by side:
                </label>
                <textarea
                  id={`paste-${channel.id}`}
                  rows={3}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={`Paste the answer from ${channel.name} here...`}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Save Answer to Card
                </button>
              </form>
            )}
          </div>
        ) : response.status === 'error' ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                {response.errorMessage || 'Could not read response from this website tab.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onRetryChannel(channel)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry {channel.name}</span>
              </button>
              <a
                href={channel.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <span>Open {channel.name}</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : (
          <FormattedText text={response.answer} />
        )}
      </div>
    </article>
  );
}
