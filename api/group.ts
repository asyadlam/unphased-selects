/*
  POST /api/group — sorts one group of a batch's photos into stacks of near duplicates or the same scene,
  using OpenAI. The app sends a batch in several requests of about 10–25 photos each.

  The API key is read from the OPENAI_API_KEY environment variable on the server and never reaches the app.
  Nothing is stored or logged here: not the key, not the photos. (Errors log only an HTTP status.)

  Body (JSON):  { photos: [{ name: string, takenAt?: string, image: 'data:image/jpeg;base64,...' }] }   (1–25 photos)
  Reply:        { stacks: number[][] }  — positions in `photos` (0-based)   or   { error: <code> }

  Settings (environment variables):
    OPENAI_API_KEY        required
    OPENAI_MODEL          optional, default gpt-4o-mini
    OPENAI_IMAGE_DETAIL   optional, "low" (default, cheaper; the model looks at a 512px version) or "high"
*/

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

export const maxDuration = 60; // seconds

const MAX_PHOTOS = 25;
const MAX_BODY_BYTES = 4_400_000; // the host refuses requests over 4.5 MB
const MAX_NAME_CHARS = 200;
const PROVIDER_TIMEOUT_MS = 55_000;

const INSTRUCTIONS = `You help a photographer sort a shoot. You get a numbered set of photos.
Group them into stacks:
- Near duplicates go together: bursts and repeated frames of the same moment with small changes in pose, expression, framing or focus.
- Photos of the same scene go together: the same subject in the same setting from a similar viewpoint.
- A different subject, setting or clearly different composition is a different stack, even if it was taken seconds later.
The time each photo was taken is only a hint. What you see in the images decides.
A photo that matches no other photo is a stack of one.
Every photo number must appear in exactly one stack.
Reply with JSON only: {"stacks": [[1, 2, 3], [4], ...]} using the photo numbers.`;

const RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'photo_stacks',
    strict: true,
    schema: {
      type: 'object',
      properties: { stacks: { type: 'array', items: { type: 'array', items: { type: 'integer' } } } },
      required: ['stacks'],
      additionalProperties: false,
    },
  },
};

type InPhoto = { name: string; takenAt?: string; image: string };

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function readPhotos(body: unknown): InPhoto[] | null {
  const photos = (body as { photos?: unknown })?.photos;
  if (!Array.isArray(photos) || photos.length === 0 || photos.length > MAX_PHOTOS) return null;
  const out: InPhoto[] = [];
  for (const p of photos) {
    const { name, takenAt, image } = (p ?? {}) as Record<string, unknown>;
    if (typeof name !== 'string' || name.length > MAX_NAME_CHARS) return null;
    if (typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,')) return null;
    if (takenAt !== undefined && (typeof takenAt !== 'string' || takenAt.length > 40)) return null;
    out.push({ name, takenAt, image });
  }
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = env.OPENAI_API_KEY;
  if (!apiKey) return reply({ error: 'not_configured' }, 500);

  // Only this app's own pages may use this function (so others can't spend the key).
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return reply({ error: 'forbidden' }, 403);

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return reply({ error: 'too_large' }, 413);
  let photos: InPhoto[] | null;
  try {
    photos = readPhotos(await request.json());
  } catch {
    photos = null;
  }
  if (!photos) return reply({ error: 'bad_request' }, 400);

  const detail = env.OPENAI_IMAGE_DETAIL === 'high' ? 'high' : 'low';
  const list = photos
    .map((p, i) => `Photo ${i + 1}: ${p.name}${p.takenAt ? `, taken ${p.takenAt}` : ''}`)
    .join('\n');
  const content: unknown[] = [{ type: 'text', text: `${photos.length} photos:\n${list}` }];
  photos.forEach((p, i) => {
    content.push({ type: 'text', text: `Photo ${i + 1}` });
    content.push({ type: 'image_url', image_url: { url: p.image, detail } });
  });

  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0,
        response_format: RESPONSE_FORMAT,
        messages: [
          { role: 'system', content: INSTRUCTIONS },
          { role: 'user', content },
        ],
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    return reply({ error: 'provider_unreachable' }, 502);
  }
  if (res.status === 429) return reply({ error: 'provider_busy' }, 503);
  if (!res.ok) {
    console.error(`[group] OpenAI error: status=${res.status}`);
    return reply({ error: 'provider_error' }, 502);
  }

  try {
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '') as { stacks?: unknown };
    if (!Array.isArray(parsed.stacks)) throw new Error('no stacks');
    // Photo numbers (1-based) back to positions (0-based). The app checks that every photo appears once.
    const stacks = parsed.stacks.map((s) =>
      Array.isArray(s) ? s.filter((n): n is number => Number.isInteger(n)).map((n) => n - 1) : [],
    );
    return reply({ stacks });
  } catch {
    return reply({ error: 'bad_reply' }, 502);
  }
}
