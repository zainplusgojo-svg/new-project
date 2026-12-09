import { useState } from 'react';
import {
  Download,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AiChannel, ChannelMode } from '../lib/channels';
import { ProviderMark } from './ProviderMark';

interface ChannelDirectoryViewProps {
  channels: AiChannel[];
  onToggleChannel: (id: string) => void;
  onChangeMode: (id: string, mode: ChannelMode) => void;
  onRemoveChannel: (id: string) => void;
  onOpenAddModal: (tab?: 'single' | 'upload') => void;
}

export function ChannelDirectoryView({
  channels,
  onToggleChannel,
  onChangeMode,
  onRemoveChannel,
  onOpenAddModal,
}: ChannelDirectoryViewProps) {
  const [search, setSearch] = useState('');

  const filtered = channels.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.url.toLowerCase().includes(search.toLowerCase()),
  );

  const handleExportJson = () => {
    const payload = JSON.stringify(
      channels.map((c) => ({ name: c.name, url: c.url, mode: c.mode })),
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = 'promptbridge-ai-urls.json';
    link.click();
    URL.revokeObjectURL(objectUrl);
  };

  return (
    <section className="mx-auto max-w-[1160px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Connected AI Websites
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage uploaded AI website URLs, switch between Browser Connector Tab and Embedded Frame, or export your list.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={channels.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAddModal('upload')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload File</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAddModal('single')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add AI URL</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
        <label htmlFor="channel-directory-search" className="sr-only">
          Search connected AI URLs
        </label>
        <input
          id="channel-directory-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter channels by name or URL..."
          className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">Active</th>
              <th className="px-4 py-3">Website</th>
              <th className="px-4 py-3">URL</th>
              <th className="px-4 py-3">Connection Mode</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                  No matching AI URLs found.
                </td>
              </tr>
            ) : (
              filtered.map((channel) => (
                <tr key={channel.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={channel.enabled}
                      onChange={() => onToggleChannel(channel.id)}
                      aria-label={`Toggle ${channel.name} active state`}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <ProviderMark provider={channel.provider} name={channel.name} />
                      <span className="font-medium text-slate-900 whitespace-nowrap">
                        {channel.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                    <span className="block max-w-[280px] truncate">{channel.url}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Connection mode for ${channel.name}`}
                      value={channel.mode}
                      onChange={(e) =>
                        onChangeMode(channel.id, e.target.value as ChannelMode)
                      }
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                    >
                      <option value="browser-bridge">Browser Connector Tab</option>
                      <option value="embedded-frame">Embedded Frame (iframe)</option>
                    </select>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <a
                        href={channel.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${channel.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onRemoveChannel(channel.id)}
                        aria-label={`Delete ${channel.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
