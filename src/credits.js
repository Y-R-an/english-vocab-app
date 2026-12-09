// 积分与成本口径：先把「花多少钱」算清楚，再换成积分。
// 成本 = 输入 token × 输入单价 + 输出 token × 输出单价（单价按 ¥/百万 token）。
// 积分 = 成本 × 加价倍数 ÷ 每积分代表的人民币金额，向上取整，至少 1 分。
// 默认 1 积分 = ¥0.01 成本额度，加价 2 倍（即用户付的是成本的两倍，一半用于服务器与更新）。
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export const PRICE_IN = num(process.env.DEEPSEEK_PRICE_IN, 2); // ¥ / 1M input tokens
export const PRICE_OUT = num(process.env.DEEPSEEK_PRICE_OUT, 8); // ¥ / 1M output tokens
export const CREDIT_YUAN = num(process.env.CREDIT_YUAN, 0.01);
export const MARKUP = num(process.env.CREDIT_MARKUP, 2);

export const FREE_CREDITS = 100;

export const PLANS = {
  free: { id: 'free', name: '免费', priceCents: 0, credits: FREE_CREDITS, history: 20, days: 0 },
  plus: { id: 'plus', name: '轻量', priceCents: 1900, credits: 600, history: 200, days: 30 },
  pro: { id: 'pro', name: '标准', priceCents: 4900, credits: 2000, history: 1000, days: 30 },
};

export const PACKS = [
  { id: 'p100', credits: 100, priceCents: 900 },
  { id: 'p300', credits: 300, priceCents: 2400 },
  { id: 'p800', credits: 800, priceCents: 5900 },
];

export function usageCost(usage = {}) {
  const pin = Number(usage.prompt_tokens || 0);
  const pout = Number(usage.completion_tokens || 0);
  const inYuan = (pin * PRICE_IN) / 1e6;
  const outYuan = (pout * PRICE_OUT) / 1e6;
  return { promptTokens: pin, completionTokens: pout, costYuan: inYuan + outYuan };
}

export function creditsFor(usage) {
  const { promptTokens, completionTokens, costYuan } = usageCost(usage);
  if (!promptTokens && !completionTokens) return 0;
  return Math.max(1, Math.ceil((costYuan * MARKUP) / CREDIT_YUAN));
}

export const planOf = (id) => PLANS[id] || PLANS.free;
