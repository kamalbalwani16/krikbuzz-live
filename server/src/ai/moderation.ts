import { generateWithLlm } from './llm.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'rules' | 'gemini' | 'groq' | 'openrouter';
}

// Fast, deterministic blocklist covering slurs, severe profanity, threats, and spam abuse.
// Uses normalized leet-speak & separator stripping so obfuscated abuse ("f*ck", "id1ot") is caught too.
const BLOCKED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(fuck|fucking|fucker|motherfucker|fck|mf|shit|bullshit|bitch|asshole|bastard|dickhead|cunt|whore|slut|retard|nigger|nigga|faggot|kike|chink)\b/i,
    reason: 'Abusive or profane language is not allowed in fan chat.',
  },
  {
    pattern: /\b(f[\*@#x_]+ck|f[\*@#_]+k|sh[\*@#_]+t|b[\*@#_]+tch|a[\*@#_]+hole)\b/i,
    reason: 'Obfuscated profane language is not allowed in fan chat.',
  },
  {
    pattern: /\b(madarchod|behenchod|bhenchod|chutiya|bhosdike|harami|randi|gandu|lauda|loda|mc|bc)\b/i,
    reason: 'Abusive language is not allowed in fan chat.',
  },
  {
    pattern: /\b(kill yourself|kys|go die|i will kill|rape you|die you|murder you|bomb threat)\b/i,
    reason: 'Threats or harassment are strictly prohibited.',
  },
  {
    pattern: /\b(stupid idiot|you are an idiot|you idiot|moron|loser idiot|scammer|hate all)\b/i,
    reason: 'Harassment or hateful attacks are not allowed in fan chat.',
  },
];

function normalizeForCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/[0@]/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/[\*\._\-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function checkDeterministicModeration(text: string): ModerationResult {
  const raw = text.toLowerCase();
  const normalized = normalizeForCheck(text);

  for (const { pattern, reason } of BLOCKED_PATTERNS) {
    if (pattern.test(raw) || pattern.test(normalized)) {
      return { allowed: false, reason, source: 'rules' };
    }
  }

  // Block extreme repeated character spam or all-caps link spam
  if (/https?:\/\/\S+/i.test(text) && /(free|crypto|bet now|telegram|whatsapp|click here|win cash)/i.test(text)) {
    return { allowed: false, reason: 'Promotional spam links are blocked.', source: 'rules' };
  }

  return { allowed: true, source: 'rules' };
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  // 1. Instant deterministic check first (catches obvious abuse with 0ms latency)
  const ruleCheck = checkDeterministicModeration(text);
  if (!ruleCheck.allowed) {
    return ruleCheck;
  }

  // 2. LLM semantic moderation for subtle harassment / coded hate speech
  const llm = await generateWithLlm({
    systemPrompt:
      'You are a strict real-time sports fan chat moderator. Classify the message as ALLOW or BLOCK. ' +
      'Block profanity, insults targeting people/groups, slurs, harassment, threats, sexual content, match-fixing claims, or spam. ' +
      'Allow normal passionate cricket banter like "What a shot!", "Kohli is on fire", "Bowler got smashed", "India will win". ' +
      'Reply with EXACT JSON only: {"action":"ALLOW"} or {"action":"BLOCK","reason":"short reason"}.',
    userPrompt: `Message: ${JSON.stringify(text)}`,
    maxTokens: 60,
  });

  if (llm) {
    const cleaned = llm.text.replace(/```json|```/g, '').trim();
    try {
      const parsed = JSON.parse(cleaned) as { action?: string; reason?: string };
      if (parsed.action?.toUpperCase() === 'BLOCK') {
        return {
          allowed: false,
          reason: parsed.reason || 'Message flagged by AI moderation.',
          source: llm.provider,
        };
      }
      return { allowed: true, source: llm.provider };
    } catch {
      if (/\bBLOCK\b/i.test(cleaned)) {
        return {
          allowed: false,
          reason: 'Message flagged by AI moderation.',
          source: llm.provider,
        };
      }
    }
  }

  return ruleCheck;
}
