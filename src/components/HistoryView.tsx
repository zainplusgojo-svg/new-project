import { useState } from 'react';
import { ArrowUpRight, Search, Trash2 } from 'lucide-react';
import type { PromptRun } from '../lib/channels';

interface HistoryViewProps {
  history: PromptRun[];
  onOpenRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
  onClearAll: () => void;
}

export function HistoryView({
  history,
  onOpenRun,
  onDeleteRun,
  onClearAll,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = history.filter((run) =>
    run.prompt.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <section className="mx-auto max-w-[1000px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Prompt History
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Revisit previous prompts and all AI responses collected on your workspace.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 whitespace-nowrap"
          >
            Clear History
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
        <label htmlFor="history-search-input" className="sr-only">
          Search prompt history
        </label>
        <input
          id="history-search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search past prompts..."
          className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            {history.length === 0
              ? 'No prompts sent yet.'
              : 'No prompts match your search.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Send a prompt from the Workspace to compare responses across your AI URLs.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((run) => {
            const successCount = run.results.filter(
              (r) => r.status === 'success',
            ).length;
            return (
              <li
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {run.prompt}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {new Date(run.createdAt).toLocaleString()} · {successCount} of{' '}
                    {run.results.length} succeeded
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenRun(run.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    <span>View Answers</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRun(run.id)}
                    aria-label="Delete prompt run"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
