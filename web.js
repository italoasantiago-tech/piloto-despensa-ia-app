// Site do Despensa Fit (fora do Claude): entrega a página e faz a ponte com a IA.
// A chave da Anthropic fica só aqui no servidor; quem usa o site entra com um código de acesso.
import { readFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import express from "express";
import Anthropic from "@anthropic-ai/sdk";

const PAGINA = path.join(path.dirname(fileURLToPath(import.meta.url)), "public", "index.html");
const MODELO_RAPIDO = process.env.MODEL_FAST || "claude-haiku-5-5";
const MODELO_PRINCIPAL = process.env.MODEL_MAIN || "claude-sonnet-5-5";
const MODELOS = { quick: MODELO_RAPIDO, default: MODELO_RAPIDO, complex: MODELO_PRINCIPAL };
const MAX_TOKENS = { quick: 1500, default: 3000, complex: 6000 };
const MAX_PROMPT = 16_000;
const HORA = 3_600_000;
const DIA = 24 * HORA;

const SISTEMA = `Você é o motor de receitas do app Despensa Fit. Atenda pedidos sobre alimentos, despensa, receitas e cozinha, sempre no formato pedido no texto do usuário. Só se o pedido for claramente sobre outro assunto, sem relação com comida, responda apenas {"erro":"fora_do_escopo"}.`;

// Consulta de produtos por código de barras (Open Food Facts, base aberta; licença ODbL: citar a fonte)
const OFF_URL = "https://world.openfoodfacts.org/api/v2/product/";
const OFF_CAMPOS = "code,product_name,product_name_pt,brands,quantity,nutriscore_grade,nova_group,ingredients_text,ingredients_text_pt,additives_tags,allergens_tags,nutriments";
const txtc = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const numc = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : null; };
export function limparProduto(p) {
  if (!p || typeof p !== "object") return null;
  const n = p.nutriments && typeof p.nutriments === "object" ? p.nutriments : {};
  const sodioG = numc(n.sodium_100g) ?? (numc(n.salt_100g) != null ? numc(n.salt_100g) / 2.5 : null);
  const nutri = String(p.nutriscore_grade ?? "").toLowerCase();
  const nova = Number(p.nova_group);
  return {
    encontrado: true,
    nome: txtc(p.product_name_pt || p.product_name, 120),
    marca: txtc(String(p.brands ?? "").split(",")[0], 60),
    quantidade: txtc(p.quantity, 30),
    nutriscore: /^[a-e]$/.test(nutri) ? nutri : null,
    nova: [1, 2, 3, 4].includes(nova) ? nova : null,
    ingredientes: txtc(p.ingredients_text_pt || p.ingredients_text, 1500),
    aditivos: (Array.isArray(p.additives_tags) ? p.additives_tags : []).map((a) => String(a).replace(/^[a-z]{2}:/, "").toUpperCase()).filter((a) => /^E\d{3,4}[A-Z]?$/.test(a)).slice(0, 30),
    alergenicos: (Array.isArray(p.allergens_tags) ? p.allergens_tags : []).map((a) => txtc(String(a).replace(/^[a-z]{2}:/, ""), 30)).filter(Boolean).slice(0, 15),
    n: {
      kcal: numc(n["energy-kcal_100g"]), prot: numc(n.proteins_100g), carb: numc(n.carbohydrates_100g), acuc: numc(n.sugars_100g),
      gord: numc(n.fat_100g), sat: numc(n["saturated-fat_100g"]), fibra: numc(n.fiber_100g), sodio_mg: sodioG == null ? null : Math.round(sodioG * 1000)
    }
  };
}

const hash = (s) => createHash("sha256").update(s).digest();

export function montarWeb(app, opcoes = {}) {
  const {
    codigos = process.env.CODIGOS_ACESSO,
    limiteHora = Number(process.env.LIMITE_HORA) || 60,
    limiteDia = Number(process.env.LIMITE_DIA) || 300, // por código
    limiteDiaTotal = Number(process.env.LIMITE_DIA_TOTAL) || 800, // todos os códigos juntos
    espera = 1000, // atraso (ms) em tentativas erradas depois do bloqueio
    agora = () => Date.now(),
    chamador = null,
    buscador = null
  } = opcoes;

  const lista = String(codigos || "").split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (!lista.length) {
    console.warn("Site desativado: defina CODIGOS_ACESSO (ex.: ana-7391,beto-2845).");
    return false;
  }
  if (lista.some((c) => c.length < 6)) console.warn("Atenção: há códigos de acesso com menos de 6 caracteres.");
  const hashes = lista.map(hash);

  // devolve o número do código (0, 1, ...) ou -1; compara sempre todos, em tempo constante
  const acharCodigo = (c) => {
    const h = hash(String(c ?? "").trim().toLowerCase());
    let achou = -1;
    hashes.forEach((x, i) => { if (timingSafeEqual(h, x)) achou = i; });
    return achou;
  };

  // limites de uso, guardados na memória (zeram se o servidor reiniciar)
  const usos = new Map();
  const contar = (chave, janela) => {
    const t = agora();
    const v = (usos.get(chave) || []).filter((x) => t - x < janela);
    usos.set(chave, v);
    return v.length;
  };
  const registrar = (chave) => { const v = usos.get(chave) || []; v.push(agora()); usos.set(chave, v); };
  const desfazer = (...chaves) => { for (const c of chaves) { const v = usos.get(c); if (v && v.length) v.pop(); } }; // chamada que falhou não gasta o limite
  setInterval(() => { const t = agora(); for (const [k, v] of usos) if (!v.some((x) => t - x < DIA)) usos.delete(k); }, 10 * 60_000).unref();

  let cliente = null;
  const chamarIA = chamador || (async ({ model, system, prompt, maxTokens }) => {
    cliente ??= new Anthropic({ timeout: 75_000, maxRetries: 1 });
    const r = await cliente.messages.create({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: prompt }] });
    return { text: r.content.filter((b) => b.type === "text").map((b) => b.text).join(""), uso: r.usage, parada: r.stop_reason };
  });

  // consulta de produto: cache por código de barras (dados mudam pouco) e limite para respeitar a fonte
  const cacheProd = new Map();
  const buscarProduto = buscador || (async (codigo) => {
    const r = await fetch(`${OFF_URL}${codigo}.json?fields=${OFF_CAMPOS}`, {
      headers: { "User-Agent": `DespensaFit/1.0 (${process.env.OFF_CONTATO || "contato nao informado"})`, Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    return d && d.status === 1 ? d.product : null;
  });

  let html = readFileSync(PAGINA);
  const cabecalhos = (res) => {
    res.set({
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    });
  };
  const pagina = (_req, res) => { cabecalhos(res); res.type("html").send(html); };
  app.get("/", pagina);
  app.get("/index.html", pagina);
  app.get("/saude", (_req, res) => res.type("text/plain").send("ok"));
  app.get("/robots.txt", (_req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));

  const json = express.json({ limit: "64kb" });
  const MAX_FALHAS = 20; // tentativas de código errado por hora, por endereço
  const MAX_FALHAS_TODOS = 200; // idem, somando todos os endereços

  // Confere o código. Quem tem o código certo nunca fica de fora por causa dos erros de outra pessoa no mesmo endereço;
  // quem erra demais é barrado (429) e ainda espera um pouco antes da resposta. Devolve o número do código ou -1 (já respondeu).
  const conferir = async (res, ip, recebido) => {
    const idx = acharCodigo(recebido);
    if (idx >= 0) return idx;
    const barrado = contar("falha:" + ip, HORA) >= MAX_FALHAS || contar("falha:todos", HORA) >= MAX_FALHAS_TODOS;
    registrar("falha:" + ip); registrar("falha:todos");
    if (barrado) {
      await new Promise((r) => setTimeout(r, espera));
      res.status(429).json({ erro: "limite", msg: "Muitas tentativas. Espere um pouco." });
    } else res.status(401).json({ erro: "codigo" });
    return -1;
  };

  app.post("/api/entrar", json, async (req, res) => {
    if (await conferir(res, req.ip, req.body?.codigo) < 0) return;
    res.json({ ok: true });
  });

  app.post("/api/ia", json, async (req, res) => {
    const ip = req.ip;
    const idx = await conferir(res, ip, req.get("x-codigo"));
    if (idx < 0) return;

    const prompt = req.body?.prompt;
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT) return res.status(400).json({ erro: "pedido" });
    const tier = Object.hasOwn(MODELOS, req.body?.tier) ? req.body.tier : "default";

    if (contar("dia", DIA) >= limiteDiaTotal || contar("dia:" + idx, DIA) >= limiteDia) return res.status(429).json({ erro: "limite", msg: "O limite de uso de hoje foi atingido. Volte amanhã." });
    if (contar("c:" + idx, HORA) >= limiteHora || contar("i:" + ip, HORA) >= limiteHora * 2)
      return res.status(429).json({ erro: "limite", msg: "Você atingiu o limite de uso por hora. Tente de novo mais tarde." });
    registrar("dia"); registrar("dia:" + idx); registrar("c:" + idx); registrar("i:" + ip);

    const t0 = agora();
    try {
      let r;
      try {
        r = await chamarIA({ model: MODELOS[tier], system: SISTEMA, prompt, maxTokens: MAX_TOKENS[tier] });
      } catch (e) {
        // se o modelo principal falhar (sem acesso, sobrecarga...), tenta o modelo rápido em vez de ficar sem resposta
        if (MODELOS[tier] === MODELO_RAPIDO) throw e;
        console.error(`IA ${tier} código#${idx + 1}: modelo ${MODELOS[tier]} falhou (HTTP ${e?.status || "?"} ${String(e?.error?.error?.message || e?.message || "").slice(0, 160)}); usando ${MODELO_RAPIDO}`);
        r = await chamarIA({ model: MODELO_RAPIDO, system: SISTEMA, prompt, maxTokens: MAX_TOKENS[tier] });
      }
      console.log(`IA ${tier} código#${idx + 1} ${agora() - t0}ms tokens ${r.uso?.input_tokens ?? "?"}/${r.uso?.output_tokens ?? "?"} fim=${r.parada ?? "?"}`);
      res.json({ text: String(r.text ?? "") });
    } catch (e) {
      console.error(`IA ${tier} código#${idx + 1} falhou: HTTP ${e?.status || "?"} ${e?.name || ""} ${String(e?.error?.error?.message || e?.message || "").slice(0, 200)}`);
      desfazer("dia", "dia:" + idx, "c:" + idx, "i:" + ip);
      res.status(502).json({ erro: "ia" });
    }
  });

  app.get("/api/produto/:codigo", async (req, res) => {
    const ip = req.ip;
    const idx = await conferir(res, ip, req.get("x-codigo"));
    if (idx < 0) return;
    const codigo = String(req.params.codigo);
    if (!/^\d{8,14}$/.test(codigo)) return res.status(400).json({ erro: "codigo_barras", msg: "O código de barras tem de 8 a 14 números." });

    const t = agora();
    const guardado = cacheProd.get(codigo);
    if (guardado && t - guardado.t < guardado.ttl) return res.json(guardado.v);

    if (contar("pc:" + idx, HORA) >= limiteHora || contar("pi:" + ip, HORA) >= limiteHora * 2)
      return res.status(429).json({ erro: "limite", msg: "Você consultou muitos produtos nesta hora. Tente mais tarde." });
    if (contar("off", 60_000) >= 60) return res.status(429).json({ erro: "limite", msg: "Muitas consultas ao mesmo tempo. Tente de novo em 1 minuto." });
    registrar("pc:" + idx); registrar("pi:" + ip); registrar("off");
    try {
      const bruto = await buscarProduto(codigo);
      const v = bruto ? limparProduto(bruto) : { encontrado: false };
      if (cacheProd.size >= 2000) cacheProd.delete(cacheProd.keys().next().value);
      cacheProd.set(codigo, { t, v, ttl: v.encontrado ? DIA : HORA });
      console.log(`Produto código#${idx + 1} ${v.encontrado ? "achou" : "não achou"} ${agora() - t}ms`);
      res.json(v);
    } catch (e) {
      console.error(`Produto código#${idx + 1} falhou: ${String(e?.message || "").slice(0, 120)}`);
      res.status(502).json({ erro: "fonte", msg: "Não consegui consultar a base de produtos agora." });
    }
  });
  return true;
}

// Último tratador de erros do servidor: nunca devolve a página de erro do Express (que mostra caminhos de arquivo).
export function tratarErros(app) {
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const s = Number(err?.status || err?.statusCode);
    const status = s >= 400 && s < 500 ? s : 500;
    if (status === 500) console.error("Erro no servidor:", String(err?.message || err).slice(0, 200));
    res.status(status).json({ erro: status === 413 ? "grande" : status === 500 ? "servidor" : "pedido" });
  });
}
