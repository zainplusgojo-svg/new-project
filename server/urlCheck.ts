import { assertPublicUrlSafe } from './ssrf.ts';

export interface UrlProbeReport {
  reachable: boolean;
  iframeAllowed: boolean;
  httpStatus?: number;
  title?: string;
  note: string;
}

function checkIframeAllowed(headers: Headers): boolean {
  const xfo = (headers.get('x-frame-options') || '').toLowerCase();
  if (xfo.includes('deny') || xfo.includes('sameorigin')) {
    return false;
  }
  const csp = (headers.get('content-security-policy') || '').toLowerCase();
  if (csp.includes('frame-ancestors')) {
    const match = /frame-ancestors\s+([^;]+)/i.exec(csp);
    if (match) {
      const rule = match[1].trim();
      if (!rule.includes('*')) {
        return false;
      }
    }
  }
  return true;
}

export async function probeUrlFrameSupport(
  rawUrl: string,
): Promise<UrlProbeReport> {
  const safeUrl = await assertPublicUrlSafe(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9',
        'User-Agent': 'PromptBridge-Verifier/1.0',
      },
      redirect: 'manual',
      signal: controller.signal,
    });

    const iframeAllowed = checkIframeAllowed(res.headers);
    const body = await res.text();
    const titleMatch = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(body);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : undefined;

    if (!iframeAllowed) {
      return {
        reachable: true,
        iframeAllowed: false,
        httpStatus: res.status,
        title,
        note: 'This site blocks website iframes. Use the Browser Connector extension to send prompts and receive its real answers here.',
      };
    }

    return {
      reachable: res.status < 500,
      iframeAllowed: true,
      httpStatus: res.status,
      title,
      note: 'Reachable and allows embedded iframe view or Browser Connector automation.',
    };
  } catch (err) {
    return {
      reachable: false,
      iframeAllowed: false,
      note:
        err instanceof Error
          ? `Reachability check note: ${err.message}`
          : 'Could not verify site headers.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
