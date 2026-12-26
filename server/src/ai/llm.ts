import { config } from '../config.js';

export type LlmProviderName = 'gemini' | 'groq' | 'openrouter';

export interface LlmResponse {
  text: string;
  provider: LlmProviderName;
}

function getPreferredProviders(): LlmProviderName[] {
  const available: LlmProviderName[] = [];
  if (config.geminiApiKey) available.push('gemini');
  if (config.groqApiKey) available.push('groq');
  if (config.openRouterApiKey) available.push('openrouter');

  if (config.llmProvider !== 'auto' && available.includes(config.llmProvider as LlmProviderName)) {
    const preferred = config.llmProvider as LlmProviderName;
    return [preferred, ...available.filter((p) => p !== preferred)];
  }
  return available;
}

export function getActiveLlmProvider(): LlmProviderName | 'grounded' {
  const list = getPreferredProviders();
  return list.length > 0 ? list[0] : 'grounded';
}

async function callGemini(systemPrompt: string, userPrompt: string, maxTokens: number): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(config.llmTimeoutMs),
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!text) throw new Error('Gemini returned empty text');
  return text;
}

async function callOpenAiCompatible(params: {
  url: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const res = await fetch(params.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders || {}),
    },
    signal: AbortSignal.timeout(config.llmTimeoutMs),
    body: JSON.stringify({
      model: params.model,
      temperature: 0.2,
      max_tokens: params.maxTokens,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`LLM HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('LLM returned empty content');
  return text;
}

/**
 * Generates text using the configured LLM provider (Gemini -> Groq -> OpenRouter).
 * Returns null if no API key is configured or if every provider fails/times out.
 */
export async function generateWithLlm(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
}): Promise<LlmResponse | null> {
  const providers = getPreferredProviders();
  const maxTokens = params.maxTokens ?? 180;

  for (const provider of providers) {
    try {
      let text = '';
      if (provider === 'gemini') {
        text = await callGemini(params.systemPrompt, params.userPrompt, maxTokens);
      } else if (provider === 'groq') {
        text = await callOpenAiCompatible({
          url: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: config.groqApiKey,
          model: config.groqModel,
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          maxTokens,
        });
      } else if (provider === 'openrouter') {
        text = await callOpenAiCompatible({
          url: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: config.openRouterApiKey,
          model: config.openRouterModel,
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          maxTokens,
          extraHeaders: { 'HTTP-Referer': 'https://krikbuzz.live', 'X-Title': 'Krikbuzz Live' },
        });
      }
      if (text) return { text, provider };
    } catch {
      // Try next provider or gracefully fall back to deterministic grounded output
    }
  }
  return null;
}

/**
 * Extract all numeric tokens from a string (integers and decimals) for grounding verification.
 */
export function extractNumbers(text: string): string[] {
  const matches = text.match(/\b\d+(?:\.\d+)?\b/g);
  return matches ? matches : [];
}

/**
 * Verifies that every numeric token appearing in `candidate` is explicitly allowed
 * (appears in the grounded facts JSON or is a trivial small cricket constant).
 */
export function verifyNumbersGrounded(candidate: string, allowedSourceText: string): boolean {
  const allowedTokens = new Set(extractNumbers(allowedSourceText));
  // Normalize decimal forms like "12.0" -> "12"
  for (const tok of Array.from(allowedTokens)) {
    const n = Number(tok);
    if (!Number.isNaN(n)) {
      allowedTokens.add(String(n));
      if (Number.isInteger(n)) {
        allowedTokens.add(String(n));
      }
    }
  }

  const candidateNums = extractNumbers(candidate);
  for (const num of candidateNums) {
    const normalized = String(Number(num));
    if (!allowedTokens.has(num) && !allowedTokens.has(normalized)) {
      return false;
    }
  }
  return true;
}
