// Optional Cloudflare Pages Function: zero-cost same-origin proxy for GitHub Gist API
// Strictly allowlists api.github.com/gists and gist.githubusercontent.com; never logs or stores tokens.

const ALLOWED_PREFIXES = [
  'https://api.github.com/gists',
  'https://gist.githubusercontent.com/',
];

export const onRequest = async (context: { request: Request }) => {
  const req = context.request;
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const reqUrl = new URL(req.url);
  const target = reqUrl.searchParams.get('target');
  if (!target || !ALLOWED_PREFIXES.some((prefix) => target.startsWith(prefix))) {
    return new Response(JSON.stringify({ error: 'Forbidden target URL' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const headers = new Headers();
  const auth = req.headers.get('Authorization');
  if (auth) headers.set('Authorization', auth);
  headers.set('Accept', req.headers.get('Accept') || 'application/vnd.github+json');
  headers.set('User-Agent', 'SightWord-PWA-Proxy');
  if (req.headers.get('Content-Type')) {
    headers.set('Content-Type', req.headers.get('Content-Type')!);
  }

  const init: RequestInit = {
    method: req.method,
    headers,
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    init.body = await req.text();
  }

  const upstream = await fetch(target, init);
  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      'Cache-Control': 'no-store',
    },
  });
};
