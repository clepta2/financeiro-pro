// financeiro-pro-api — cálculos financeiros públicos, sem chave e sem cotação.
// Só leitura/cálculo: GET/HEAD/OPTIONS. Qualquer escrita retorna 405.
const SERVICE = "financeiro-pro-api";
const VERSION = "1.2.0";
const CATALOG_URL = "https://ponteshub.com.br/"; // exceção: menu voltar ao catálogo
const RATE_LIMIT = 60; // requisições por minuto por IP
const __FINANCEIRO_OPENAPI_ETAG = 'W/"financeiro-openapi-108cf2f39a9cf283"';
const RATE_WINDOW_MS = 60_000;
const MAX_QUERY = 2048;
const buckets = new Map();

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatBRL = (v) => brl.format(v);
export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

function baseHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Resource-Policy": "cross-origin",
    ...extra,
  };
}
function json(data, status = 200, cache = "public, max-age=300") {
  return new Response(JSON.stringify(data), {
    status,
    headers: baseHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status >= 400 ? "no-store" : cache,
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    }),
  });
}
const fail = (erro, campo, exemplo) =>
  json({ ok: false, erro, ...(campo ? { campo } : {}), ...(exemplo ? { exemplo } : {}) }, 400);

// ---- Evidência separada de conclusão + texto para pessoa (aditivo) ----
// Toda resposta JSON ganha `mensagem` simples, `evidencia` (observado,
// derivado, inferência, desconhecido, limitações) e `detalhe` técnico.
// Erro ganha também `proximoPasso`. Observado é o que você informou;
// derivado é o cálculo desta API. Nenhuma taxa de mercado é inventada.
const pct = (v) => `${String(round2(v)).replace(".", ",")}%`;
function mensagemFinanceiro(path, corpo) {
  if (corpo.ok === false) return corpo.erro;
  const r = corpo.resultado || {};
  if (path === "/health") return `A API está no ar, na versão ${VERSION}. Próximo passo: veja os exemplos em /api/docs.`;
  if (path === "/api/docs" || path === "/api") return "Aqui estão as rotas da API. Próximo passo: abra um dos exemplos para ver um cálculo de verdade.";
  if (path === "/api/juros") return `Com esses números, o montante fica em ${r.montante_formatado} (juros de ${r.juros_formatado}). Próximo passo: confira se a taxa e o período são os do seu contrato.`;
  if (path === "/api/parcelamento" && r.sistema === "sac") return `Ficam ${r.parcelas} parcelas decrescentes de ${r.primeira_parcela_formatado} a ${r.ultima_parcela_formatado}, total de ${r.total_pago_formatado}. Próximo passo: confira se a taxa informada é a do seu contrato, com tarifas incluídas.`;
  if (path === "/api/parcelamento") return `Ficam ${r.parcelas} parcelas de ${r.valor_parcela_formatado}, total de ${r.total_pago_formatado}. Próximo passo: confira se a taxa informada é a do seu contrato, com tarifas incluídas.`;
  if (path === "/api/desconto") return `O preço cai de ${r.preco_original_formatado} para ${r.preco_final_formatado} (desconto de ${r.valor_desconto_formatado}). Próximo passo: confira se o desconto vale para a forma de pagamento que você vai usar.`;
  if (path === "/api/margem") return r.preco_sugerido_formatado
    ? `Para essa margem, o preço sugerido é ${r.preco_sugerido_formatado}. Próximo passo: confira se o custo informado inclui taxas, frete e impostos.`
    : `A margem fica em ${pct(r.margem_percentual)} e o markup em ${pct(r.markup_percentual)} (lucro bruto de ${r.lucro_bruto_formatado}). Próximo passo: confira se o custo informado inclui taxas, frete e impostos.`;
  if (path === "/api/ponto-equilibrio") return `Você precisa vender ${r.unidades_inteiras} unidades para empatar (receita de ${r.receita_equilibrio_formatado}). Próximo passo: confira se todos os custos fixos do período entraram na conta.`;
  if (path === "/api/dre") return `O lucro líquido fica em ${r.lucro_liquido_formatado}, margem líquida de ${pct(r.margem_liquida_percentual)}. Próximo passo: confira se deduções, custos, despesas e impostos estão completos.`;
  if (path === "/api/formatar") return `O valor formatado é ${r.formatado}.`;
  return "Cálculo pronto. Veja os detalhes abaixo.";
}
function evidenciaFinanceiro(path, url, corpo) {
  const parametros = Object.fromEntries(url.searchParams);
  const observado = Object.entries(parametros).map(([k, v]) => `${k}=${v}`);
  if (!observado.length) observado.push(`requisição GET ${path} recebida, sem parâmetros`);
  const derivado = [];
  if (corpo.ok === false) derivado.push("nenhum cálculo foi feito: a entrada foi recusada");
  else if (path === "/health") derivado.push(`serviço respondeu online na versão ${VERSION}`);
  else if (path === "/api/docs" || path === "/api") derivado.push(`${corpo.rotas.length} rotas listadas`);
  else if (corpo.resultado) {
    for (const [k, v] of Object.entries(corpo.resultado)) {
      if (k === "tabela" || k.endsWith("_formatado")) continue;
      derivado.push(`${k}=${v}`);
    }
    if (corpo.resultado.tabela) derivado.push(`tabela de amortização com ${corpo.resultado.tabela.length} parcela(s)`);
  }
  return {
    observado,
    derivado,
    inferencia: [],
    desconhecido: [
      "As taxas, tarifas, seguros e condições reais do seu contrato não foram informados; o cálculo usa só os números recebidos.",
      "Impostos, inflação e mudanças de taxa ao longo do período não entram, salvo se você incluí-los nos valores informados.",
    ],
    limitacoes: [
      "Resultado é cálculo/estimativa com os números informados: não é cotação, taxa de mercado nem recomendação de investimento ou de crédito.",
    ],
  };
}
function proximoPassoFinanceiro(path, corpo, status) {
  if (status === 405) return "Use GET: esta API é só leitura e cálculo, não aceita escrita.";
  if (status === 429) return "Aguarde cerca de um minuto e tente de novo.";
  if (status === 414) return "Encurte a URL, deixando só os parâmetros necessários, e tente de novo.";
  if (status === 404) return "Veja as rotas disponíveis em /api/docs e use uma delas.";
  if (corpo.campo) return `Corrija o parâmetro ${corpo.campo}${corpo.exemplo ? `, por exemplo ${corpo.exemplo}` : ""} e tente de novo.`;
  return "Confira os parâmetros informados e tente de novo; os exemplos estão em /api/docs.";
}
async function enriquecerFinanceiro(resp, url) {
  const path = url.pathname;
  if (path === "/openapi.json" || path === "/api/openapi.json") return resp;
  if (!(resp.headers.get("content-type") || "").includes("application/json")) return resp;
  let corpo;
  try { corpo = JSON.parse(await resp.clone().text()); } catch { return resp; }
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return resp;
  corpo.mensagem = mensagemFinanceiro(path, corpo);
  corpo.evidencia = evidenciaFinanceiro(path, url, corpo);
  corpo.detalhe = { versao: VERSION, rota: path, metodo: "GET", parametros: Object.fromEntries(url.searchParams) };
  if (corpo.ok === false) corpo.proximoPasso = proximoPassoFinanceiro(path, corpo, resp.status);
  return new Response(JSON.stringify(corpo), { status: resp.status, headers: resp.headers });
}

// Aceita 1234.56, 1234,56 e 1.234,56. Rejeita texto e notação estranha.
export function parseNum(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  let s = String(raw).trim().replace(/^R\$\s*/i, "").replace(/%$/, "").trim();
  if (!/^-?[\d.,]+$/.test(s)) return NaN;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
function num(params, names, { required = true, min = -Infinity, max = Infinity, integer = false, def = null } = {}) {
  let raw = null, used = names[0];
  for (const n of names) if (params.has(n)) { raw = params.get(n); used = n; break; }
  if (raw === null) {
    if (!required) return { value: def };
    return { error: fail(`Parâmetro obrigatório ausente: ${names[0]}`, names[0]) };
  }
  const v = parseNum(raw);
  if (Number.isNaN(v)) return { error: fail(`Valor inválido em ${used}. Use número, ex.: 1234.56 ou 1.234,56`, used) };
  if (integer && !Number.isInteger(v)) return { error: fail(`${used} deve ser número inteiro`, used) };
  if (v < min || v > max) return { error: fail(`${used} fora da faixa permitida (${min} a ${max})`, used) };
  return { value: v };
}
const money = (v) => ({ valor: round2(v), formatado: formatBRL(round2(v)) });
function withFormatted(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = typeof v === "number" ? round2(v) : v;
    if (typeof v === "number" && /(valor|preco|custo|total|juros|parcela|receita|lucro|resultado|desconto|montante|principal|saldo|amortizacao|despesas|deducoes|impostos)/.test(k) && !/(percentual|taxa|margem|markup|periodos|parcelas|unidades)/.test(k))
      out[`${k}_formatado`] = formatBRL(round2(v));
  }
  return out;
}

// ---- Cálculos (puros, testáveis) ----
export function calcJuros(principal, taxaPercentual, periodos, tipo) {
  const i = taxaPercentual / 100;
  const montante = tipo === "simples" ? principal * (1 + i * periodos) : principal * Math.pow(1 + i, periodos);
  return { tipo, principal, taxa_percentual_periodo: taxaPercentual, periodos, juros: montante - principal, montante };
}
export function calcParcelamento(valor, parcelas, taxaPercentual, sistema = "price") {
  const i = taxaPercentual / 100;
  if (sistema === "sac") {
    const tabelaSac = [];
    for (let n = 1; n <= parcelas; n++) {
      const saldoAntes = round2(valor * (1 - (n - 1) / parcelas));
      const saldoDepois = n === parcelas ? 0 : round2(valor * (1 - n / parcelas));
      const amortizacao = round2(saldoAntes - saldoDepois);
      const juros = round2(saldoAntes * i);
      tabelaSac.push({ parcela: n, valor_parcela: round2(amortizacao + juros), juros, amortizacao, saldo_devedor: saldoDepois });
    }
    const totalSac = round2(tabelaSac.reduce((s, l) => s + l.valor_parcela, 0));
    const totalJurosSac = round2(tabelaSac.reduce((s, l) => s + l.juros, 0));
    return { valor_financiado: valor, parcelas, taxa_percentual_periodo: taxaPercentual, sistema: "sac", primeira_parcela: tabelaSac[0].valor_parcela, ultima_parcela: tabelaSac[tabelaSac.length - 1].valor_parcela, total_pago: totalSac, total_juros: totalJurosSac, tabela: tabelaSac };
  }
  const parcela = i === 0 ? valor / parcelas : (valor * i) / (1 - Math.pow(1 + i, -parcelas));
  let saldo = valor;
  const tabela = [];
  for (let n = 1; n <= parcelas; n++) {
    const juros = saldo * i;
    const amortizacao = parcela - juros;
    saldo = Math.max(0, saldo - amortizacao);
    tabela.push({ parcela: n, valor_parcela: round2(parcela), juros: round2(juros), amortizacao: round2(amortizacao), saldo_devedor: round2(saldo) });
  }
  if (tabela.length) {
    const ultima = tabela[tabela.length - 1];
    const amortAntes = tabela.slice(0, -1).reduce((s, l) => s + l.amortizacao, 0);
    ultima.amortizacao = round2(valor - amortAntes);
    ultima.valor_parcela = round2(ultima.juros + ultima.amortizacao);
    ultima.saldo_devedor = 0;
  }
  const total = round2(tabela.reduce((s, l) => s + l.valor_parcela, 0));
  const totalJuros = round2(tabela.reduce((s, l) => s + l.juros, 0));
  return { valor_financiado: valor, parcelas, taxa_percentual_periodo: taxaPercentual, sistema: "price", valor_parcela: parcela, total_pago: total, total_juros: totalJuros, tabela };
}
export function calcDesconto(preco, descontoPercentual) {
  const desconto = (preco * descontoPercentual) / 100;
  return { preco_original: preco, desconto_percentual: descontoPercentual, valor_desconto: desconto, preco_final: preco - desconto };
}
export function calcMargem(custo, preco) {
  const lucro = preco - custo;
  return { custo, preco, lucro_bruto: lucro, margem_percentual: preco === 0 ? 0 : (lucro / preco) * 100, markup_percentual: custo === 0 ? 0 : (lucro / custo) * 100 };
}
export function calcPontoEquilibrio(custosFixos, preco, custoVariavel) {
  const mc = preco - custoVariavel;
  const unidades = custosFixos / mc;
  return { custos_fixos: custosFixos, preco_unitario: preco, custo_variavel_unitario: custoVariavel, margem_contribuicao_unitaria: mc, margem_contribuicao_percentual: (mc / preco) * 100, unidades_equilibrio: Math.ceil(unidades * 100) / 100, unidades_inteiras: Math.ceil(unidades), receita_equilibrio: Math.ceil(unidades) * preco };
}
export function calcDRE(d) {
  const receitaLiquida = d.receitaBruta - d.deducoes;
  const lucroBruto = receitaLiquida - d.custos;
  const resultadoOperacional = lucroBruto - d.despesas;
  const lucroAntesImpostos = resultadoOperacional + d.outrasReceitas - d.outrasDespesas;
  const lucroLiquido = lucroAntesImpostos - d.impostos;
  const pct = (v) => (receitaLiquida === 0 ? 0 : (v / receitaLiquida) * 100);
  return {
    receita_bruta: d.receitaBruta, deducoes: d.deducoes, receita_liquida: receitaLiquida,
    custos: d.custos, lucro_bruto: lucroBruto, margem_bruta_percentual: pct(lucroBruto),
    despesas_operacionais: d.despesas, resultado_operacional: resultadoOperacional, margem_operacional_percentual: pct(resultadoOperacional),
    outras_receitas: d.outrasReceitas, outras_despesas: d.outrasDespesas,
    lucro_antes_impostos: lucroAntesImpostos, impostos: d.impostos,
    lucro_liquido: lucroLiquido, margem_liquida_percentual: pct(lucroLiquido),
  };
}

const ENDPOINTS = [
  { rota: "/api/juros", descricao: "Juros simples ou compostos", exemplo: "/api/juros?principal=1000&taxa=1&periodos=12&tipo=composto" },
  { rota: "/api/parcelamento", descricao: "Parcelamento Price (padrão) ou SAC com amortização", exemplo: "/api/parcelamento?valor=1200&parcelas=12&taxa=1.99" },
  { rota: "/api/desconto", descricao: "Desconto percentual ou em valor", exemplo: "/api/desconto?preco=200&desconto=15" },
  { rota: "/api/margem", descricao: "Margem e markup, ou preço a partir de custo + margem/markup", exemplo: "/api/margem?custo=80&preco=100" },
  { rota: "/api/ponto-equilibrio", descricao: "Ponto de equilíbrio em unidades e receita", exemplo: "/api/ponto-equilibrio?custos_fixos=10000&preco=100&custo_variavel=60" },
  { rota: "/api/dre", descricao: "DRE simples a partir dos valores informados", exemplo: "/api/dre?receita=100000&deducoes=10000&custos=40000&despesas=20000&impostos=5000" },
  { rota: "/api/formatar", descricao: "Formata um valor em BRL (R$)", exemplo: "/api/formatar?valor=1234.56" },
  { rota: "/health", descricao: "Estado do serviço", exemplo: "/health" },
  { rota: "/api/docs", descricao: "Lista de rotas em JSON", exemplo: "/api/docs" },
  { rota: "/openapi.json", descricao: "Especificação OpenAPI 3.1", exemplo: "/openapi.json" },
  { rota: "/fontes", descricao: "Fontes e termos dos cálculos", exemplo: "/fontes" },
];

const FONTES = {"fontes":[{"campo":"juros simples e compostos, parcelamento pelas tabelas Price e SAC, desconto, margem e markup, ponto de equilíbrio, DRE simples e formatação em BRL","fonte":"Fórmulas matemáticas compiladas nesta API, aplicadas só sobre os números recebidos na chamada (principal, taxa, períodos, preço, custo e demais parâmetros declarados em cada rota). Nenhum dado externo entra no cálculo: esta API não busca taxa, índice, cotação nem tarifa em tempo de uso.","termo":"Resultado é cálculo/estimativa com os números informados: não é cotação, taxa de mercado nem recomendação de investimento ou de crédito. Impostos, inflação, tarifas, seguros e mudanças de taxa ao longo do período não entram, salvo se incluídos nos valores informados."},{"campo":"taxa, tarifa e condições usadas em cada cálculo","fonte":"Quem chama a API: a taxa e as condições são as informadas nos parâmetros da requisição, porque a API não conhece o contrato de ninguém.","termo":"Confira se a taxa e o período são os do seu contrato antes de usar o resultado. Taxa informada errada gera cálculo certo sobre número errado."},{"campo":"formatação de valores em real (R$)","fonte":"Formatação feita nesta API a partir do valor numérico recebido, no padrão monetário brasileiro declarado nas respostas (separador de milhar, vírgula decimal e prefixo R$).","termo":"Formatar não altera o valor nem arredonda o cálculo por trás: o campo numérico da resposta é o valor de referência."}],"ok":true};

function rateLimit(request) {
  const ip = request.headers.get("cf-connecting-ip") || "anon";
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now - b.start >= RATE_WINDOW_MS) { b = { start: now, count: 0 }; buckets.set(ip, b); }
  b.count++;
  if (buckets.size > 10000) for (const [k, v] of buckets) if (now - v.start >= RATE_WINDOW_MS) buckets.delete(k);
  // __ozCotaObservavel20261217
  return { retry: b.count > RATE_LIMIT ? Math.ceil((b.start + RATE_WINDOW_MS - now) / 1000) : 0, remaining: Math.max(0, RATE_LIMIT - b.count), reset: Math.ceil((b.start + RATE_WINDOW_MS) / 1000) };
}

function handleCalc(path, params) {
  let r;
  switch (path) {
    case "/api/juros": {
      const principal = num(params, ["principal", "valor"], { min: 0, max: 1e12 });
      const taxa = num(params, ["taxa", "taxa_percentual"], { min: 0, max: 100 });
      const periodos = num(params, ["periodos", "meses"], { min: 1, max: 1200, integer: true });
      const tipo = (params.get("tipo") || "composto").toLowerCase();
      for (const x of [principal, taxa, periodos]) if (x.error) return x.error;
      if (!["composto", "simples"].includes(tipo)) return fail("tipo deve ser composto ou simples", "tipo", ENDPOINTS[0].exemplo);
      r = calcJuros(principal.value, taxa.value, periodos.value, tipo);
      if (!Number.isFinite(r.montante)) return fail("Resultado fora da faixa calculável; reduza taxa ou períodos");
      break;
    }
    case "/api/parcelamento": {
      const valor = num(params, ["valor", "principal"], { min: 0.01, max: 1e12 });
      const parcelas = num(params, ["parcelas"], { min: 1, max: 360, integer: true });
      const taxa = num(params, ["taxa", "taxa_percentual"], { required: false, def: 0, min: 0, max: 50 });
      const sistema = (params.get("sistema") || "price").toLowerCase();
      for (const x of [valor, parcelas, taxa]) if (x.error) return x.error;
      if (!["price", "sac"].includes(sistema)) return fail("sistema deve ser price ou sac", "sistema", ENDPOINTS[1].exemplo);
      r = calcParcelamento(valor.value, parcelas.value, taxa.value, sistema);
      break;
    }
    case "/api/desconto": {
      const preco = num(params, ["preco", "valor"], { min: 0, max: 1e12 });
      if (preco.error) return preco.error;
      if (params.has("valor_desconto")) {
        const vd = num(params, ["valor_desconto"], { min: 0, max: 1e12 });
        if (vd.error) return vd.error;
        if (vd.value > preco.value) return fail("valor_desconto maior que o preço", "valor_desconto");
        r = { preco_original: preco.value, valor_desconto: vd.value, desconto_percentual: preco.value === 0 ? 0 : (vd.value / preco.value) * 100, preco_final: preco.value - vd.value };
      } else {
        const d = num(params, ["desconto", "desconto_percentual"], { min: 0, max: 100 });
        if (d.error) return d.error;
        r = calcDesconto(preco.value, d.value);
      }
      break;
    }
    case "/api/margem": {
      const custo = num(params, ["custo"], { min: 0.01, max: 1e12 });
      if (custo.error) return custo.error;
      if (params.has("preco")) {
        const preco = num(params, ["preco"], { min: 0.01, max: 1e12 });
        if (preco.error) return preco.error;
        r = calcMargem(custo.value, preco.value);
      } else if (params.has("margem")) {
        const m = num(params, ["margem"], { min: -1000, max: 99.99 });
        if (m.error) return m.error;
        const preco = custo.value / (1 - m.value / 100);
        r = { ...calcMargem(custo.value, preco), preco_sugerido: preco };
      } else if (params.has("markup")) {
        const m = num(params, ["markup"], { min: -99.99, max: 100000 });
        if (m.error) return m.error;
        const preco = custo.value * (1 + m.value / 100);
        r = { ...calcMargem(custo.value, preco), preco_sugerido: preco };
      } else return fail("Informe preco, margem ou markup", "preco", ENDPOINTS[3].exemplo);
      break;
    }
    case "/api/ponto-equilibrio": {
      const fixos = num(params, ["custos_fixos", "fixos"], { min: 0, max: 1e12 });
      const preco = num(params, ["preco"], { min: 0.01, max: 1e12 });
      const cv = num(params, ["custo_variavel", "variavel"], { min: 0, max: 1e12 });
      for (const x of [fixos, preco, cv]) if (x.error) return x.error;
      if (preco.value <= cv.value) return fail("preco deve ser maior que custo_variavel, senão não há equilíbrio", "preco");
      r = calcPontoEquilibrio(fixos.value, preco.value, cv.value);
      break;
    }
    case "/api/dre": {
      const get = (names) => num(params, names, { required: false, def: 0, min: 0, max: 1e12 });
      const receita = num(params, ["receita", "receita_bruta"], { min: 0, max: 1e12 });
      const deducoes = get(["deducoes"]), custos = get(["custos", "cmv"]), despesas = get(["despesas", "despesas_operacionais"]);
      const outrasReceitas = get(["outras_receitas"]), outrasDespesas = get(["outras_despesas"]), impostos = get(["impostos"]);
      for (const x of [receita, deducoes, custos, despesas, outrasReceitas, outrasDespesas, impostos]) if (x.error) return x.error;
      r = calcDRE({ receitaBruta: receita.value, deducoes: deducoes.value, custos: custos.value, despesas: despesas.value, outrasReceitas: outrasReceitas.value, outrasDespesas: outrasDespesas.value, impostos: impostos.value });
      break;
    }
    case "/api/formatar": {
      const valor = num(params, ["valor"], { min: -1e12, max: 1e12 });
      if (valor.error) return valor.error;
      return json({ ok: true, resultado: { valor: round2(valor.value), moeda: "BRL", formatado: formatBRL(round2(valor.value)) } });
    }
    default:
      return json({ ok: false, erro: "Rota não encontrada", rotas: ENDPOINTS.map((e) => e.rota) }, 404);
  }
  const { tabela, ...rest } = r;
  return json({ ok: true, resultado: { ...withFormatted(rest), ...(tabela ? { tabela } : {}) } });
}


const PARAMS = {
  "/api/juros": [["principal","number",true,"Valor inicial"],["taxa","number",true,"Taxa percentual por período"],["periodos","integer",true,"Número de períodos"],["tipo","string",false,"composto (padrão) ou simples"]],
  "/api/parcelamento": [["valor","number",true,"Valor financiado"],["parcelas","integer",true,"1 a 360"],["taxa","number",false,"Taxa percentual por período (padrão 0)"],["sistema","string",false,"price (padrão) ou sac"]],
  "/api/desconto": [["preco","number",true,"Preço original"],["desconto","number",false,"Desconto percentual"],["valor_desconto","number",false,"Desconto em valor (alternativa ao percentual)"]],
  "/api/margem": [["custo","number",true,"Custo unitário"],["preco","number",false,"Preço de venda"],["margem","number",false,"Margem percentual desejada"],["markup","number",false,"Markup percentual desejado"]],
  "/api/ponto-equilibrio": [["custos_fixos","number",true,"Custos fixos do período"],["preco","number",true,"Preço unitário"],["custo_variavel","number",true,"Custo variável unitário"]],
  "/api/dre": [["receita","number",true,"Receita bruta"],["deducoes","number",false,"Deduções (padrão 0)"],["custos","number",false,"Custos (padrão 0)"],["despesas","number",false,"Despesas operacionais (padrão 0)"],["outras_receitas","number",false,"Outras receitas (padrão 0)"],["outras_despesas","number",false,"Outras despesas (padrão 0)"],["impostos","number",false,"Impostos (padrão 0)"]],
  "/api/formatar": [["valor","number",true,"Valor a formatar em BRL"]],
};
function openApi(origin) {
  // --- frente A 2026-12-18 16:06: schema do 200 no /openapi.json (fila id113) ---
  // Schemas derivados das respostas reais conferidas no vivo em 2026-12-18.
  // So a spec muda: nenhuma resposta, rota, cota ou header foi alterado.
  // Nada volatil entra aqui: a spec sai com Cache-Control 300 e sem ETag.
  const __S = { type: "string" }, __N = { type: "number" }, __I = { type: "integer" }, __B = { type: "boolean" };
  const __arr = (items) => ({ type: "array", items });
  const __obj = (properties, required) => ({ type: "object", properties,
    ...(required ? { required } : {}), additionalProperties: true });
  const __refEvidencia = { $ref: "#/components/schemas/Evidencia" };
  const __refDetalhe = { $ref: "#/components/schemas/Detalhe" };
  const __refErro = { $ref: "#/components/schemas/EnvelopeErro" };
  const __env = (resultado) => __obj({ ok: __B, resultado, mensagem: __S,
    evidencia: __refEvidencia, detalhe: __refDetalhe },
    ["ok", "resultado", "mensagem", "evidencia", "detalhe"]);
  const __par = (base) => ({ [base]: __N, [`${base}_formatado`]: __S });
  const __Resultados = {
    "/api/juros": __obj({ tipo: __S, ...__par("principal"), taxa_percentual_periodo: __N,
      periodos: __I, ...__par("juros"), ...__par("montante") },
      ["tipo", "principal", "principal_formatado", "taxa_percentual_periodo", "periodos",
       "juros", "juros_formatado", "montante", "montante_formatado"]),
    "/api/parcelamento": __obj({ ...__par("valor_financiado"), parcelas: __I,
      taxa_percentual_periodo: __N, sistema: __S, ...__par("valor_parcela"),
      ...__par("primeira_parcela"), ...__par("ultima_parcela"), ...__par("total_pago"),
      ...__par("total_juros"),
      tabela: __arr(__obj({ parcela: __I, valor_parcela: __N, juros: __N,
        amortizacao: __N, saldo_devedor: __N },
        ["parcela", "valor_parcela", "juros", "amortizacao", "saldo_devedor"])) },
      ["valor_financiado", "valor_financiado_formatado", "parcelas", "taxa_percentual_periodo",
       "sistema", "total_pago", "total_pago_formatado",
       "total_juros", "total_juros_formatado", "tabela"]),
    "/api/desconto": __obj({ ...__par("preco_original"), desconto_percentual: __N,
      ...__par("valor_desconto"), ...__par("preco_final") },
      ["preco_original", "preco_original_formatado", "desconto_percentual", "valor_desconto",
       "valor_desconto_formatado", "preco_final", "preco_final_formatado"]),
    "/api/margem": __obj({ ...__par("custo"), ...__par("preco"), ...__par("lucro_bruto"),
      margem_percentual: __N, markup_percentual: __N, ...__par("preco_sugerido") },
      ["custo", "custo_formatado", "preco", "preco_formatado", "lucro_bruto",
       "lucro_bruto_formatado", "margem_percentual", "markup_percentual"]),
    "/api/ponto-equilibrio": __obj({ ...__par("custos_fixos"), ...__par("preco_unitario"),
      ...__par("custo_variavel_unitario"), margem_contribuicao_unitaria: __N,
      margem_contribuicao_percentual: __N, unidades_equilibrio: __N, unidades_inteiras: __I,
      ...__par("receita_equilibrio") },
      ["custos_fixos", "custos_fixos_formatado", "preco_unitario", "preco_unitario_formatado",
       "custo_variavel_unitario", "custo_variavel_unitario_formatado",
       "margem_contribuicao_unitaria", "margem_contribuicao_percentual", "unidades_equilibrio",
       "unidades_inteiras", "receita_equilibrio", "receita_equilibrio_formatado"]),
    "/api/dre": __obj({ ...__par("receita_bruta"), ...__par("deducoes"),
      ...__par("receita_liquida"), ...__par("custos"), ...__par("lucro_bruto"),
      margem_bruta_percentual: __N, ...__par("despesas_operacionais"),
      ...__par("resultado_operacional"), margem_operacional_percentual: __N,
      ...__par("outras_receitas"), ...__par("outras_despesas"),
      ...__par("lucro_antes_impostos"), ...__par("impostos"), ...__par("lucro_liquido"),
      margem_liquida_percentual: __N },
      ["receita_bruta", "receita_bruta_formatado", "deducoes", "deducoes_formatado",
       "receita_liquida", "receita_liquida_formatado", "custos", "custos_formatado",
       "lucro_bruto", "lucro_bruto_formatado", "margem_bruta_percentual",
       "despesas_operacionais", "despesas_operacionais_formatado", "resultado_operacional",
       "resultado_operacional_formatado", "margem_operacional_percentual", "outras_receitas",
       "outras_receitas_formatado", "outras_despesas", "outras_despesas_formatado",
       "lucro_antes_impostos", "lucro_antes_impostos_formatado", "impostos",
       "impostos_formatado", "lucro_liquido", "lucro_liquido_formatado",
       "margem_liquida_percentual"]),
    "/api/formatar": __obj({ valor: __N, moeda: __S, formatado: __S },
      ["valor", "moeda", "formatado"]),
  };
  const __Schema200 = {
    "/api/juros": __env(__Resultados["/api/juros"]),
    "/api/parcelamento": __env(__Resultados["/api/parcelamento"]),
    "/api/desconto": __env(__Resultados["/api/desconto"]),
    "/api/margem": __env(__Resultados["/api/margem"]),
    "/api/ponto-equilibrio": __env(__Resultados["/api/ponto-equilibrio"]),
    "/api/dre": __env(__Resultados["/api/dre"]),
    "/api/formatar": __env(__Resultados["/api/formatar"]),
    "/health": __obj({ ok: __B, status: __S, service: __S, version: __S,
      chave_obrigatoria: __B, mensagem: __S, evidencia: __refEvidencia, detalhe: __refDetalhe },
      ["ok", "status", "service", "version", "chave_obrigatoria", "mensagem", "evidencia", "detalhe"]),
    "/api/docs": __obj({ ok: __B, service: __S, version: __S, chave_obrigatoria: __B,
      metodos: __arr(__S), limite_por_minuto_ip: __I, catalogo: __S,
      rotas: __arr(__obj({ rota: __S, descricao: __S, exemplo: __S },
        ["rota", "descricao", "exemplo"])),
      mensagem: __S, evidencia: __refEvidencia, detalhe: __refDetalhe },
      ["ok", "service", "version", "chave_obrigatoria", "metodos", "limite_por_minuto_ip",
       "catalogo", "rotas", "mensagem", "evidencia", "detalhe"]),
    "/fontes": __obj({ ok: __B,
      fontes: __arr(__obj({ campo: __S, fonte: __S, termo: __S },
        ["campo", "fonte", "termo"])),
      mensagem: __S, evidencia: __refEvidencia, detalhe: __refDetalhe },
      ["ok", "fontes", "mensagem", "evidencia", "detalhe"]),
  };
  const __Components = { schemas: {
    Evidencia: __obj({ observado: __arr(__S), derivado: __arr(__S), inferencia: __arr(__S),
      desconhecido: __arr(__S), limitacoes: __arr(__S) },
      ["observado", "derivado", "inferencia", "desconhecido", "limitacoes"]),
    Detalhe: { type: "object", properties: { versao: __S, rota: __S, metodo: __S,
      parametros: { type: "object", additionalProperties: { type: "string" } } },
      required: ["versao", "rota", "metodo", "parametros"], additionalProperties: true },
    EnvelopeErro: __obj({ ok: __B, erro: __S, campo: __S, mensagem: __S,
      evidencia: __refEvidencia, detalhe: __refDetalhe, proximoPasso: __S },
      ["ok", "erro", "mensagem", "evidencia", "detalhe", "proximoPasso"]),
  } };
  const paths = {};
  for (const e of ENDPOINTS) {
    if (e.rota === "/openapi.json") continue;
    const schema200 = __Schema200[e.rota];
    paths[e.rota] = { get: {
      summary: e.descricao, operationId: e.rota.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, ""),
      parameters: (PARAMS[e.rota] || []).map(([name, type, required, description]) =>
        ({ name, in: "query", required, description, schema: { type, ...(name === "sistema" ? { enum: ["price", "sac"] } : {}) } })),
      responses: { 200: { description: "Resultado do cálculo",
          ...(schema200 ? { content: { "application/json": { schema: schema200 } } } : {}) },
        400: { description: "Parâmetro inválido",
          content: { "application/json": { schema: __refErro } } },
        404: { description: "Rota não encontrada" }, 405: { description: "Método não permitido" },
        429: { description: "Limite de requisições atingido" } },
    } };
  }
  return { openapi: "3.1.0",
    info: { title: "Financeiro Pro", version: VERSION,
      description: "API pública de cálculos financeiros. Sem chave, só leitura/cálculo (GET). Não fornece cotação nem recomendação de investimento. Toda resposta JSON traz mensagem simples, evidencia (observado, derivado, inferência, desconhecido e limitações) e detalhe técnico; erro traz proximoPasso.",
      license: { name: "MIT" } },
    servers: [{ url: origin }], components: __Components, paths };
}

const __PAGINA_PONTE_FINANCEIRO = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>Financeiro Pro • Juros, parcelamento e margem</title>\n<meta name=\"description\" content=\"Calcula juros simples e compostos, parcelamento pela tabela Price, desconto, margem, ponto de equilíbrio e DRE simples com os números informados. Não é cotação nem recomendação. Sem chave obrigatória, só leitura.\">\n<link rel=\"icon\" type=\"image/svg+xml\" href=\"https://ponteshub.com.br/brand/favicon.svg\">\n<link rel=\"apple-touch-icon\" href=\"https://ponteshub.com.br/brand/apple-touch-icon.png\">\n<link rel=\"stylesheet\" href=\"https://ponteshub.com.br/styles.css?v=4.0.0\">\n<style>\n.content-wrap{max-width:1180px}\n.hero{background:linear-gradient(135deg,var(--forest-950),var(--forest-850));border-radius:var(--radius-xl);padding:30px 32px;color:#fff;box-shadow:var(--shadow-lg);margin-bottom:18px}\n.hero h1{margin:0 0 10px;color:#fff;font-family:Manrope,sans-serif;font-size:32px;line-height:1.15;letter-spacing:-.03em}\n.hero p{margin:0;max-width:760px;color:#cfe0d8;font-size:14.5px;line-height:1.65}\n.pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}\n.pill{padding:5px 12px;border-radius:var(--radius-full);background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);color:var(--mint-light);font-size:11px;font-weight:700}\n.aviso{margin-top:16px;padding:12px 14px;border-radius:var(--radius-md);background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.4);color:#fde68a;font-size:13px;line-height:1.55}\n.grid2{display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start}\n.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:18px 0}\n.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-lg);padding:22px;box-shadow:var(--shadow-sm)}\n.card h2{margin:0 0 6px;font-size:19px;letter-spacing:-.02em;color:var(--ink)}\n.card h3{margin:0 0 6px;font-size:15px;color:var(--ink)}\n.card p,.card li{color:var(--muted);font-size:13.5px;line-height:1.6}\n.kicker{font-size:10px;font-weight:800;letter-spacing:1.2px;color:var(--emerald);text-transform:uppercase}\nlabel{display:block;font-weight:700;font-size:13px;margin:14px 0 5px;color:var(--ink-secondary)}\ninput{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:var(--radius-md);border:1px solid var(--line-hover);background:var(--paper);color:var(--ink);font-size:17px;font-weight:700}\ninput:focus{outline:2px solid var(--mint);outline-offset:2px}\n.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}\n.chip{padding:6px 13px;border-radius:var(--radius-full);border:1px solid var(--line-hover);background:var(--paper-elevated);color:var(--ink-secondary);font-weight:700;font-size:12.5px;cursor:pointer}\n.chip:hover{border-color:var(--mint);color:var(--ink)}\n.btn{margin-top:16px;padding:12px 22px;border:0;border-radius:var(--radius-full);background:var(--mint);color:var(--forest-950);font-weight:800;font-size:15px;cursor:pointer;box-shadow:0 4px 14px var(--mint-glow)}\n.btn.alt{background:var(--forest-900);color:#fff;box-shadow:var(--shadow-sm)}\n.results{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}\n.result{background:var(--paper-elevated);border:1px solid var(--line-light);border-radius:var(--radius-md);padding:13px 15px;min-width:0}\n.result span{display:block;font-size:10.5px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:var(--subtle)}\n.result strong{display:block;margin-top:3px;font-size:19px;color:var(--ink);letter-spacing:-.02em;overflow-wrap:anywhere}\n.result small{display:block;margin-top:2px;color:var(--muted);font-size:12px;overflow-wrap:anywhere}\n.lista{display:grid;gap:8px;margin-top:14px}\n.item{display:flex;gap:10px;align-items:center;width:100%;box-sizing:border-box;text-align:left;padding:10px 13px;border:1px solid var(--line-light);border-radius:var(--radius-md);background:var(--paper-elevated);color:var(--ink);cursor:pointer;font-size:13.5px}\n.item:hover{border-color:var(--mint)}\n.item b{font-size:14px}\n.item small{color:var(--muted);margin-left:auto;text-align:right;overflow-wrap:anywhere}\n.terminal{margin-top:18px;background:var(--forest-950);border-radius:var(--radius-lg);overflow:hidden;box-shadow:var(--shadow-md)}\n.term-top{display:flex;align-items:center;gap:8px;padding:11px 16px;background:var(--forest-900);color:#cfe0d8;font-size:12px}\n.dot{width:10px;height:10px;border-radius:50%;flex:none}\n.tabs{margin-left:auto;display:flex;gap:6px}\n.tab{padding:5px 13px;border-radius:var(--radius-full);border:1px solid rgba(255,255,255,.16);background:transparent;color:#cfe0d8;font-weight:700;font-size:12px;cursor:pointer}\n.tab.on{background:var(--mint);color:var(--forest-950);border-color:var(--mint)}\n.terminal pre{margin:0;padding:16px;color:var(--mint-light);font-family:\"JetBrains Mono\",ui-monospace,Consolas,monospace;font-size:12.5px;line-height:1.65;overflow:auto;white-space:pre-wrap;word-break:break-word;max-height:340px}\n.term-foot{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 16px;background:var(--forest-900);color:#cfe0d8;font-size:12.5px}\n.term-foot .btn{margin:0;padding:9px 18px;font-size:13.5px}\n.method{font-weight:800;color:var(--mint)}\n.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:14px}\n.step{background:var(--paper-elevated);border:1px solid var(--line-light);border-radius:var(--radius-md);padding:16px}\n.step b{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--mint);color:var(--forest-950);margin-bottom:10px}\n.tblwrap{overflow-x:auto}\ntable{width:100%;border-collapse:collapse;font-size:13px}\ntd{padding:9px 8px;border-bottom:1px solid var(--line-light);color:var(--muted);vertical-align:top}\ncode{font-family:\"JetBrains Mono\",ui-monospace,Consolas,monospace;font-size:12.5px;color:var(--ink-secondary);overflow-wrap:anywhere}\nfooter{padding:20px 36px 30px;border-top:1px solid var(--line);color:var(--subtle);font-size:12.5px;text-align:center}\n@media(max-width:900px){.grid2,.grid3,.steps{grid-template-columns:1fr}.hero{padding:24px 20px}.hero h1{font-size:26px}.content-wrap{padding:20px 16px 44px}.topbar{padding:0 16px}}\n@media(max-width:820px){.app-shell{grid-template-columns:minmax(0,1fr)}.sidebar{position:static;height:auto}.results{grid-template-columns:1fr 1fr}}\n@media(max-width:480px){.results{grid-template-columns:1fr}}\nselect{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:var(--radius-md);border:1px solid var(--line-hover);background:var(--paper);color:var(--ink);font-size:17px;font-weight:700}\nselect:focus{outline:2px solid var(--mint);outline-offset:2px}\n.veredito{margin-top:14px;padding:14px 16px;border-radius:var(--radius-md);font-size:14px;line-height:1.55}\n.veredito.ok{background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.45);color:var(--ink)}\n.veredito.erro{background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);color:var(--ink)}\n.ponte-seta{font-size:17px;line-height:1}\n.tblwrap table{table-layout:fixed}\n.tblwrap td:first-child{overflow-wrap:anywhere}\n</style>\n<style>\n#btn-topo{position:fixed;right:18px;bottom:18px;z-index:50;width:44px;height:44px;border:0;border-radius:50%;background:var(--mint);color:var(--forest-950);font-size:20px;font-weight:800;cursor:pointer;box-shadow:var(--shadow-md);display:none}\n#btn-topo.on{display:block}\n.result strong.desc{font-size:15px;line-height:1.45}\n</style>\n</head>\n<body>\n<div class=\"app-shell\">\n<aside class=\"sidebar\" aria-label=\"Navegação principal\">\n<a class=\"brand\" href=\"https://ponteshub.com.br/#catalogo\" aria-label=\"Ponte API, catálogo\">\n<span class=\"brand-mark\"><img src=\"https://ponteshub.com.br/brand/ponte-mark.svg\" alt=\"\" width=\"26\" height=\"26\"></span>\n<span><strong>ponte</strong><small>API MARKET</small></span>\n</a>\n<nav class=\"primary-nav\">\n<div class=\"nav-section-label\">Funcionalidades</div>\n<a class=\"nav-link\" href=\"#teste\">Calcular juros</a>\n<a class=\"nav-link\" href=\"#como\">Como funciona</a>\n<a class=\"nav-link\" href=\"#rotas\">Rotas da API</a>\n<div class=\"nav-section-label\">Projeto</div>\n<a class=\"nav-link\" href=\"https://ponteshub.com.br/\"><span class=\"ponte-seta\">←</span> Ponte API</a>\n<a class=\"nav-link\" href=\"https://ponteshub.com.br/#catalogo\">← Voltar ao catálogo</a>\n<a class=\"nav-link\" href=\"https://financeiro-pro-api.diffstore264.workers.dev/health\">Health</a>\n<a class=\"nav-link\" href=\"https://financeiro-pro-api.diffstore264.workers.dev/fontes\">Fontes</a>\n</nav>\n<div class=\"sidebar-bottom\">\n<a class=\"status-row\" href=\"https://financeiro-pro-api.diffstore264.workers.dev/health\"><span class=\"status-dot\"></span><span id=\"side-status\">Status medido ao abrir</span></a>\n<div>Cálculo com os números informados, só leitura</div>\n<div>feito pela Diff Store</div>\n</div>\n</aside>\n<div class=\"main-area\">\n<header class=\"topbar\">\n<div class=\"breadcrumb\"><span>Workspace</span><span>›</span><strong>Financeiro Pro</strong></div>\n<div class=\"topbar-actions\"><span class=\"environment\"><span class=\"status-dot\"></span>sem chave obrigatória</span></div>\n</header>\n<main class=\"content-wrap\">\n<section class=\"hero\">\n<span class=\"hero-tag\"><span class=\"hero-dot\"></span>CÁLCULO FINANCEIRO · SÓ LEITURA</span>\n<h1 style=\"color:#fff\">Financeiro Pro • juros, parcelas e margem</h1>\n<p>Calcula juros simples e compostos, parcelamento pela tabela Price, desconto, margem e markup, ponto de equilíbrio e um DRE simples, sempre com os números que você mandar na chamada. Valor aceita 1234.56 ou 1.234,56.</p>\n<div class=\"pills\"><span class=\"pill\">Juros, Price e SAC</span><span class=\"pill\">60/min por IP</span><span class=\"pill\">Sem chave</span><span class=\"pill\">Resposta em BRL</span></div>\n<div class=\"aviso\"><strong>Não é cotação nem recomendação.</strong> A API não sabe a taxa do seu contrato, não busca taxa de mercado e não recomenda investimento nem crédito. Tarifa, seguro, imposto e inflação só entram se você incluí-los nos valores informados. Confira a taxa e o período do contrato antes de fechar qualquer conta.</div>\n</section>\n\n<div class=\"grid2\" id=\"teste\">\n<section class=\"card\">\n<div class=\"kicker\">Teste aqui</div>\n<h2>Calcular os juros de um valor</h2>\n<p>Preencha principal, taxa por período e número de períodos, escolha simples ou composto e clique em Calcular. A resposta vem da rota real <code>/api/juros</code>.</p>\n<label for=\"principal\">Principal (R$)</label>\n<input id=\"principal\" type=\"text\" value=\"1000\" autocomplete=\"off\" spellcheck=\"false\" inputmode=\"decimal\">\n<label for=\"taxa\">Taxa por período (%)</label>\n<input id=\"taxa\" type=\"text\" value=\"1\" autocomplete=\"off\" spellcheck=\"false\" inputmode=\"decimal\">\n<label for=\"periodos\">Períodos</label>\n<input id=\"periodos\" type=\"text\" value=\"12\" autocomplete=\"off\" spellcheck=\"false\" inputmode=\"numeric\">\n<label for=\"tipo\">Tipo</label>\n<select id=\"tipo\"><option value=\"composto\" selected>Composto</option><option value=\"simples\">Simples</option></select>\n<div class=\"chips\">\n<button class=\"chip\" type=\"button\" data-ex=\"composto\">R$ 1.000 a 1% por 12 períodos, composto</button>\n<button class=\"chip\" type=\"button\" data-ex=\"simples\">Mesmos números, juros simples</button>\n<button class=\"chip\" type=\"button\" data-ex=\"zero\">Taxa zero</button>\n<button class=\"chip\" type=\"button\" data-ex=\"invalido\">Principal com letra (inválido)</button>\n</div>\n<button class=\"btn\" id=\"btn-calcular\" type=\"button\">Calcular</button>\n<div class=\"veredito ok\" id=\"veredito\" aria-live=\"polite\">Clique em Calcular para ver a resposta da API.</div>\n</section>\n\n<section class=\"card\">\n<div class=\"kicker\">Resultado</div>\n<h2>O que a API calculou</h2>\n<p>Cada card vem de um campo da resposta, já formatado em real pela própria API.</p>\n<div class=\"results\" aria-live=\"polite\">\n<div class=\"result\" style=\"grid-column:1/-1\"><span>Montante</span><strong id=\"r-montante\">—</strong><small id=\"r-tipo\">aguardando o teste</small></div>\n<div class=\"result\"><span>Principal</span><strong id=\"r-principal\">—</strong><small>valor inicial informado</small></div>\n<div class=\"result\"><span>Juros</span><strong id=\"r-juros\">—</strong><small>diferença entre montante e principal</small></div>\n<div class=\"result\"><span>Taxa por período</span><strong id=\"r-taxa\">—</strong><small>a que você informou, sem busca de mercado</small></div>\n<div class=\"result\"><span>Períodos</span><strong id=\"r-periodos\">—</strong><small>mês, ano ou o período da sua taxa</small></div>\n<div class=\"result\" style=\"grid-column:1/-1\"><span>Mensagem da API</span><strong class=\"desc\" id=\"r-msg\">—</strong><small>o JSON completo sai no terminal abaixo</small></div>\n</div>\n</section>\n</div>\n\n<section class=\"terminal\" aria-label=\"Exemplo de chamada\">\n<div class=\"term-top\">\n<span class=\"dot\" style=\"background:var(--coral)\"></span><span class=\"dot\" style=\"background:var(--amber)\"></span><span class=\"dot\" style=\"background:var(--emerald)\"></span>\n<span>Chamada real à API</span>\n<span class=\"tabs\"><button class=\"tab on\" type=\"button\" data-lang=\"curl\">cURL</button><button class=\"tab\" type=\"button\" data-lang=\"js\">JavaScript</button></span>\n</div>\n<pre id=\"snippet\"></pre>\n<div class=\"term-foot\">\n<span class=\"method\">GET</span><code style=\"color:#cfe0d8\" id=\"exec-rota\">/api/juros</code>\n<button class=\"btn\" id=\"btn-executar\" type=\"button\">Executar</button>\n<span id=\"exec-status\">ainda não executado nesta página</span>\n</div>\n<pre id=\"exec-out\" hidden></pre>\n</section>\n\n<div class=\"grid3\">\n<section class=\"card\"><div class=\"kicker\">Parcelamento</div><h3>Price e SAC com amortização</h3><p><code>/api/parcelamento?valor=1200&amp;parcelas=12&amp;taxa=1.99</code> devolve parcela de R$ 113,40, total pago de R$ 1.360,82 e a tabela período a período, com juros, amortização e saldo devedor. Taxa zero divide o valor pelas parcelas, sem juros.</p></section>\n<section class=\"card\"><div class=\"kicker\">Margem</div><h3>Margem, markup e preço sugerido</h3><p><code>/api/margem?custo=80&amp;preco=100</code> devolve lucro bruto de R$ 20,00, margem de 20% e markup de 25%. Com <code>custo=80&amp;margem=20</code> ou <code>custo=80&amp;markup=25</code>, devolve o preço sugerido de R$ 100,00.</p></section>\n<section class=\"card\"><div class=\"kicker\">Equilíbrio e DRE</div><h3>Quanto vender para empatar</h3><p><code>/api/ponto-equilibrio?custos_fixos=10000&amp;preco=100&amp;custo_variavel=60</code> pede 250 unidades, receita de R$ 25.000,00. <code>/api/dre</code> monta o resultado a partir de receita, deduções, custos, despesas e impostos informados.</p></section>\n</div>\n\n<section class=\"card\" id=\"como\">\n<div class=\"kicker\">Como funciona</div>\n<h2>Dos números informados ao resultado</h2>\n<div class=\"steps\">\n<div class=\"step\"><b>1</b><h3>Você manda os números</h3><p>GET na rota do cálculo com os valores na query. Valor aceita 1234.56 ou 1.234,56. Nada é gravado.</p></div>\n<div class=\"step\"><b>2</b><h3>A API confere e calcula</h3><p>Parâmetro fora da faixa ou com letra volta 400 com o motivo e o próximo passo. Dentro da faixa, o cálculo usa só o que foi informado.</p></div>\n<div class=\"step\"><b>3</b><h3>Você confere com o contrato</h3><p>A resposta traz o resultado formatado em BRL, uma mensagem curta e o que ficou desconhecido. Taxa real, tarifa e imposto do seu caso são conferência sua.</p></div>\n</div>\n<div class=\"grid2\" style=\"margin-top:18px\">\n<div><h3>O que faz</h3><ul>\n<li>Juros simples e compostos em <code>/api/juros</code>, com principal, taxa por período e períodos.</li>\n<li>Parcelamento Price ou SAC em <code>/api/parcelamento</code> (parâmetro <code>sistema</code>), com a tabela de amortização completa. No SAC as parcelas são decrescentes.</li>\n<li>Desconto percentual ou em valor, margem e markup com preço sugerido, ponto de equilíbrio e DRE simples.</li>\n<li>Formata valor em BRL em <code>/api/formatar</code>: 1234.56 vira R$ 1.234,56.</li>\n<li>Responde sem chave, só leitura. Toda resposta traz mensagem, evidência separada de conclusão e, no erro, o próximo passo.</li>\n</ul></div>\n<div><h3>O que não faz</h3><ul>\n<li>Não fornece cotação nem taxa de mercado: a taxa é a que você informar.</li>\n<li>Não recomenda investimento nem crédito e não simula contrato de banco ou financeira.</li>\n<li>Tarifa, seguro, imposto e inflação não entram sozinhos. Só entram se estiverem nos valores informados.</li>\n<li>Não guarda histórico nem cadastro. Cada chamada é um cálculo isolado.</li>\n<li>Não grava nada. DELETE, PUT e PATCH respondem 405.</li>\n</ul></div>\n</div>\n</section>\n\n<section class=\"card\" id=\"como-usar\" style=\"margin-top:18px\">\n<div class=\"kicker\">Uso</div>\n<h2>Como usar</h2>\n<p>Chame a rota do cálculo com GET e passe os números na query, sem chave. Exemplo: <code>GET /api/juros?principal=1000&amp;taxa=1&amp;periodos=12&amp;tipo=composto</code> devolve montante de R$ 1.126,83 e juros de R$ 126,83. Valor aceita 1234.56 ou 1.234,56.</p>\n<ul>\n<li>Troque a rota e os parâmetros pelo cálculo que quer: <code>/api/parcelamento</code>, <code>/api/desconto</code>, <code>/api/margem</code>, <code>/api/ponto-equilibrio</code>, <code>/api/dre</code> e <code>/api/formatar</code> seguem o mesmo formato, com os exemplos na tabela de rotas abaixo.</li>\n<li>Parâmetro fora da faixa ou com letra volta 400 com o motivo e o próximo passo. Corrija o valor e chame de novo.</li>\n<li>Confira o estado em <code>GET /health</code>, a lista de rotas e a cota em <code>GET /api/docs</code> e a descrição completa em <code>GET /openapi.json</code>.</li>\n<li>Cota: 60 requisições por minuto por IP, sem chave. Os headers X-RateLimit mostram o limite, o restante e a virada da janela.</li>\n</ul>\n</section>\n\n<section class=\"card\" id=\"como-nao-usar\" style=\"margin-top:18px\">\n<div class=\"kicker\">Limites</div>\n<h2>Como não usar</h2>\n<ul>\n<li>Não trate o resultado como cotação nem taxa de mercado: a taxa é a que você informar, e a API não busca taxa de banco, financeira ou mercado.</li>\n<li>Não use como recomendação de investimento ou de crédito, nem como simulação de contrato: tarifa, seguro, imposto e inflação não entram sozinhos, só entram se estiverem nos valores informados.</li>\n<li>Não espere histórico nem cadastro: a API não guarda nada e cada chamada é um cálculo isolado com os números daquela chamada.</li>\n<li>Não tente gravar nem apagar por aqui: escrita e exclusão públicas voltam 405. Passou de 60 requisições por minuto por IP, a resposta é 429; espere a janela virar em vez de repetir a chamada.</li>\n</ul>\n</section>\n\n<section class=\"card\" id=\"rotas\" style=\"margin-top:18px\">\n<div class=\"kicker\">Documentação</div>\n<h2>Rotas</h2>\n<div class=\"tblwrap\"><table>\n<tr><td><code>GET /</code></td><td>Esta página, com formulário de juros.</td></tr>\n<tr><td><code>GET /api/juros?principal=1000&amp;taxa=1&amp;periodos=12&amp;tipo=composto</code></td><td>Juros simples ou compostos. O exemplo devolve montante de R$ 1.126,83. Tipo fora de simples/composto volta 400.</td></tr>\n<tr><td><code>GET /api/parcelamento?valor=1200&amp;parcelas=12&amp;taxa=1.99</code></td><td>Parcelamento Price (padrão) ou SAC, com <code>sistema=sac</code> para parcelas decrescentes, total pago, total de juros e amortização período a período.</td></tr>\n<tr><td><code>GET /api/desconto?preco=200&amp;desconto=15</code></td><td>Desconto percentual: R$ 200,00 cai para R$ 170,00. Com <code>valor_desconto=30</code> no lugar do percentual, o resultado é o mesmo.</td></tr>\n<tr><td><code>GET /api/margem?custo=80&amp;preco=100</code></td><td>Lucro bruto, margem e markup. Sem preco, informe margem ou markup para receber o preço sugerido.</td></tr>\n<tr><td><code>GET /api/ponto-equilibrio?custos_fixos=10000&amp;preco=100&amp;custo_variavel=60</code></td><td>Unidades e receita para empatar. Preço menor ou igual ao custo variável volta 400, porque não há equilíbrio.</td></tr>\n<tr><td><code>GET /api/dre?receita=100000&amp;deducoes=10000&amp;custos=40000&amp;despesas=20000&amp;impostos=5000</code></td><td>DRE simples: receita líquida, lucro bruto, resultado operacional e lucro líquido de R$ 25.000,00 no exemplo, com as margens.</td></tr>\n<tr><td><code>GET /api/formatar?valor=1234.56</code></td><td>Formata o valor em BRL. Aceita também 1.234,56.</td></tr>\n<tr><td><code>GET /api/docs</code></td><td>Lista de rotas e cota, em JSON.</td></tr>\n<tr><td><code>GET /openapi.json</code></td><td>Descrição OpenAPI 3.1 das rotas e parâmetros.</td></tr>\n<tr><td><code>GET /health</code></td><td>Estado da API e versão.</td></tr>\n</table></div>\n<p>Não há /docs: a descrição é o /api/docs, o /openapi.json e esta página.</p>\n<p>Status ao vivo: <a href=\"https://financeiro-pro-api.diffstore264.workers.dev/health\">/health</a> · <span id=\"st\">medindo…</span></p>\n</section>\n</main>\n<footer>Cálculo financeiro com os números informados, sem cotação e sem recomendação · feito pela Diff Store</footer>\n</div>\n</div>\n<button id=\"btn-topo\" type=\"button\" aria-label=\"Voltar ao topo\" title=\"Voltar ao topo\">↑</button>\n<script>\nfunction $(id){return document.getElementById(id)}\nfunction txt(el,v){el.textContent=(v===undefined||v===null||v===\"\")?\"—\":String(v)}\nvar lang='curl';\nfunction rota(){\n  var q=new URLSearchParams();\n  ['principal','taxa','periodos','tipo'].forEach(function(id){\n    var v=$(id).value.trim(); if(v) q.set(id,v);\n  });\n  return 'https://financeiro-pro-api.diffstore264.workers.dev/api/juros?'+q.toString();\n}\nfunction snippet(){\n  var r=rota(), base='https://financeiro-pro-api.diffstore264.workers.dev';\n  $('exec-rota').textContent=r;\n  $('snippet').textContent = lang==='curl'\n    ? 'curl -s \"'+base+r+'\"'\n    : 'const r = await fetch(\"'+base+r+'\");\\nconst d = await r.json();\\nconsole.log(d.resultado.montante_formatado, d.mensagem);';\n}\nasync function calcular(){\n  snippet();\n  var t0=performance.now();\n  var r=await fetch(rota(),{headers:{'Accept':'application/json'}});\n  var d=await r.json();\n  var ms=Math.round(performance.now()-t0);\n  var v=$('veredito');\n  if(d.ok && d.resultado){\n    var x=d.resultado;\n    txt($('r-montante'),x.montante_formatado);\n    txt($('r-tipo'),'juros '+(x.tipo||'')+' sobre o principal informado');\n    txt($('r-principal'),x.principal_formatado);\n    txt($('r-juros'),x.juros_formatado);\n    txt($('r-taxa'),String(x.taxa_percentual_periodo).replace('.',',')+'%');\n    txt($('r-periodos'),x.periodos);\n    txt($('r-msg'),d.mensagem);\n    v.className='veredito ok';\n    v.textContent=d.mensagem||'Resposta recebida.';\n  } else {\n    txt($('r-montante'),'Não calculou'); txt($('r-msg'),d.mensagem||d.erro);\n    v.className='veredito erro';\n    v.textContent='Não calculou: '+(d.erro||'pedido recusado.')+(d.proximoPasso?' '+d.proximoPasso:'');\n  }\n  $('exec-status').textContent='HTTP '+r.status+' em '+ms+' ms';\n  var out=$('exec-out'); out.hidden=false;\n  out.textContent=JSON.stringify(d,null,2);\n}\n$('btn-calcular').addEventListener('click',calcular);\n$('btn-executar').addEventListener('click',calcular);\n['principal','taxa','periodos','tipo'].forEach(function(id){\n  $(id).addEventListener('input',snippet); $(id).addEventListener('change',snippet);\n});\nvar exemplos={\n  composto:{principal:'1000',taxa:'1',periodos:'12',tipo:'composto'},\n  simples:{principal:'1000',taxa:'1',periodos:'12',tipo:'simples'},\n  zero:{principal:'1000',taxa:'0',periodos:'12',tipo:'composto'},\n  invalido:{principal:'abc',taxa:'1',periodos:'12',tipo:'composto'}\n};\ndocument.querySelectorAll('[data-ex]').forEach(function(b){\n  b.addEventListener('click',function(){\n    var e=exemplos[b.dataset.ex];\n    Object.keys(e).forEach(function(id){$(id).value=e[id]});\n    calcular();\n  });\n});\ndocument.querySelectorAll('.tab').forEach(function(b){\n  b.addEventListener('click',function(){\n    document.querySelectorAll('.tab').forEach(function(x){x.classList.remove('on')});\n    b.classList.add('on'); lang=b.dataset.lang; snippet();\n  });\n});\nvar topo=$('btn-topo');\nwindow.addEventListener('scroll',function(){topo.classList.toggle('on',window.scrollY>600);});\ntopo.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});\nsnippet();\nfetch('https://financeiro-pro-api.diffstore264.workers.dev/health',{headers:{'Accept':'application/json'}}).then(function(r){return r.json()}).then(function(d){\n  var s=(d.ok?'no ar':'fora do ar')+' · versão '+(d.version||d.versao||'');\n  $('st').textContent=s; $('side-status').textContent=s;\n}).catch(function(){$('st').textContent='health não respondeu agora';});\n</script>\n<style>#btnAjuda{position:fixed;right:18px;bottom:72px;z-index:50;width:44px;height:44px;border:0;border-radius:50%;background:#a3e635;color:#0e1c19;font-size:20px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.45);display:grid;place-items:center;padding:0}.help-panel{display:none;position:fixed;right:18px;bottom:126px;z-index:50;width:min(340px,calc(100vw - 36px));background:#142421;border:1px solid #35544c;border-radius:16px;padding:18px;box-shadow:0 12px 32px rgba(0,0,0,.5);color:#cfe3d8;font-family:sans-serif;text-align:left}.help-panel h2{margin:0 0 8px;font-size:17px;color:#fff}.help-panel p,.help-panel li{line-height:1.55;font-size:14px}.help-panel ul{padding-left:18px;margin:8px 0}.help-panel a{color:#a3e635}</style><div class='help-panel' id='helpPanel' role='dialog' aria-label='Ajuda'><h2>Ajuda</h2><p>Esta página é pública: não precisa de login nem de chave.</p><ul><li>Calcula juros simples e compostos, parcelamento pela tabela Price, desconto, margem e markup, ponto de equilíbrio e um DRE simples, sempre com os números que você mandar na chamada.</li><li>Não é cotação nem recomendação: a API não sabe a taxa do seu contrato, não busca taxa de mercado e não recomenda investimento nem crédito. Tarifa, seguro, imposto e inflação só entram se você incluí-los nos valores. Confira a taxa e o período do contrato antes de fechar qualquer conta.</li><li>Cota de 60 chamadas por minuto por IP, só leitura. Exclusão na rota pública retorna 405.</li></ul><p><a href='https://financeiro-pro-api.diffstore264.workers.dev/health'>Status da API</a> · <a href='https://financeiro-pro-api.diffstore264.workers.dev/fontes'>Fontes</a> · <a href='https://ponteshub.com.br/'>Catálogo Ponte</a></p></div><button id='btnAjuda' type='button' aria-label='Ajuda' title='Ajuda'>?</button><script>const _p=document.getElementById('helpPanel');document.getElementById('btnAjuda').onclick=()=>{_p.style.display=_p.style.display==='block'?'none':'block'};</script>\n</body>\n</html>\n";
function rootPage() {
  return new Response(__PAGINA_PONTE_FINANCEIRO, {
    headers: baseHeaders({
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline' https://ponteshub.com.br; script-src 'unsafe-inline'; img-src 'self' https://ponteshub.com.br; connect-src 'self'; font-src https://ponteshub.com.br data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }),
  });
}

// __ozHealthHeaders20261217: padrao health/headers sem mudar rotas nem dados.
const __ozOrigDefault = {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      if (url.pathname === "/openapi.json")
        return new Response(null, { status: 204, headers: baseHeaders({ "Access-Control-Allow-Headers": "Accept, Content-Type, If-None-Match", "Access-Control-Expose-Headers": "ETag", "Access-Control-Max-Age": "86400", Allow: "GET, HEAD, OPTIONS" }) });
      return new Response(null, { status: 204, headers: baseHeaders({ "Access-Control-Max-Age": "86400", Allow: "GET, HEAD, OPTIONS" }) });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      const res = await enriquecerFinanceiro(json({ ok: false, erro: "Método não permitido. Esta API é só leitura/cálculo (GET)." }, 405), url);
      res.headers.set("Allow", "GET, HEAD, OPTIONS");
      return res;
    }
    if (url.search.length > MAX_QUERY) return enriquecerFinanceiro(json({ ok: false, erro: "Query muito longa" }, 414), url);
    const rl = rateLimit(request);
    const retry = rl.retry;
    if (retry) {
      const res = await enriquecerFinanceiro(json({ ok: false, erro: "Limite de requisições atingido. Tente de novo em instantes." }, 429), url);
      res.headers.set("Retry-After", String(retry));
      res.headers.set("X-RateLimit-Limit", String(RATE_LIMIT));
      res.headers.set("X-RateLimit-Remaining", String(rl.remaining));
      res.headers.set("X-RateLimit-Reset", String(rl.reset));
      res.headers.set("X-RateLimit-Scope", "isolate");
      return res;
    }
    let res;
    if (url.pathname === "/index.html") res = rootPage();
    else if (url.pathname === "/") {
      const __acceptRaiz = (request.headers.get("accept") || "").toLowerCase();
      res = __acceptRaiz.includes("text/html")
        ? rootPage()
        : json({ ok: true, service: SERVICE, version: VERSION, chave_obrigatoria: false, metodos: ["GET", "HEAD", "OPTIONS"], limite_por_minuto_ip: RATE_LIMIT, catalogo: CATALOG_URL, rotas: ENDPOINTS });
    }
    else if (url.pathname === "/health") res = json({ ok: true, status: "ok", service: SERVICE, version: VERSION, chave_obrigatoria: false, cota: { limitePorMinutoPorIp: RATE_LIMIT, escopo: "por IP", semChave: true }, rotas: ["GET /", "GET /api/juros", "GET /api/parcelamento", "GET /api/desconto", "GET /api/margem", "GET /api/ponto-equilibrio", "GET /api/dre", "GET /api/formatar", "GET /health", "GET /api/docs", "GET /openapi.json", "GET /fontes"], fontes: "/fontes" }, 200, "public, max-age=60");
    else if (url.pathname === "/openapi.json" || url.pathname === "/api/openapi.json") res = json(openApi(url.origin));
    else if (url.pathname === "/api" || url.pathname === "/api/docs")
      res = json({ ok: true, service: SERVICE, version: VERSION, chave_obrigatoria: false, metodos: ["GET", "HEAD", "OPTIONS"], limite_por_minuto_ip: RATE_LIMIT, catalogo: CATALOG_URL, rotas: ENDPOINTS });
    else if (url.pathname.startsWith("/api/")) res = handleCalc(url.pathname, url.searchParams);
    else if (url.pathname === "/fontes") res = json(FONTES, 200, "public, max-age=300");
    else res = json({ ok: false, erro: "Rota não encontrada", rotas: ["/", ...ENDPOINTS.map((e) => e.rota)] }, 404);
    res = await enriquecerFinanceiro(res, url);
    res.headers.set("X-RateLimit-Limit", String(RATE_LIMIT));
    res.headers.set("X-RateLimit-Remaining", String(rl.remaining));
    res.headers.set("X-RateLimit-Reset", String(rl.reset));
    res.headers.set("X-RateLimit-Scope", "isolate");
    if (url.pathname === "/openapi.json") {
      res.headers.set("ETag", __FINANCEIRO_OPENAPI_ETAG);
      res.headers.set("Access-Control-Expose-Headers", "ETag");
      const __inm = request.headers.get("if-none-match");
      if (__inm) {
        const __strong = __FINANCEIRO_OPENAPI_ETAG.replace(/^W\//, "");
        const __hit = __inm.split(",").map((s) => s.trim()).some((t) => t === "*" || t.replace(/^W\//, "") === __strong);
        if (__hit) return new Response(null, { status: 304, headers: res.headers });
      }
    }
    if (request.method === "HEAD") return new Response(null, { status: res.status, headers: res.headers });
    return res;
  },
};
async function __ozHealthHeadersFetch(req, env, ctx) {
    { // Antiabuso (2026-12-20, __ozAntiabusoBinding_20261220): binding RATE_LIMITER da plataforma, 300/min por IP.
      try {
        if (env && env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === "function") {
          const __rl = await env.RATE_LIMITER.limit({ key: req.headers.get("cf-connecting-ip") || "anon" });
          if (!__rl.success) return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", erro: "Limite de requisições atingido. Tente de novo em instantes.", error: "Limite de requisições atingido. Tente de novo em instantes." }), { status: 429, headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60", "X-RateLimit-Limit": "300", "X-RateLimit-Remaining": "0", "X-RateLimit-Scope": "binding" } });
        }
      } catch (e) { /* binding indisponivel: segue o fluxo normal da API */ }
    }

  const res = await __ozOrigDefault.fetch(req, env, ctx);
  const url = new URL(req.url);
  const headers = new Headers(res.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-API-Version', VERSION);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'no-referrer');
  const ct = headers.get('Content-Type') || '';
  if (ct.includes('application/json') && !headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  }
  if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    headers.set('Cache-Control', 'no-store');
    headers.delete('ETag'); headers.delete('Content-Length');
    if (ct.includes('application/json')) {
      try {
        const data = await res.clone().json();
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          if (data.ok === undefined) data.ok = res.status >= 200 && res.status < 300;
          if (!data.service) data.service = "financeiro-pro-api";
          if (!data.version) data.version = data.versao || "1.2.0";
          if (!data.status) data.status = 'online';
          const body = req.method === 'HEAD' ? null : JSON.stringify(data);
          return new Response(body, {status: res.status, statusText: res.statusText, headers});
        }
      } catch (_) {}
    }
  }
  if (req.method === 'HEAD' || res.status === 204 || res.status === 304) {
    return new Response(null, {status: res.status, statusText: res.statusText, headers});
  }
  return new Response(res.body, {status: res.status, statusText: res.statusText, headers});
}
const __sectxtOriginal = {...__ozOrigDefault, fetch: __ozHealthHeadersFetch};
// security.txt (RFC 9116) — bloco inserido pelo lote securitytxt de 2026-12-21.
// Só responde GET/HEAD em /.well-known/security.txt; todo o resto passa para o handler original.
const __sectxtCorpo = "# Para relatar uma falha de segurança nesta API, escreva para o contato abaixo.\nContact: mailto:security@ozpro.com.br\nExpires: 2027-12-21T06:34:35.000Z\nPreferred-Languages: pt-BR, en\nCanonical: https://financeiro-pro-api.diffstore264.workers.dev/.well-known/security.txt\n";
async function __sectxtFetch(request, env, ctx) {
  try {
    if ((request.method === "GET" || request.method === "HEAD") && new URL(request.url).pathname === "/.well-known/security.txt") {
      return new Response(request.method === "HEAD" ? null : __sectxtCorpo, {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
  } catch (e) { /* qualquer erro aqui cai para o handler original */ }
  return __sectxtOriginal.fetch(request, env, ctx);
}
// --- lote filas 302/310/346 (2026-12-28): Content-Language pt-BR ---
// Wrapper mais externo: carimba Content-Language: pt-BR em toda resposta
// que ainda nao traz o header (padrao do rollout da fila 346 nas irmas).
// Corpo, status e demais headers intactos; em erro, devolve a resposta original.
async function __financeiroCLFetch(request, env, ctx) {
  const res = await __sectxtFetch(request, env, ctx);
  try {
    if (res.headers.get("Content-Language")) return res;
    const headers = new Headers(res.headers);
    headers.set("Content-Language", "pt-BR");
    if (res.status === 204 || res.status === 304) {
      return new Response(null, { status: res.status, statusText: res.statusText, headers });
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (e) { /* qualquer erro aqui devolve a resposta original */ }
  return res;
}
export default { ...__sectxtOriginal, fetch: __financeiroCLFetch };
