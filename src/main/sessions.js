const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { writePrivateFile } = require('./settings');

const EMPTY_TOTALS = Object.freeze({
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costCredits: 0,
});

function titleFromText(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '新对话';
  return clean.length > 34 ? `${clean.slice(0, 34)}…` : clean;
}

function summary(conversation) {
  return {
    id: conversation.id,
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    pinned: Boolean(conversation.pinned),
    workspace: conversation.workspace || null,
    vendor: conversation.vendor,
    vendorLabel: conversation.vendorLabel,
    modelKey: conversation.modelKey,
    modelName: conversation.modelName,
    backend: conversation.backend || 'direct',
    helperEnabled: Boolean(conversation.helperEnabled),
    messageCount: conversation.messages.length,
  };
}

class SessionStore {
  constructor({ dir }) {
    this.dir = dir;
    this.file = path.join(dir, 'conversations.json');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.state = this.#load();
  }

  #load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (parsed?.version === 1 && Array.isArray(parsed.conversations)) {
        return parsed;
      }
    } catch {}
    return { version: 1, conversations: [] };
  }

  #save() {
    writePrivateFile(this.file, JSON.stringify(this.state, null, 2));
  }

  list() {
    return this.state.conversations
      .slice()
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      })
      .map(summary);
  }

  get(id) {
    return this.state.conversations.find((c) => c.id === id) || null;
  }

  createDraft({ model, workspace, thinking = false, backend = 'direct', helperEnabled = false }) {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      title: '新对话',
      createdAt: now,
      updatedAt: now,
      pinned: false,
      workspace: workspace || null,
      vendor: model.vendor,
      vendorLabel: model.vendorLabel,
      protocol: model.protocol,
      modelKey: model.key,
      modelName: model.name,
      pinnedModel: model.pinnedModel,
      backend,
      helperEnabled: Boolean(helperEnabled),
      thinkingEnabled: Boolean(thinking),
      messages: [],
      providerState: {},
      totals: { ...EMPTY_TOTALS },
      lastUsage: null,
    };
  }

  upsert(conversation) {
    const index = this.state.conversations.findIndex((c) => c.id === conversation.id);
    if (index === -1) this.state.conversations.push(conversation);
    else this.state.conversations[index] = conversation;
    this.#save();
    return conversation;
  }

  commitTurn(conversation, { userText, result, usage, costCredits, now = new Date().toISOString() }) {
    const next = structuredClone(conversation);
    if (!next.messages.length) next.title = titleFromText(userText);
    next.updatedAt = now;
    next.providerState = result.state;
    next.messages.push(
      { id: crypto.randomUUID(), role: 'user', content: userText, createdAt: now },
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.assistantText,
        reasoning: result.reasoningText || '',
        createdAt: now,
        usage,
        costCredits: Number.isFinite(costCredits) ? costCredits : null,
        meta: result.meta || null,
      },
    );
    next.lastUsage = usage;
    next.totals = {
      requests: (next.totals?.requests || 0) + 1,
      inputTokens: (next.totals?.inputTokens || 0) + (usage.inputTokens || 0),
      outputTokens: (next.totals?.outputTokens || 0) + (usage.outputTokens || 0),
      cacheReadTokens: (next.totals?.cacheReadTokens || 0) + (usage.cacheReadTokens || 0),
      cacheWriteTokens: (next.totals?.cacheWriteTokens || 0) + (usage.cacheWriteTokens || 0),
      costCredits: (next.totals?.costCredits || 0) + (Number.isFinite(costCredits) ? costCredits : 0),
    };
    return this.upsert(next);
  }

  setPinned(id, pinned) {
    const conversation = this.get(id);
    if (!conversation) throw new Error('会话不存在');
    conversation.pinned = Boolean(pinned);
    this.#save();
    return summary(conversation);
  }

  remove(id) {
    const index = this.state.conversations.findIndex((c) => c.id === id);
    if (index === -1) return false;
    this.state.conversations.splice(index, 1);
    this.#save();
    return true;
  }
}

module.exports = { SessionStore, EMPTY_TOTALS, summary, titleFromText };
