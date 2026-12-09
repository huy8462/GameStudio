// Nhà cung cấp AI của cổng (MOD-WEB-27; ADR-031 phần Gemini/ElevenLabs giữ nguyên, ADR-035 bỏ Claude).
// Khoá chỉ đọc từ biến môi trường của tiến trình ai-gateway, gửi qua header; không log, không trả về client.
export interface Keys {
  gemini?: string;
  elevenlabs?: string;
}

export type Fetch = typeof fetch;

export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Lọc lỗi nhà cung cấp: chỉ giữ mã HTTP, không chép thân (có thể chứa thông tin tài khoản). */
async function check(r: Response, name: string): Promise<Response> {
  if (!r.ok) throw new ProviderError(r.status, `${name} trả ${r.status}`);
  return r;
}

export async function geminiImage(
  f: Fetch,
  key: string,
  model: string,
  prompt: string,
): Promise<{ images: { b64: string; mime: string }[] }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const r = await check(
    await f(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'] },
      }),
      signal: AbortSignal.timeout(120_000),
    }),
    'gemini',
  );
  const j = (await r.json()) as {
    candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
  };
  const images = (j.candidates ?? [])
    .flatMap((c) => c.content?.parts ?? [])
    .flatMap((p) =>
      p.inlineData?.data ? [{ b64: p.inlineData.data, mime: p.inlineData.mimeType ?? 'image/png' }] : [],
    );
  return { images };
}

export async function elevenAudio(
  f: Fetch,
  key: string,
  req: { model: string; text?: string; voiceId?: string; prompt?: string; durationS?: number },
): Promise<Buffer> {
  const tts = req.voiceId && req.text;
  const url = tts
    ? `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(req.voiceId ?? '')}`
    : 'https://api.elevenlabs.io/v1/sound-generation';
  const body = tts
    ? { text: req.text, model_id: req.model }
    : { text: req.prompt ?? req.text ?? '', ...(req.durationS ? { duration_seconds: req.durationS } : {}) };
  const r = await check(
    await f(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    }),
    'elevenlabs',
  );
  return Buffer.from(await r.arrayBuffer());
}
