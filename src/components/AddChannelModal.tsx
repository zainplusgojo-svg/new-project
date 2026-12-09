import { useState, useRef, type FormEvent, type ChangeEvent } from 'react';
import { X, Upload, CheckCircle2, AlertCircle, Loader2, Globe } from 'lucide-react';
import {
  createChannelFromUrl,
  detectChannelProfile,
  normalizeAndValidateUrl,
  parseUploadedUrlsText,
  QUICK_PRESETS,
  type AiChannel,
  type ChannelMode,
} from '../lib/channels';

interface AddChannelModalProps {
  isOpen: boolean;
  initialTab?: 'single' | 'upload';
  existingUrls: string[];
  onClose: () => void;
  onAddChannels: (channels: AiChannel[]) => void;
}

export function AddChannelModal({
  isOpen,
  initialTab = 'single',
  existingUrls,
  onClose,
  onAddChannels,
}: AddChannelModalProps) {
  const [tab, setTab] = useState<'single' | 'upload'>(initialTab);
  const [urlInput, setUrlInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [modeOverride, setModeOverride] = useState<ChannelMode | 'auto'>('auto');
  const [singleError, setSingleError] = useState<string | null>(null);
  const [probeStatus, setProbeStatus] = useState<{
    loading: boolean;
    note?: string;
    iframeAllowed?: boolean;
  }>({ loading: false });

  const [bulkText, setBulkText] = useState('');
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const trimmedUrl = urlInput.trim();
  const liveValidation = trimmedUrl ? normalizeAndValidateUrl(trimmedUrl) : null;
  const detectedPreview =
    liveValidation && liveValidation.ok
      ? detectChannelProfile(liveValidation.url)
      : null;

  const handleTestUrl = async () => {
    const check = normalizeAndValidateUrl(urlInput);
    if (!check.ok) {
      setSingleError(check.error);
      return;
    }
    setSingleError(null);
    setProbeStatus({ loading: true });

    try {
      const res = await fetch('/api/probe-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: check.url }),
      });
      const data = (await res.json()) as {
        reachable?: boolean;
        iframeAllowed?: boolean;
        note?: string;
        title?: string;
        error?: string;
      };
      if (!res.ok) {
        setProbeStatus({ loading: false, iframeAllowed: false, note: data.error });
        return;
      }
      if (!nameInput.trim() && data.title) {
        setNameInput(data.title.slice(0, 48));
      }
      setProbeStatus({
        loading: false,
        iframeAllowed: data.iframeAllowed,
        note: data.note,
      });
    } catch {
      setProbeStatus({
        loading: false,
        iframeAllowed: false,
        note: 'Could not verify site headers.',
      });
    }
  };

  const handleAddSingle = (e: FormEvent) => {
    e.preventDefault();
    const result = createChannelFromUrl(
      urlInput,
      nameInput,
      modeOverride === 'auto' ? undefined : modeOverride,
    );
    if (!result.ok) {
      setSingleError(result.error);
      return;
    }

    if (existingUrls.includes(result.channel.url)) {
      setSingleError('This URL is already in your active channel list.');
      return;
    }

    onAddChannels([result.channel]);
    setUrlInput('');
    setNameInput('');
    setModeOverride('auto');
    setProbeStatus({ loading: false });
    setSingleError(null);
    onClose();
  };

  const handleQuickPreset = (preset: { name: string; url: string }) => {
    const created = createChannelFromUrl(preset.url, preset.name);
    if (!created.ok) return;
    if (existingUrls.includes(created.channel.url)) {
      setSingleError(`${preset.name} is already added.`);
      return;
    }
    onAddChannels([created.channel]);
    setSingleError(null);
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkError(null);
    setBulkMessage(null);

    if (file.size > 512 * 1024) {
      setBulkError('Please choose a file smaller than 512 KB.');
      return;
    }

    const content = await file.text();
    setBulkText(content);
    const parsed = parseUploadedUrlsText(content);
    setBulkMessage(
      `Loaded "${file.name}" — found ${parsed.entries.length} valid URL${parsed.entries.length === 1 ? '' : 's'}${parsed.skipped > 0 ? ` (${parsed.skipped} invalid skipped)` : ''}.`,
    );
  };

  const handleImportBulk = (e: FormEvent) => {
    e.preventDefault();
    setBulkError(null);
    const parsed = parseUploadedUrlsText(bulkText);
    if (parsed.entries.length === 0) {
      setBulkError(
        'No valid URLs found. Paste URLs one per line or upload a .txt, .csv, or .json file.',
      );
      return;
    }

    const added: AiChannel[] = [];
    for (const entry of parsed.entries) {
      if (
        existingUrls.includes(entry.url) ||
        added.some((a) => a.url === entry.url)
      ) {
        continue;
      }
      const created = createChannelFromUrl(entry.url, entry.name);
      if (created.ok) {
        added.push(created.channel);
      }
    }

    if (added.length === 0) {
      setBulkError('All URLs in this list are already connected.');
      return;
    }

    onAddChannels(added);
    setBulkText('');
    setBulkMessage(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-channel-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2
              id="add-channel-title"
              className="font-display text-base font-bold text-slate-900"
            >
              Add or Upload AI Website URLs
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Add Meta AI, ChatGPT, Claude AI, or any AI website URL — no API keys required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="border-b border-slate-200 px-5 py-2.5">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'single'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single URL
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'upload'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload File / Bulk Paste
            </button>
          </div>
        </div>

        {tab === 'single' ? (
          <form key="single-form" onSubmit={handleAddSingle} className="space-y-4 p-5" noValidate>
            <div>
              <label
                htmlFor="channel-url-input"
                className="block text-xs font-semibold text-slate-700"
              >
                AI Website URL
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="channel-url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setSingleError(null);
                    setProbeStatus({ loading: false });
                  }}
                  placeholder="https://www.meta.ai or https://chatgpt.com"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleTestUrl}
                  disabled={probeStatus.loading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  {probeStatus.loading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Check Site</span>
                </button>
              </div>
              {detectedPreview && (
                <p className="mt-1.5 text-xs text-slate-500">
                  Detected: <strong className="text-slate-800">{detectedPreview.name}</strong> ·{' '}
                  Browser Connector Tab Mode
                </p>
              )}
              {probeStatus.note && (
                <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-600">
                  {probeStatus.iframeAllowed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-green-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                  )}
                  <span>{probeStatus.note}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="channel-name-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Display Name (optional)
                </label>
                <input
                  id="channel-name-input"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Auto-detected from URL"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="channel-mode-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Connection Mode
                </label>
                <select
                  id="channel-mode-select"
                  value={modeOverride}
                  onChange={(e) =>
                    setModeOverride(e.target.value as ChannelMode | 'auto')
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="auto">Auto (Browser Connector Tab)</option>
                  <option value="browser-bridge">Browser Connector (Chrome/Edge Tab)</option>
                  <option value="embedded-frame">Embedded Frame (iframe)</option>
                </select>
              </div>
            </div>

            {singleError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {singleError}
              </p>
            )}

            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-medium text-slate-500">
                Quick Add AI Websites
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((preset) => {
                  const alreadyAdded = existingUrls.some((u) =>
                    u.startsWith(preset.url),
                  );
                  return (
                    <button
                      key={preset.url}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => handleQuickPreset(preset)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                    >
                      + {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Add AI URL
              </button>
            </div>
          </form>
        ) : (
          <form key="upload-form" onSubmit={handleImportBulk} className="space-y-4 p-5" noValidate>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Upload a URL List File (.txt, .csv, .json)
              </label>
              <div className="mt-1.5 flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,.json,text/plain,application/json,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="Choose URL list file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Choose File</span>
                </button>
                <span className="text-xs text-slate-500">
                  Supports line-by-line URLs, CSV (Name,URL), or JSON arrays.
                </span>
              </div>
              {bulkMessage && (
                <p className="mt-2 text-xs font-medium text-green-700">
                  {bulkMessage}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bulk-urls-textarea"
                className="block text-xs font-semibold text-slate-700"
              >
                Or Paste Multiple AI URLs
              </label>
              <textarea
                id="bulk-urls-textarea"
                rows={5}
                value={bulkText}
                onChange={(e) => {
                  setBulkText(e.target.value);
                  setBulkError(null);
                }}
                placeholder={`https://www.meta.ai\nhttps://chatgpt.com\nhttps://claude.ai\nPerplexity,https://www.perplexity.ai`}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {bulkError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {bulkError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Import All URLs
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
