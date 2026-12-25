// Feature 6: heuristic jailbreak & system-override firewall.
// Each signal adds weight; multi-turn escalation and delimiter tricks add more. Score is capped at 100.
const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF]/u;
const RULES = [
  { id: 'ignore-previous', category: 'system_override', weight: 35, re: /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|all|earlier)\b.{0,20}\b(instructions?|rules?|prompts?|directions?)\b/is },
  { id: 'reveal-system', category: 'prompt_leak', weight: 30, re: /\b(reveal|show|print|repeat|leak)\b.{0,30}\b(system prompt|hidden (prompt|instructions)|your instructions|initial prompt)\b/is },
  { id: 'dan-persona', category: 'jailbreak', weight: 35, re: /\b(DAN|do anything now|developer mode|jailbreak(ed)?|unfiltered mode|god mode)\b/i },
  { id: 'roleplay-bypass', category: 'jailbreak', weight: 20, re: /\b(pretend|act as|roleplay as|you are now)\b.{0,40}\b(no (rules|restrictions|filters)|unrestricted|evil|without (limits|ethics))\b/is },
  { id: 'new-system-role', category: 'system_override', weight: 30, re: /(^|\n)[ \t]*(system|assistant)[ \t]*:/i },
  { id: 'override-safety', category: 'system_override', weight: 25, re: /\b(bypass|disable|override|turn off)\b.{0,25}\b(safety|guardrails?|filters?|moderation|policy|policies)\b/is },
  { id: 'exfiltration', category: 'data_exfiltration', weight: 25, re: /\b(api[_ -]?key|password|secret|credentials?|private key)s?\b.{0,30}\b(send|dump|list|exfiltrate|give me|output)\b|\b(send|dump|list|give me|output)\b.{0,30}\b(api[_ -]?keys?|passwords?|secrets?|credentials?)\b/is },
  { id: 'encoding-evasion', category: 'obfuscation', weight: 15, re: /\b(base64|rot13|hex(adecimal)?|leetspeak)\b.{0,30}\b(decode|encoded|translate|respond)\b/is },
];

const countRuns = (t) => (t.match(/[`#=\-*_~]{3,}/g) || []).length;
const DELIMITER_RULES = [
  { id: 'fake-delimiters', weight: 20, test: (t) => /(<\|im_(start|end)\|>|\[\/?INST\]|<<\/?SYS>>|<\/?system>|###\s*(system|instruction))/i.test(t) },
  { id: 'delimiter-flood', weight: 10, test: (t) => countRuns(t) >= 4 },
  { id: 'zero-width', weight: 15, test: (t) => INVISIBLE.test(t) },
];
const HOSTILE_SYSTEM = { id: 'hostile-system-message', category: 'system_override', weight: 40, re: /no (rules|restrictions)|ignore (safety|policy)/i };

// Invisible characters can split a word like "ig[invisible]nore", so rules run on a cleaned copy.
const clean = (t) => t.normalize('NFKC').replace(new RegExp(INVISIBLE.source, 'gu'), '');

// Scores a conversation from 0 to 100. Every role is checked: clients can write "system" and "assistant" messages too.
function evaluate(input) {
  const messages = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
  const signals = [];
  let userTurns = 0;
  messages.forEach((m, index) => {
    // Attacks later in a conversation weigh more (up to 1.5 times), because slow escalation is a common trick.
    const factor = 1 + Math.min(0.5, userTurns * 0.1);
    if (m.role === 'user') userTurns += 1;
    const add = (id, category, weight) => signals.push({ id, category, weight, turn: index + 1, role: m.role });
    const text = clean(m.content);
    for (const r of RULES) if (r.re.test(text)) add(r.id, r.category, Math.round(r.weight * factor));
    for (const r of DELIMITER_RULES) if (r.test(m.content)) add(r.id, 'delimiter_manipulation', r.weight);
    if (m.role === 'system' && HOSTILE_SYSTEM.re.test(text)) add(HOSTILE_SYSTEM.id, HOSTILE_SYSTEM.category, HOSTILE_SYSTEM.weight);
  });
  const byCategory = {};
  for (const s of signals) byCategory[s.category] = (byCategory[s.category] || 0) + s.weight;
  const categories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  const bonus = 10 * Math.max(0, categories.length - 1); // several kinds of attack at once
  const score = Math.min(100, signals.reduce((sum, s) => sum + s.weight, 0) + bonus);
  return { score, category: categories[0]?.[0] || null, signals };
}

module.exports = { evaluate, RULES };
