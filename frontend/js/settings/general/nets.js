/* Нейросети, которые можно подключить. id — как на сервере: у роутера это его
   адрес. Список моделей каждая отдаёт сама по OpenAI-совместимому API (адреса
   проверены 24.12.2026).
   Добавить роутер = строка здесь и картинка в assets/routers. */

const FREE = 'бесплатный тариф', RUB = 'оплата в рублях';

export const MAIN = [
  { id: 'gemini', name: 'Gemini', logo: 'assets/brands/gemini.svg', color: '#4E8CF7', keys: 'https://aistudio.google.com/apikey', note: FREE, url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { id: 'groq', name: 'Groq', logo: 'assets/brands/groq.svg', color: '#F55036', keys: 'https://console.groq.com/keys', note: FREE, url: 'https://api.groq.com/openai/v1' },
  { id: 'openai', name: 'ChatGPT', logo: 'assets/brands/openai-white.svg', color: '#10A37F', keys: 'https://platform.openai.com/api-keys', note: 'платный', url: 'https://api.openai.com/v1' },
  { id: 'claude', name: 'Anthropic', logo: 'assets/brands/claude.svg', color: '#D97757', keys: 'https://platform.claude.com/settings/keys', note: 'платный', url: 'https://api.anthropic.com/v1' },
  { id: 'deepseek', name: 'DeepSeek', logo: 'assets/brands/deepseek.svg', color: '#4D6BFE', keys: 'https://platform.deepseek.com/api_keys', note: 'платный', url: 'https://api.deepseek.com/v1' }
];

export const hostOf = url => { try { return new URL(url).host; } catch (e) { return ''; } };

export const ROUTERS = [
  ['openrouter', 'OpenRouter', '#A3D911', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/settings/keys'],
  ['tokenrouter', 'TokenRouter', '#2F6BFF', 'https://api.tokenrouter.com/v1', 'https://www.tokenrouter.com/'],
  ['aitunnel', 'AITunnel', '#7C7FF2', 'https://api.aitunnel.ru/v1', 'https://aitunnel.ru/panel', RUB],
  ['vsegpt', 'VseGPT', '#9AA3B5', 'https://api.vsegpt.ru/v1', 'https://vsegpt.ru/User/API', RUB],
  ['routerai', 'RouterAI', '#4C7DFF', 'https://routerai.ru/api/v1', 'https://routerai.ru/', RUB],
  ['polza', 'Polza.ai', '#A6E22E', 'https://polza.ai/api/v1', 'https://polza.ai/dashboard/api-keys'],
  ['bothub', 'BotHub', '#7A4DFF', 'https://bothub.chat/api/v2/openai/v1', 'https://bothub.chat/profile/for-developers'],
  ['huggingface', 'Hugging Face', '#FFB400', 'https://router.huggingface.co/v1', 'https://huggingface.co/settings/tokens'],
  ['together', 'Together AI', '#EF4CC0', 'https://api.together.xyz/v1', 'https://api.together.ai/settings/api-keys'],
  ['deepinfra', 'DeepInfra', '#6478F0', 'https://api.deepinfra.com/v1/openai', 'https://deepinfra.com/dash/api_keys'],
  ['novita', 'Novita AI', '#23D57C', 'https://api.novita.ai/openai/v1', 'https://novita.ai/settings/key-management'],
  ['requesty', 'Requesty', '#2F74F5', 'https://router.requesty.ai/v1', 'https://app.requesty.ai/'],
  ['aimlapi', 'AI/ML API', '#8B93A7', 'https://api.aimlapi.com/v1', 'https://aimlapi.com/app/keys'],
  ['vercel', 'Vercel AI Gateway', '#8B93A7', 'https://ai-gateway.vercel.sh/v1', 'https://vercel.com/ai-gateway'],
  ['cometapi', 'CometAPI', '#38A3E0', 'https://api.cometapi.com/v1', 'https://www.cometapi.com/'],
  ['nanogpt', 'NanoGPT', '#23A7B5', 'https://nano-gpt.com/api/v1', 'https://nano-gpt.com/api'],
  ['chutes', 'Chutes', '#8B93A7', 'https://llm.chutes.ai/v1', 'https://chutes.ai/app/api'],
  ['ollama', 'Ollama Cloud', '#8B93A7', 'https://ollama.com/v1', 'https://ollama.com/settings/keys']
].map(([file, name, color, url, keys, note]) => ({ id: hostOf(url), name, color, url, keys, note, logo: 'assets/routers/' + file + '.png' }));

export const netById = id => [...MAIN, ...ROUTERS].find(n => n.id === id);

/* Чья модель: значок и цвет по названию. Без логотипа — первая буква. */
const MAKERS = [
  [/deepseek/, 'DeepSeek', '#4D6BFE', 'deepseek.svg'],
  [/claude|anthropic/, 'Anthropic', '#D97757', 'claude.svg'],
  [/gemini|gemma|google/, 'Google', '#4E8CF7', 'gemini.svg'],
  [/gpt|openai|(^|\/)o\d/, 'OpenAI', '#10A37F', 'openai-white.svg'],
  [/grok|x-ai/, 'xAI', '#8B93A7'],
  [/qwen|alibaba/, 'Qwen', '#7C5CFF'],
  [/llama/, 'Llama', '#2D8CFF'],
  [/mi[sx]tral|codestral/, 'Mistral', '#FA520F'],
  [/kimi|moonshot/, 'Kimi', '#5B8DEF'],
  [/glm|z-ai|zai-org/, 'GLM', '#3B82F6'],
  [/minimax/, 'MiniMax', '#F2466B'],
  [/gigachat|sber/, 'GigaChat', '#21A038'],
  [/yandex|alice/, 'Yandex', '#FC3F1D'],
  [/nvidia|nemotron/, 'NVIDIA', '#76B900']
];
export function makerOf(model) {
  const found = MAKERS.find(m => m[0].test(model.toLowerCase()));
  if (found) return { name: found[1], color: found[2], logo: found[3] && 'assets/brands/' + found[3] };
  return { name: model.split('/').pop(), color: '#8B93A7' };
}
