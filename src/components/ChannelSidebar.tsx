import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Plus, Trash2, Upload } from 'lucide-react';
import type { AiChannel, PromptRun } from '../lib/channels';
import { ProviderMark } from './ProviderMark';

interface ChannelSidebarProps {
  channels: AiChannel[];
  history: PromptRun[];
  selectedRunId: string | null;
  onToggleChannel: (id: string) => void;
  onRemoveChannel: (id: string) => void;
  onOpenAddModal: (tab?: 'single' | 'upload') => void;
  onSelectRun: (runId: string) => void;
}

export function ChannelSidebar({
  channels,
  history,
  selectedRunId,
  onToggleChannel,
  onRemoveChannel,
  onOpenAddModal,
  onSelectRun,
}: ChannelSidebarProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const enabledCount = channels.filter((c) => c.enabled).length;

  return (
    <aside
      aria-label="AI URL Registry"
      className="w-full shrink-0 border-b border-slate-200 bg-white lg:w-[272px] lg:border-b-0 lg:border-r"
    >
      {/* Mobile compact summary bar */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileExpanded((prev) => !prev)}
          aria-expanded={mobileExpanded}
          className="flex flex-1 items-center gap-2 text-left text-xs font-semibold text-slate-800"
        >
          <span>
            Connected AI URLs ({enabledCount} of {channels.length} active)
          </span>
          {mobileExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenAddModal('upload')}
            aria-label="Upload URL list file"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenAddModal('single')}
            aria-label="Add single AI URL"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={`${mobileExpanded ? 'block border-t border-slate-100' : 'hidden'} lg:block`}>
        <div className="p-4">
          <div className="hidden items-center justify-between gap-2 lg:flex">
            <div>
              <h2 className="text-xs font-semibold text-slate-700">
                Connected AI URLs
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {enabledCount} of {channels.length} active
              </p>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onOpenAddModal('upload')}
                aria-label="Upload URL list file"
                title="Upload URLs file (.txt, .csv, .json)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAddModal('single')}
                aria-label="Add single AI URL"
                title="Add single AI URL"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {channels.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-slate-200 p-4 text-center">
              <p className="text-xs text-slate-600">No AI URLs added yet.</p>
              <button
                type="button"
                onClick={() => onOpenAddModal('single')}
                className="mt-2.5 inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add First URL</span>
              </button>
            </div>
          ) : (
            <ul className="space-y-1.5 lg:mt-3" data-testid="sidebar-channel-list">
              {channels.map((channel) => (
                <li
                  key={channel.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 transition-colors hover:bg-slate-50"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <input
                      id={`toggle-${channel.id}`}
                      type="checkbox"
                      checked={channel.enabled}
                      onChange={() => onToggleChannel(channel.id)}
                      aria-label={`Enable ${channel.name}`}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <ProviderMark provider={channel.provider} name={channel.name} />
                    <label
                      htmlFor={`toggle-${channel.id}`}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="block truncate text-xs font-semibold text-slate-900">
                        {channel.name}
                      </span>
                      <span className="block truncate font-mono text-[11px] text-slate-500">
                        {channel.hostname}
                      </span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveChannel(channel.id)}
                    aria-label={`Remove ${channel.name}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-slate-200 p-4">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-slate-700">
              Recent Prompts
            </h2>
          </div>

          {history.length === 0 ? (
            <p className="mt-2.5 text-xs text-slate-400">
              Your sent prompts will appear here.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-1">
              {history.slice(0, 6).map((run) => {
                const isSelected = run.id === selectedRunId;
                return (
                  <li key={run.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectRun(run.id);
                        setMobileExpanded(false);
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 text-left transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-900 font-medium'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="block truncate text-xs">{run.prompt}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-400 tabular-nums">
                        {run.results.length} replies ·{' '}
                        {new Date(run.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
