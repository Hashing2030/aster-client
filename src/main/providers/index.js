const { sendAnthropic } = require('./anthropic');
const { sendGemini } = require('./gemini');
const { sendDeepSeek } = require('./deepseek');

async function sendNative({ vendor, apiKey, model, state, userText, options }) {
  const common = { apiKey, model, state, userText, options };
  switch (vendor) {
    case 'anthropic':
      return sendAnthropic(common);
    case 'google':
      return sendGemini(common);
    case 'deepseek':
      return sendDeepSeek(common);
    default:
      throw new Error(`不支持的模型厂商：${vendor}`);
  }
}

module.exports = { sendNative };
