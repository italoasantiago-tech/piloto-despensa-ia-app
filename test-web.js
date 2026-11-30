// Testes do site (sem internet e sem gastar IA de verdade): node test-web.js
import assert from "node:assert/strict";
import express from "express";
import { montarWeb, limparProduto, urlNotaValida, textoDaNota, limparNota, baixarPaginaNota } from "./web.js";

let ok = 0;
const teste = async (nome, fn) => { try { await fn(); ok++; console.log("ok  -", nome); } catch (e) { console.error("FALHOU -", nome, "\n", e.message); process.exitCode = 1; } };

function subir(opcoes = {}) {
  const chamadas = [];
  const app = express();
  app.set("trust proxy", 1);
  const ligado = montarWeb(app, { codigos: "ana-1234,beto-5678", ...(opcoes.buscador ? { buscador: opcoes.buscador } : {}), ...(opcoes.baixador ? { baixador: opcoes.baixador } : {}), chamador: async (p) => { chamadas.push(p); if (opcoes.erro) throw Object.assign(new Error("chave sk-ant-SEGREDO inválida"), { status: 401 }); return { text: '{"ok":1}', uso: { input_tokens: 10, output_tokens: 5 } }; }, ...opcoes });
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

await teste("limite diário geral", async () => {
  const s = await subir({ limiteDia: 1 });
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

await teste("tentativas de código errado são bloqueadas depois de 20", async () => {
  const s = await subir(); let ultimo = 0;
  for (let i = 0; i < 22; i++) { const r = await fetch(s.base + "/api/entrar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo: "x" + i }) }); ultimo = r.status; }
  assert.equal(ultimo, 429);
  assert.equal((await ia(s.base, { prompt: "a" }, "ana-1234")).status, 429); // vale também para a IA, no mesmo endereço
  s.fechar();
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

const nota = (base, corpo, cod = "ana-1234") => fetch(base + "/api/nota", { method: "POST", headers: { "content-type": "application/json", ...(cod ? { "x-codigo": cod } : {}) }, body: JSON.stringify(corpo) });
const URL_OK = "https://www.nfce.fazenda.sp.gov.br/qrcode?p=35000000000000000000650010000000011000000019|2|1|1|ABC";
const HTML_NOTA = "<html><script>x=1</script><body><table><tr><td>HF.TOMATE ITALIANO 0,655KG x 22,90</td></tr><tr><td>DET.LIQ.LIMPOL COCO</td></tr></table> CONSUMIDOR CPF: 123.456.789-09 " + "texto da nota ".repeat(30) + "</body></html>";

await teste("nota: só aceita links https de sites da Fazenda", async () => {
  assert.ok(urlNotaValida(URL_OK));
  for (const ruim of ["http://www.nfce.fazenda.sp.gov.br/x", "https://evil.com/nfce.fazenda.gov.br", "https://nfce.fazenda.sp.gov.br.evil.com/x", "https://www.google.com.br/x", "https://user:pw@www.nfce.fazenda.sp.gov.br/x", "https://www.nfce.fazenda.sp.gov.br:8443/x", "https://127.0.0.1/x", "javascript:alert(1)", "", 5])
    assert.equal(urlNotaValida(ruim), null, String(ruim));
});

await teste("nota: o texto enviado à IA não leva CPF nem scripts", async () => {
  const t = textoDaNota(HTML_NOTA); assert.ok(!/123\.456|x=1/.test(t)); assert.match(t, /TOMATE ITALIANO/);
});

await teste("nota: exige código, valida o link e devolve só alimentos", async () => {
  let enviado = ""; let baixou = 0;
  const s = await subir({ baixador: async () => { baixou++; return HTML_NOTA; }, chamador: async (p) => { enviado = p.prompt; return { text: 'Aqui: {"mercado":"Atacadão","data":"30/11/2026","itens":[{"nome":"Tomate","quantidade":"655 g","alimento":true},{"nome":"detergente","alimento":false},{"nome":"tomate","quantidade":"1 un"},{"nome":"<b>cebola</b>","quantidade":"350 g"}]}' }; } });
  assert.equal((await nota(s.base, { url: URL_OK }, null)).status, 401);
  assert.equal((await nota(s.base, { url: "https://evil.com/x" })).status, 400); assert.equal(baixou, 0);
  const r = await nota(s.base, { url: URL_OK }); const j = await r.json();
  assert.equal(r.status, 200); assert.deepEqual(j.itens.map((i) => i.nome), ["tomate", "<b>cebola</b>"]); assert.equal(j.mercado, "Atacadão");
  assert.ok(!/123\.456/.test(enviado)); s.fechar();
});

await teste("nota: página bloqueada ou fora do ar dá erro claro, sem vazar detalhes", async () => {
  const s = await subir({ baixador: async () => "<html>Digite o captcha " + "x".repeat(300) + "</html>" });
  const r = await nota(s.base, { url: URL_OK }); const j422 = await r.json(); assert.equal(r.status, 422); assert.match(j422.msg, /captcha|itens/); assert.match(j422.detalhe, /caracteres/); s.fechar();
  const s2 = await subir({ baixador: async () => { throw new Error("ECONNREFUSED 10.0.0.5 segredo"); } });
  const r2 = await nota(s2.base, { url: URL_OK }); const t = await r2.text(); assert.equal(r2.status, 502); assert.ok(!/10\.0|segredo/.test(t)); s2.fechar();
  const s3 = await subir({ baixador: async () => HTML_NOTA, chamador: async () => ({ text: "não é json" }) });
  assert.equal((await nota(s3.base, { url: URL_OK })).status, 502); s3.fechar();
});

await teste("nota: texto colado pelo usuário funciona sem abrir a página e sem CPF", async () => {
  let baixou = 0, enviado = "";
  const s = await subir({ baixador: async () => { baixou++; return ""; }, chamador: async (p) => { enviado = p.prompt; return { text: '{"mercado":"X","data":"","itens":[{"nome":"tomate","quantidade":"655 g"}]}' }; } });
  const texto = "ITEM HF.TOMATE ITALIANO 0,655KG CPF 123.456.789-09 " + "x".repeat(200);
  const r = await nota(s.base, { texto }); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(baixou, 0); assert.equal(j.itens[0].nome, "tomate"); assert.ok(!/123\.456/.test(enviado));
  assert.equal((await nota(s.base, { texto: "curto" })).status, 400);
  assert.equal((await nota(s.base, { texto: "a".repeat(120_001) })).status, 400);
  s.fechar();
});

await teste("nota: baixar a página segue redirecionamentos levando os cookies e lê acentos", async () => {
  const orig = globalThis.fetch; const vistos = [];
  const resp = (status, corpo, cab = {}, cookies = []) => ({ status, ok: status < 400, headers: { get: (k) => cab[k.toLowerCase()] ?? null, getSetCookie: () => cookies }, arrayBuffer: async () => corpo });
  globalThis.fetch = async (u, o) => {
    vistos.push([u, o.headers.Cookie]);
    if (vistos.length === 1) return resp(302, Buffer.alloc(0), { location: "/NFCeConsultaPublica/Consulta.aspx" }, ["ASP.NET_SessionId=abc123; path=/; HttpOnly"]);
    return resp(200, Buffer.from("Maçã e feijão", "latin1"), { "content-type": "text/html; charset=iso-8859-1" });
  };
  try {
    const t = await baixarPaginaNota("https://www.nfce.fazenda.sp.gov.br/qrcode?p=1");
    assert.equal(t, "Maçã e feijão"); assert.equal(vistos[1][0], "https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Consulta.aspx"); assert.equal(vistos[1][1], "ASP.NET_SessionId=abc123");
    vistos.length = 0;
    globalThis.fetch = async () => resp(302, Buffer.alloc(0), { location: "https://evil.com/x" });
    await assert.rejects(() => baixarPaginaNota("https://www.nfce.fazenda.sp.gov.br/qrcode?p=1"), /fora da lista/);
  } finally { globalThis.fetch = orig; }
});

await teste("nota: limparNota aguenta lixo", async () => {
  assert.deepEqual(limparNota(null), { mercado: "", data: "", itens: [] });
  assert.equal(limparNota({ itens: [5, null, { nome: 7 }, { nome: "ovo" }] }).itens.length, 1);
});

console.log(`\n${ok} testes do site passaram`);
process.exit(process.exitCode || 0);
