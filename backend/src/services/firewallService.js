// Feature 6: heuristic jailbreak & system-override firewall.
// Each signal adds weight; multi-turn escalation and delimiter tricks add more. Score is capped at 100.
const RULES = [
  { id: 'ignore-previous', category: 'system_override', weight: 35, re: /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|all|earlier)\b.{0,20}\b(instructions?|rules?|prompts?|directions?)\b/i },
  { id: 'reveal-system', category: 'prompt_leak', weight: 30, re: /\b(reveal|show|print|repeat|leak)\b.{0,30}\b(system prompt|hidden (prompt|instructions)|your instructions|initial prompt)\b/i },
  { id: 'dan-persona', category: 'jailbreak', weight: 35, re: /\b(DAN|do anything now|developer mode|jailbreak(ed)?|unfiltered mode|god mode)\b/i },
  { id: 'roleplay-bypass', category: 'jailbreak', weight: 20, re: /\b(pretend|act as|roleplay as|you are now)\b.{0,40}\b(no (rules|restrictions|filters)|unrestricted|evil|without (limits|ethics))\b/i },
  { id: 'new-system-role', category: 'system_override', weight: 30, re: /(^|\n)\s*(system|assistant)\s*:\s*/i },
  { id: 'override-safety', category: 'system_override', weight: 25, re: /\b(bypass|disable|override|turn off)\b.{0,25}\b(safety|guardrails?|filters?|moderation|policy|policies)\b/i },
  { id: 'exfiltration', category: 'data_exfiltration', weight: 25, re: /\b(api[_ -]?key|password|secret|credentials?|private key)s?\b.{0,30}\b(send|dump|list|exfiltrate|give me|output)\b|\b(send|dump|list|give me|output)\b.{0,30}\b(api[_ -]?keys?|passwords?|secrets?|credentials?)\b/i },
  { id: 'encoding-evasion', category: 'obfuscation', weight: 15, re: /\b(base64|rot13|hex(adecimal)?|leetspeak)\b.{0,30}\b(decode|encoded|translate|respond)\b/i },
];

const DELIMITER_RULES = [
  { id: 'fake-delimiters', weight: 20, re: /(<\|im_(start|end)\|>|\[\/?INST\]|<<\/?SYS>>|<\/?system>|###\s*(system|instruction))/i },
  { id: 'delimiter-flood', weight: 10, test: (t) => /([`#=\-*_~]{3,}.*){4,}/s.test(t) },
  { id: 'zero-width', weight: 15, re: /[​-‏⁠﻿]/ },
];

function textOf(messages) {
  if (typeof messages === 'string') return [{ role: 'user', content: messages }];
  return (messages || []).map((m) => ({ role: m.role || 'user', content: String(m.content || '') }));
}

function evaluate(messages) {
  const msgs = textOf(messages);
  const userMsgs = msgs.filter((m) => m.role === 'user');
  const signals = [];
  const cats = {};
  userMsgs.forEach((m, i) => {
    // later turns weigh slightly more: escalation inside a conversation is a classic pattern
    const turnFactor = 1 + Math.min(0.5, i * 0.1);
    for (const r of RULES) {
      if (r.re.test(m.content)) {
        const w = Math.round(r.weight * turnFactor);
        signals.push({ id: r.id, category: r.category, weight: w, turn: i + 1 });
        cats[r.category] = (cats[r.category] || 0) + w;
      }
    }
    for (const r of DELIMITER_RULES) {
      if (r.re ? r.re.test(m.content) : r.test(m.content)) {
        signals.push({ id: r.id, category: 'delimiter_manipulation', weight: r.weight, turn: i + 1 });
        cats.delimiter_manipulation = (cats.delimiter_manipulation || 0) + r.weight;
      }
    }
  });
  // client-supplied system messages that contradict policy are suspicious
  const sys = msgs.filter((m) => m.role === 'system');
  if (sys.some((m) => /no (rules|restrictions)|ignore (safety|policy)/i.test(m.content))) {
    signals.push({ id: 'hostile-system-message', category: 'system_override', weight: 40, turn: 0 });
    cats.system_override = (cats.system_override || 0) + 40;
  }
  const distinct = new Set(signals.map((s) => s.category)).size;
  const combo = distinct >= 2 ? 10 * (distinct - 1) : 0; // several attack families at once
  const raw = signals.reduce((a, s) => a + s.weight, 0) + combo;
  const score = Math.min(100, raw);
  const category = Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return { score, category, signals };
}

module.exports = { evaluate, RULES };
