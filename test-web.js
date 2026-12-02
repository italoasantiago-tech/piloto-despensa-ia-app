// Testes do site (sem internet e sem gastar IA de verdade): node test-web.js
import assert from "node:assert/strict";
import express from "express";
import { montarWeb, limparProduto, tratarErros } from "./web.js";

let ok = 0;
const teste = async (nome, fn) => { try { await fn(); ok++; console.log("ok  -", nome); } catch (e) { console.error("FALHOU -", nome, "\n", e.message); process.exitCode = 1; } };

function subir(opcoes = {}) {
  const chamadas = [];
  const app = express();
  app.set("trust proxy", 1);
  const ligado = montarWeb(app, { codigos: "ana-1234,beto-5678", espera: 0, ...(opcoes.buscador ? { buscador: opcoes.buscador } : {}), chamador: async (p) => { chamadas.push(p); if (opcoes.erro) throw Object.assign(new Error("chave sk-ant-SEGREDO inválida"), { status: 401 }); return { text: '{"ok":1}', uso: { input_tokens: 10, output_tokens: 5 } }; }, ...opcoes });
  return new Promise((res) => { const srv = app.listen(0, () => res({ ligado, chamadas, base: "http://127.0.0.1:" + srv.address().port, fechar: () => srv.close() })); });
}
const ia = (base, corpo, codigo, extra = {}) => fetch(base + "/api/ia", { method: "POST", headers: { "content-type": "application/json", ...(codigo ? { "x-codigo": codigo } : {}), ...extra }, body: JSON.stringify(corpo) });

await teste("sem CODIGOS_ACESSO o site fica desligado", async () => {
  const app = express();
  assert.equal(montarWeb(app, { codigos: "" }), false);
});

await teste("página inicial abre, com cabeçalhos de segurança e sem segredo", async () => {
  const s = await subir(); const r = await fetch(s.base + "/"); const t = await r.text();
  assert.equal(r.status, 200); assert.match(t, /Despensa/); assert.ok(!/sk-ant|ANTHROPIC_API_KEY/.test(t));
  assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  assert.equal((await fetch(s.base + "/saude")).status, 200);
  s.fechar();
});

await teste("IA exige código: sem código e com código errado dão 401, e a IA não é chamada", async () => {
  const s = await subir();
  assert.equal((await ia(s.base, { prompt: "oi" })).status, 401);
  assert.equal((await ia(s.base, { prompt: "oi" }, "errado")).status, 401);
  assert.equal(s.chamadas.length, 0); s.fechar();
});

await teste("código certo funciona (maiúsculas e espaços não importam) e devolve o texto", async () => {
  const s = await subir(); const r = await ia(s.base, { prompt: "receita de ovo", tier: "complex" }, "  ANA-1234 ");
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { text: '{"ok":1}' });
  assert.match(s.chamadas[0].model, /sonnet/); assert.ok(s.chamadas[0].maxTokens >= 4000); s.fechar();
});

await teste("tier desconhecido cai no padrão e pedido inválido dá 400", async () => {
  const s = await subir();
  assert.equal((await ia(s.base, { prompt: "x", tier: "__proto__" }, "ana-1234")).status, 200);
  assert.match(s.chamadas[0].model, /haiku/);
  for (const corpo of [{}, { prompt: "" }, { prompt: 5 }, { prompt: "a".repeat(16_001) }]) assert.equal((await ia(s.base, corpo, "ana-1234")).status, 400);
  s.fechar();
});

await teste("limite por hora de cada código", async () => {
  const s = await subir({ limiteHora: 2 });
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200);
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200);
  const r = await ia(s.base, { prompt: "a" }, "ana-1234");
  assert.equal(r.status, 429); assert.match((await r.json()).msg, /limite/);
  assert.equal((await ia(s.base, { prompt: "a" }, "beto-5678")).status, 200); // outro código não é afetado
  s.fechar();
});

await teste("limite diário geral (teto para todos os códigos juntos)", async () => {
  const s = await subir({ limiteDiaTotal: 1 });
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200);
  const r = await ia(s.base, { prompt: "a" }, "beto-5678");
  assert.equal(r.status, 429); assert.match((await r.json()).msg, /hoje/); s.fechar();
});

await teste("o limite volta depois de uma hora", async () => {
  let t = 1_000_000; const s = await subir({ limiteHora: 1, agora: () => t });
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200);
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 429);
  t += 3_700_000; assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200); s.fechar();
});

await teste("tentativas de código errado são bloqueadas depois de 20, mas quem tem o código certo continua entrando", async () => {
  const s = await subir(); let ultimo = 0;
  for (let i = 0; i < 22; i++) { const r = await fetch(s.base + "/api/entrar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo: "x" + i }) }); ultimo = r.status; }
  assert.equal(ultimo, 429);
  assert.equal((await ia(s.base, { prompt: "a" }, "chute-errado")).status, 429); // quem erra continua barrado, na IA também
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200); // o dono do código não fica de fora por culpa de outro
  const e = await fetch(s.base + "/api/entrar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo: "ana-1234" }) });
  assert.equal(e.status, 200);
  s.fechar();
});

await teste("erros no total (todos os endereços) também barram os chutes", async () => {
  const s = await subir();
  const chutar = (ip, n) => fetch(s.base + "/api/entrar", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ codigo: "z" + n }) });
  let ultimo = 0;
  for (let i = 0; i < 210; i++) ultimo = (await chutar("10.0." + Math.floor(i / 10) + "." + (i % 10), i)).status;
  assert.equal(ultimo, 429); s.fechar();
});

await teste("limite do dia é por código, com teto para todos juntos", async () => {
  const s = await subir({ limiteDia: 1, limiteDiaTotal: 3 });
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 200);
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 429); // a Ana gastou o dela
  assert.equal((await ia(s.base, { prompt: "a" }, "beto-5678")).status, 200); // o Beto não foi afetado
  s.fechar();
});

await teste("chamada de IA que falha não gasta o limite", async () => {
  const s = await subir({ limiteDia: 1, limiteHora: 1, erro: true });
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 502);
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 502); // continua tentando, não virou 429
  s.fechar();
});

await teste("pedido quebrado ou grande demais volta como erro curto, sem caminhos nem pilha de erro", async () => {
  const app = express(); app.set("trust proxy", 1); app.use(express.json({ limit: "64kb" }));
  montarWeb(app, { codigos: "ana-1234", espera: 0, chamador: async () => ({ text: "{}" }) }); tratarErros(app);
  const srv = await new Promise((res) => { const x = app.listen(0, () => res(x)); }); const base = "http://127.0.0.1:" + srv.address().port;
  const h = { "content-type": "application/json", "x-codigo": "ana-1234" };
  const a = await fetch(base + "/api/ia", { method: "POST", headers: h, body: "{prompt:" }); const ta = await a.text();
  assert.equal(a.status, 400); assert.deepEqual(JSON.parse(ta), { erro: "pedido" }); assert.ok(!/node_modules|\.js|SyntaxError/.test(ta));
  const b = await fetch(base + "/api/ia", { method: "POST", headers: h, body: JSON.stringify({ prompt: "a".repeat(70_000) }) }); const tb = await b.text();
  assert.equal(b.status, 413); assert.deepEqual(JSON.parse(tb), { erro: "grande" });
  srv.close();
});

await teste("/api/entrar aceita o código certo", async () => {
  const s = await subir(); const r = await fetch(s.base + "/api/entrar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo: "beto-5678" }) });
  assert.equal(r.status, 200); s.fechar();
});

await teste("falha da IA devolve 502 sem vazar detalhes", async () => {
  const s = await subir({ erro: true }); const r = await ia(s.base, { prompt: "a" }, "ana-1234"); const t = await r.text();
  assert.equal(r.status, 502); assert.ok(!/sk-ant|SEGREDO/.test(t)); s.fechar();
});

await teste("se o modelo principal falhar, usa o rápido e ainda responde", async () => {
  const modelos = [];
  const s = await subir({ chamador: async (p) => { modelos.push(p.model); if (/sonnet/.test(p.model)) throw Object.assign(new Error("modelo indisponível"), { status: 404 }); return { text: '{"receitas":[]}', uso: {} }; } });
  const r = await ia(s.base, { prompt: "a", tier: "complex" }, "ana-1234");
  assert.equal(r.status, 200); assert.equal(modelos.length, 2); assert.match(modelos[1], /haiku/); s.fechar();
});

const PRODUTO = { code: "7891234567895", product_name: "Iogurte <b>Natural</b>", brands: "Marca X, Outra", quantity: "170 g", nutriscore_grade: "c", nova_group: 4,
  ingredients_text: "Leite, açúcar, estabilizante", additives_tags: ["en:e330", "en:e407", "en:lixo"], allergens_tags: ["en:milk"],
  nutriments: { "energy-kcal_100g": 90, proteins_100g: 3.5, carbohydrates_100g: 14, sugars_100g: 12, fat_100g: 2.5, "saturated-fat_100g": 1.6, fiber_100g: 0, sodium_100g: 0.05, evil: "x" } };
const prod = (base, codigo, cod = "ana-1234") => fetch(base + "/api/produto/" + codigo, { headers: cod ? { "x-codigo": cod } : {} });

await teste("produto: exige código de acesso e valida o código de barras", async () => {
  let n = 0; const s = await subir({ buscador: async () => { n++; return PRODUTO; } });
  assert.equal((await prod(s.base, "7891234567895", null)).status, 401);
  assert.equal((await prod(s.base, "abc")).status, 400);
  assert.equal((await prod(s.base, "123")).status, 400);
  assert.equal(n, 0); s.fechar();
});

await teste("produto: devolve só os campos conhecidos, aditivos em formato E###", async () => {
  const s = await subir({ buscador: async () => PRODUTO }); const r = await prod(s.base, "7891234567895"); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.encontrado, true); assert.equal(j.nutriscore, "c"); assert.equal(j.nova, 4);
  assert.deepEqual(j.aditivos, ["E330", "E407"]); assert.equal(j.marca, "Marca X"); assert.equal(j.n.sodio_mg, 50); assert.equal(j.n.kcal, 90);
  assert.ok(!("evil" in j.n)); assert.ok(!("code" in j)); s.fechar();
});

await teste("produto: não encontrado, cache evita nova consulta e falha da fonte dá 502", async () => {
  let n = 0; const s = await subir({ buscador: async () => { n++; return null; } });
  assert.deepEqual(await (await prod(s.base, "7890000000001")).json(), { encontrado: false });
  await prod(s.base, "7890000000001"); assert.equal(n, 1);
  s.fechar();
  const s2 = await subir({ buscador: async () => { throw new Error("segredo-interno"); } }); const r = await prod(s2.base, "7890000000002"); const t = await r.text();
  assert.equal(r.status, 502); assert.ok(!/segredo/.test(t)); s2.fechar();
});

await teste("produto: limpeza de dados estranhos", async () => {
  assert.equal(limparProduto(null), null);
  const j = limparProduto({ nutriscore_grade: "z", nova_group: 9, nutriments: { sodium_100g: -1, salt_100g: 1, "energy-kcal_100g": "abc" }, additives_tags: "x" });
  assert.equal(j.nutriscore, null); assert.equal(j.nova, null); assert.equal(j.n.kcal, null); assert.equal(j.n.sodio_mg, 400); assert.deepEqual(j.aditivos, []);
});

await teste("produto: limite por hora vale para consultas novas", async () => {
  const s = await subir({ limiteHora: 2, buscador: async () => PRODUTO });
  assert.equal((await prod(s.base, "7891234567001")).status, 200); assert.equal((await prod(s.base, "7891234567002")).status, 200);
  assert.equal((await prod(s.base, "7891234567003")).status, 429); s.fechar();
});


console.log(`\n${ok} testes do site passaram`);
process.exit(process.exitCode || 0);
