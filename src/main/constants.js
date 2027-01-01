const OHMYGPT_BASE_URL = 'https://api.ohmygpt.com';

// The protocol and cache behaviour belong to the real model vendor, never to
// the relay that happens to deliver the request.
const VENDORS = Object.freeze({
  deepseek: {
    key: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-completions',
    provider: 'deepseek',
  },
  anthropic: {
    key: 'anthropic',
    label: 'Claude',
    protocol: 'anthropic-messages',
    provider: 'anthropic',
  },
  google: {
    key: 'google',
    label: 'Gemini',
    protocol: 'google-generative-ai',
    provider: 'google',
  },
});

// A quiet, static system prompt. Nothing volatile (time, workspace, memory)
// belongs here: changing one byte here invalidates every provider-side cache.
const SYSTEM_PROMPT =
  'You are Aster, a calm, precise and helpful AI assistant. ' +
  'Reply in the language the user writes in. Be clear and direct. ' +
  'When a question is ambiguous, ask a brief clarifying question instead of guessing.';

const PREFERRED_MODELS = [
  'deepseek/deepseek-v4.1-flash-1214',
  'anthropic/claude-haiku-4-5',
  'google/gemini-2.5-flash-lite',
];

module.exports = {
  OHMYGPT_BASE_URL,
  VENDORS,
  SYSTEM_PROMPT,
  PREFERRED_MODELS,
};
