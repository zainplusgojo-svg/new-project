import type { FormEvent, KeyboardEvent } from 'react';
import { RefreshCw, Send, Loader2 } from 'lucide-react';
import { SAMPLE_PROMPTS } from '../lib/channels';

interface PromptComposerProps {
  prompt: string;
  onChangePrompt: (value: string) => void;
  onSubmit: () => void;
  isSending: boolean;
  activeCount: number;
  validationError: string | null;
  onRefreshPage?: () => void;
}

export function PromptComposer({
  prompt,
  onChangePrompt,
  onSubmit,
  isSending,
  activeCount,
  validationError,
  onRefreshPage,
}: PromptComposerProps) {
  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onSubmit();
    }
  };

  const showRefreshButton =
    Boolean(onRefreshPage) &&
    Boolean(validationError) &&
    /refresh|reload|reconnect|updated|invalidated/i.test(validationError || '');

  return (
    <section
      aria-label="Prompt composer"
      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <form onSubmit={handleFormSubmit} noValidate>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="broadcast-prompt-input"
            className="text-sm font-semibold text-slate-900"
          >
            Broadcast Prompt
          </label>
          <span className="text-xs text-slate-500 tabular-nums">
            {activeCount === 0
              ? 'No active AI URLs selected'
              : `Routing to ${activeCount} active ${activeCount === 1 ? 'AI URL' : 'AI URLs'}`}
          </span>
        </div>

        <textarea
          id="broadcast-prompt-input"
          rows={3}
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type your question or prompt here (English, Roman Urdu, Urdu, or code)... It will be sent to every enabled AI URL."
          className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
        />

        {validationError && (
          <div
            role="alert"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            <span>{validationError}</span>
            {showRefreshButton && (
              <button
                type="button"
                onClick={onRefreshPage}
                className="inline-flex items-center gap-1 rounded-md bg-red-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Refresh Page</span>
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Try:</span>
            {SAMPLE_PROMPTS.map((sample, index) => (
              <button
                key={sample}
                type="button"
                onClick={() => onChangePrompt(sample)}
                className="max-w-[210px] truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-xs text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100"
                title={sample}
              >
                Sample {index + 1}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">
              Ctrl+Enter to send
            </span>
            <button
              type="submit"
              disabled={isSending}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {isSending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Send to All</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
