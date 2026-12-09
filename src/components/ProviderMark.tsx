import type { ChannelProvider } from '../lib/channels';

interface ProviderMarkProps {
  provider: ChannelProvider;
  name: string;
}

const PROVIDER_STYLES: Record<
  ChannelProvider,
  { bg: string; text: string; abbr: string }
> = {
  chatgpt: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800', abbr: 'CG' },
  claude: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-900', abbr: 'CL' },
  meta: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-800', abbr: 'MA' },
  gemini: { bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-800', abbr: 'GM' },
  perplexity: { bg: 'bg-teal-50 border-teal-200', text: 'text-teal-800', abbr: 'PX' },
  grok: { bg: 'bg-slate-100 border-slate-300', text: 'text-slate-900', abbr: 'GK' },
  deepseek: { bg: 'bg-sky-50 border-sky-200', text: 'text-sky-800', abbr: 'DS' },
  custom: { bg: 'bg-slate-100 border-slate-200', text: 'text-slate-700', abbr: 'AI' },
};

export function ProviderMark({ provider, name }: ProviderMarkProps) {
  const style = PROVIDER_STYLES[provider] ?? PROVIDER_STYLES.custom;
  const label =
    provider === 'custom' && name.trim().length >= 2
      ? name.trim().slice(0, 2).toUpperCase()
      : style.abbr;

  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold tracking-tight font-mono ${style.bg} ${style.text}`}
    >
      {label}
    </span>
  );
}
