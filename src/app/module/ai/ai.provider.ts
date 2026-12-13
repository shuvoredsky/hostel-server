import { envVars } from '../../../config/env';

export interface LlmJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface LlmJsonResult {
  rawJson: unknown;
  provider: 'gemini' | 'groq';
}

const REQUEST_TIMEOUT_MS = 8000;

const parseJsonSafe = (text: string): unknown => {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(withoutFence.slice(start, end + 1));
    }
    throw new Error('LLM returned non-JSON response');
  }
};

const callGeminiJson = async (req: LlmJsonRequest): Promise<unknown> => {
  const apiKey = envVars.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY not configured');
  }

  const model = encodeURIComponent(envVars.GEMINI_MODEL);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: req.systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: req.userPrompt }],
        },
      ],
      generationConfig: {
        temperature: req.temperature ?? 0.2,
        maxOutputTokens: req.maxOutputTokens ?? 512,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini API HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Empty response from Gemini');
  }

  return parseJsonSafe(text);
};

const isGroqReasoningModel = (model: string): boolean =>
  model.startsWith('openai/gpt-oss');

const callGroqJson = async (req: LlmJsonRequest): Promise<unknown> => {
  const apiKey = envVars.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY not configured');
  }

  const model = envVars.GROQ_MODEL;
  const isReasoning = isGroqReasoningModel(model);

  const payload: Record<string, unknown> = {
    model,
    temperature: req.temperature ?? 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: req.userPrompt },
    ],
  };

  if (isReasoning) {
    // Low effort keeps latency and token usage low while leaving enough budget
    // for both internal reasoning and the final JSON content.
    payload.reasoning_effort = 'low';
    payload.max_completion_tokens = Math.max(req.maxOutputTokens ?? 512, 1024);
  } else {
    payload.max_tokens = req.maxOutputTokens ?? 512;
  }

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Groq API HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  // Read ONLY message.content; ignore any reasoning field.
  const text = data.choices?.[0]?.message?.content;
  if (!text || !text.trim()) {
    throw new Error('Empty content from Groq');
  }

  return parseJsonSafe(text);
};

export const hasAnyAiProviderKey = (): boolean =>
  Boolean(envVars.GEMINI_API_KEY || envVars.GROQ_API_KEY);

/**
 * Primary: Google Gemini free tier (REST).
 * Fallback: Groq free tier (REST).
 * Throws only if both providers fail or are unconfigured.
 */
export const generateJsonWithFallback = async (
  req: LlmJsonRequest,
): Promise<LlmJsonResult> => {
  if (envVars.GEMINI_API_KEY) {
    try {
      const rawJson = await callGeminiJson(req);
      return { rawJson, provider: 'gemini' };
    } catch (err) {
      console.warn(
        '[AI] Gemini call failed, trying Groq fallback:',
        err instanceof Error ? err.message : 'unknown error',
      );
    }
  }

  if (envVars.GROQ_API_KEY) {
    const rawJson = await callGroqJson(req);
    return { rawJson, provider: 'groq' };
  }

  throw new Error('No AI provider available');
};
