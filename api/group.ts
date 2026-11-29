/*
  POST /api/group — asks OpenAI about one group of a batch's photos. Two modes:
    "group" (default): sort the photos into stacks of near duplicates or the same scene, and flag clear failures
                       (blurry, eyes closed, too dark, too bright). The app sends a batch in requests of 10–25 photos.
    "pick":            choose the best frame of one stack, with a one-line reason.

  The API key is read from the OPENAI_API_KEY environment variable on the server and never reaches the app.
  Nothing is stored or logged here: not the key, not the photos. (Errors log only an HTTP status.)

  Body (JSON):  { mode?: 'group' | 'pick', photos: [{ name, takenAt?, image: 'data:image/jpeg;base64,...' }] }  (1–25)
  Reply, group: { stacks: number[][], flags: Flag[][] }  — positions in `photos` (0-based); flags per position
  Reply, pick:  { pick: number, reason: string, tied: number[] }
  or            { error: <code> }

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

Also flag clear failures, photo by photo:
- "blurry": the main subject is clearly out of focus or motion-blurred. Intentional background blur is not a failure.
- "eyes_closed": only when a person's face is clearly visible and their eyes are closed, as in a blink. Never for photos without a visible face.
- "too_dark": clearly underexposed, so detail in the subject is lost.
- "too_bright": clearly overexposed, so detail in the subject is lost.
Flag only clear failures. When unsure, don't flag. List only photos that have at least one flag.

Reply with JSON only: {"stacks": [[1, 2, 3], [4], ...], "flags": [{"photo": 2, "flags": ["blurry"]}]} using the photo numbers.`;

const PICK_INSTRUCTIONS = `You choose the best frame in a stack of similar photos for a photographer.
Decide in this order:
1. If there are people in the photos, eyes open beats everything else.
2. The sharpest frame, judged on the main subject.
3. The best exposure.
4. The cleanest subject placement and framing.
Give a one-line reason, at most 20 words, in plain photographer words, saying what makes the pick better,
for example: "Sharpest of the burst, eyes open, horizon level."
If the pick and another frame are genuinely tied and you can't see a real difference, say so, for example:
"Tied with IMG_2042.jpg: no visible difference, either works." and list that photo in tied_with.
Never invent a difference. Refer to other photos by their file names, not their numbers.
Reply with JSON only: {"pick": 3, "reason": "...", "tied_with": []}`;

const FLAGS = ['blurry', 'eyes_closed', 'too_dark', 'too_bright'] as const;

const GROUP_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'photo_stacks',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        stacks: { type: 'array', items: { type: 'array', items: { type: 'integer' } } },
        flags: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              photo: { type: 'integer' },
              flags: { type: 'array', items: { type: 'string', enum: FLAGS } },
            },
            required: ['photo', 'flags'],
            additionalProperties: false,
          },
        },
      },
      required: ['stacks', 'flags'],
      additionalProperties: false,
    },
  },
};

const PICK_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'stack_pick',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        pick: { type: 'integer' },
        reason: { type: 'string' },
        tied_with: { type: 'array', items: { type: 'integer' } },
      },
      required: ['pick', 'reason', 'tied_with'],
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
  let body: unknown = null;
  try {
    body = await request.json();
    photos = readPhotos(body);
  } catch {
    photos = null;
  }
  if (!photos) return reply({ error: 'bad_request' }, 400);
  const mode = (body as { mode?: unknown } | null)?.mode === 'pick' ? 'pick' : 'group';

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
        response_format: mode === 'pick' ? PICK_FORMAT : GROUP_FORMAT,
        messages: [
          { role: 'system', content: mode === 'pick' ? PICK_INSTRUCTIONS : INSTRUCTIONS },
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
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '') as Record<string, unknown>;
    const count = photos.length;
    const position = (n: unknown) => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= count ? (n as number) - 1 : -1);

    if (mode === 'pick') {
      const pick = position(parsed.pick);
      const reason = typeof parsed.reason === 'string' ? parsed.reason.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (pick < 0 || !reason) throw new Error('no pick');
      const tied = (Array.isArray(parsed.tied_with) ? parsed.tied_with : []).map(position).filter((i) => i >= 0 && i !== pick);
      return reply({ pick, reason, tied });
    }

    if (!Array.isArray(parsed.stacks)) throw new Error('no stacks');
    // Photo numbers (1-based) back to positions (0-based). The app checks that every photo appears once.
    const stacks = parsed.stacks.map((s) => (Array.isArray(s) ? s.map(position).filter((i) => i >= 0) : []));
    const flags: string[][] = photos.map(() => []);
    for (const f of Array.isArray(parsed.flags) ? parsed.flags : []) {
      const i = position((f as { photo?: unknown })?.photo);
      const list = (f as { flags?: unknown })?.flags;
      if (i < 0 || !Array.isArray(list)) continue;
      for (const flag of list) {
        if ((FLAGS as readonly unknown[]).includes(flag) && !flags[i].includes(flag)) flags[i].push(flag);
      }
    }
    return reply({ stacks, flags });
  } catch {
    return reply({ error: 'bad_reply' }, 502);
  }
}
