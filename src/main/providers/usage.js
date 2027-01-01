function numberOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function normalizeDeepSeekUsage(usage = {}) {
  const input = numberOrZero(usage.prompt_tokens);
  const cacheRead = numberOrZero(
    usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens,
  );
  return {
    inputTokens: input,
    outputTokens: numberOrZero(usage.completion_tokens),
    cacheReadTokens: cacheRead,
    cacheWriteTokens: 0,
    totalTokens: numberOrZero(usage.total_tokens) || input + numberOrZero(usage.completion_tokens),
  };
}

function normalizeClaudeUsage(usage = {}) {
  const uncached = numberOrZero(usage.input_tokens);
  const cacheRead = numberOrZero(usage.cache_read_input_tokens);
  const cacheWrite = numberOrZero(usage.cache_creation_input_tokens);
  return {
    inputTokens: uncached + cacheRead + cacheWrite,
    outputTokens: numberOrZero(usage.output_tokens),
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    totalTokens:
      uncached + cacheRead + cacheWrite + numberOrZero(usage.output_tokens),
  };
}

function normalizeGeminiUsage(usage = {}) {
  const input = numberOrZero(usage.promptTokenCount);
  const candidates = numberOrZero(usage.candidatesTokenCount);
  const thoughts = numberOrZero(usage.thoughtsTokenCount);
  return {
    inputTokens: input,
    outputTokens: candidates + thoughts,
    cacheReadTokens: numberOrZero(usage.cachedContentTokenCount),
    cacheWriteTokens: 0,
    totalTokens:
      numberOrZero(usage.totalTokenCount) || input + candidates + thoughts,
  };
}

module.exports = {
  normalizeDeepSeekUsage,
  normalizeClaudeUsage,
  normalizeGeminiUsage,
};
