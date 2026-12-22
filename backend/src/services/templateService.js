// Feature 17: template variable extraction and rendering. Placeholders look like {{variable_name}}.
const extract = (body) => [...new Set([...String(body).matchAll(/\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g)].map((m) => m[1]))];
const render = (body, values = {}) => String(body).replace(/\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g, (m, k) => (values[k] != null && values[k] !== '' ? values[k] : m));
module.exports = { extract, render };
