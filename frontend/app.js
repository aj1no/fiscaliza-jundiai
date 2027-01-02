const API_URL = window.API_URL || `${window.location.protocol}//${window.location.hostname}:8000`;
const PAGE_SIZE = 10;
const DEFAULT_FETCH_TIMEOUT_MS = 25000;
const CAMARA_FETCH_TIMEOUT_MS = 60000;
// Os anos são obtidos dinamicamente da API

const SOURCES = [
    {
        id: 'imprensa_oficial',
        label: 'Imprensa Oficial',
    },
    {
        id: 'camara_sessoes',
        label: 'Câmara Municipal',
    },
    {
        id: 'portal_transparencia',
        label: 'Portal da Transparência',
    },
];

const state = {
    activeTab: ['#gestao','#obras','#historico','#planos','#planejamento','#repasses','#emendas'].includes(location.hash) ? 'gestao' : ['#fontes','#documentos'].includes(location.hash) ? 'documentos' : ['#vereadores','#comparar'].includes(location.hash) ? 'camara' : 'prefeitura',
    selectedFinanceYear: null,
    councilYear: null,
};

function getElement(id) {
    return document.getElementById(id);
}

async function fetchAvailableYears() {
    const [prefeituraResult, camaraResult] = await Promise.allSettled([
        fetchJson(`${API_URL}/analytics/gold/anos-disponiveis`),
        fetchJson(`${API_URL}/analytics/camara/anos-disponiveis`),
    ]);

    function available(result, extra = []) {
        const payload = result.status==='fulfilled' ? result.value : null;
        const years = Array.isArray(payload?.anos) ? payload.anos.map(Number).filter(Number.isInteger) : [];
        const list = [...new Set([...years,...extra])].sort((a,b)=>b-a);
        const year = Number(payload?.ano_padrao);
        return {list, current:list.includes(year) ? year : list[0] ?? null};
    }
    return {
        city: available(prefeituraResult, Array.from({length:22}, (_,i)=>2003+i)),
        council: available(camaraResult, [2021,2022,2023,2024])
    };
}

async function initializeFinanceYearSwitcher() {
    const select = getElement('finance-year-select');
    const camaraSelect = getElement('camara-finance-year-select');
    if (!select && !camaraSelect) return;
    function fill(element, years, accounts) {
        if (!element) return;
        element.disabled = !years.list.length;
        element.replaceChildren(...years.list.map(y=>new Option('Ano '+y,String(y),y===years.current,y===years.current)));
        if (!years.list.length) {
            element.add(new Option('Sem anos disponíveis',''));
            accounts.empty(null);
        }
    }
    try {
        const {city,council} = await fetchAvailableYears();
        fill(select, city, cityAccounts);
        fill(camaraSelect, council, councilAccounts);
        state.selectedFinanceYear = city.current;
        state.councilYear = council.current;
    } catch (error) {
        console.error('Erro ao buscar anos disponíveis:', error);
        select.innerHTML = '<option value="">Sem anos disponíveis</option>';
        select.disabled = true;
        if (camaraSelect) {
            camaraSelect.innerHTML = '<option value="">Sem anos disponíveis</option>';
            camaraSelect.disabled = true;
        }
        state.selectedFinanceYear = null;
        cityAccounts.empty(null);
        councilAccounts.empty(null);
    }
}

function officialSourceUrl(value) {
    if(typeof value!=='string')return '';
    try {
        const u=new URL(value);
        const trusted=['jundiai.sp.gov.br','jundiai.sp.leg.br','cijun.sp.gov.br','transparencia.tce.sp.gov.br','transferegov.gestao.gov.br'];
        if(u.protocol!=='https:' || u.username || u.password || u.port ||
            !trusted.some(host=>u.hostname===host || u.hostname.endsWith('.'+host)))return '';
        return u.href;
    } catch { return ''; }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function sourceLabel(sourceId) {
    return SOURCES.find((source) => source.id === sourceId)?.label || sourceId || 'Fonte não informada';
}

function formatType(type) {
    if (!type) return 'Tipo não informado';
    if (type === 'receita_classificacao') return 'Receita por classificação';
    return type
        .replaceAll('_', ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDateTime(value) {
    if (!value) return 'não informada';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'não informada';
    return date.toLocaleString('pt-BR');
}

function formatMoney(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
        return 'Sem dado';
    }

    return Number(value).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function formatPercent(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
        return '--';
    }

    return `${Number(value).toLocaleString('pt-BR', {
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
    })}%`;
}

function numberOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
}

// Timeout seguro para evitar carregamento infinito quando algum endpoint externo
// da transparencia demorar alem do esperado.
async function fetchJsonWithTimeout(url, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            throw new Error(`Falha na requisição ${url}: ${response.status}`);
        }
        return response.json();
    } finally {
        clearTimeout(timeoutId);
    }
}

// Mantemos a assinatura existente e passamos a usar timeout por padrao.
async function fetchJson(url, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    return fetchJsonWithTimeout(url, timeoutMs);
}

function getCamaraCacheKey(year) {
    return `fiscaliza_camara_financeiro_${year}`;
}

function readCamaraSummaryCache(year) {
    try {
        const raw = window.localStorage.getItem(getCamaraCacheKey(year));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (error) {
        console.warn('Falha ao ler cache da Câmara:', error);
        return null;
    }
}

function writeCamaraSummaryCache(year, payload) {
    try {
        if (!payload || typeof payload !== 'object') return;
        window.localStorage.setItem(getCamaraCacheKey(year), JSON.stringify({
            cached_at: new Date().toISOString(),
            data: payload,
        }));
    } catch (error) {
        console.warn('Falha ao salvar cache da Câmara:', error);
    }
}

async function catalogPage(after) {
    return fetchJson(`${API_URL}/documents/catalogo?apos=${after}`);
}

async function loadFinancialSummary(year = state.selectedFinanceYear) {
    if (!year) {
        cityAccounts.empty(null);
        return;
    }
    const targetYear = Number(year);
    state.selectedFinanceYear = targetYear;
    const panel = getElement('tab-prefeitura');
    panel.setAttribute('aria-busy', 'true');

    try {
        const gold = targetYear>=2003 && targetYear<=2024
            ? await window.cityArchive(targetYear)
            : await fetchJson(`${API_URL}/analytics/gold/financeiro?ano=${targetYear}&include_legacy_fallback=false`);
        if (state.selectedFinanceYear !== targetYear) return;
        if (gold?.metadados?.dados_disponiveis === false) {
            cityAccounts.empty(targetYear);
            return;
        }
        cityAccounts.render(gold);
    } catch (error) {
        console.error(error);
        if (state.selectedFinanceYear === targetYear) cityAccounts.empty(targetYear, true);
    } finally {
        if (state.selectedFinanceYear === targetYear) panel.removeAttribute('aria-busy');
    }
}

async function loadCamaraFinancialSummary(year = state.councilYear) {
    if (!year) {
        councilAccounts.empty(null);
        return;
    }
    const targetYear = Number(year);
    const camaraYearSelect = getElement('camara-finance-year-select');
    if (camaraYearSelect && camaraYearSelect.value !== String(targetYear)) {
        camaraYearSelect.value = String(targetYear);
    }

    const cached = targetYear < 2025 ? null : readCamaraSummaryCache(targetYear);
    const panel = getElement('council-finance');
    panel.setAttribute('aria-busy', String(!cached?.data));
    if (cached?.data) {
        try {
            councilAccounts.render(cached.data);
        } catch (error) {
            console.warn('Falha ao renderizar cache da Câmara:', error);
        }
    }

    try {
        const summary = targetYear >= 2021 && targetYear < 2025 ? await window.cityArchive(targetYear,true) : await fetchJson(
            `${API_URL}/analytics/camara/financeiro?ano=${targetYear}`,
            CAMARA_FETCH_TIMEOUT_MS,
        );
        if (state.councilYear !== targetYear) return;
        const revenue = numberOrNull(summary?.receita?.total_arrecadado);
        const paid = numberOrNull(summary?.despesa?.total_pago);
        const actionRows = Array.isArray(summary?.acoes) ? summary.acoes : [];

        if (summary?.metadados?.dados_disponiveis === false ||
            (revenue === null && paid === null && actionRows.length === 0 && numberOrNull(summary?.despesa?.dotacao) === null)) {
            councilAccounts.empty(targetYear);
            return;
        }

        if (!summary.archive) { writeCamaraSummaryCache(targetYear, summary); }
        councilAccounts.render(summary);
    } catch (error) {
        console.error(error);
        if (!cached?.data && state.councilYear === targetYear) {
            councilAccounts.empty(targetYear, true);
        }
    } finally {
        if (state.councilYear === targetYear) panel.removeAttribute('aria-busy');
    }
}

function clearAsk() {
    const input = getElement('ask-input');
    const result = getElement('ask-result');
    input.value = '';
    result.hidden = true;
    result.innerHTML = '';
    input.focus();
}

async function runAsk(question) {
    const trimmed = question.trim();
    if (!trimmed) return;

    const input = getElement('ask-input');
    const button = document.querySelector('.ask-submit');
    const result = getElement('ask-result');
    input.value = trimmed;
    button.disabled = true;
    button.textContent = 'Pesquisando...';
    result.hidden = false;
    result.innerHTML = `
        <div class="ask-loading">
            <strong>Buscando nos documentos oficiais...</strong>
            <span>${escapeHtml(trimmed)}</span>
        </div>
    `;

    try {
        const payload = await fetchJson(`${API_URL}/ask?q=${encodeURIComponent(trimmed)}`);
        renderAskResult(payload);
    } catch (error) {
        console.error(error);
        result.innerHTML = `
            <div class="message error">
                Não foi possível consultar os dados agora. Tente novamente em instantes.
            </div>
        `;
    } finally {
        button.disabled = false;
        button.textContent = 'Pesquisar';
    }
}

function renderAskResult(payload) {
    const result = getElement('ask-result');
    const answer = payload?.resposta ?? payload;
    const approximate = Boolean(payload?.baseado_em_aproximacao_textual || answer?.baseado_em_aproximacao_textual);

    if (isServidoresAnswer(payload, answer)) {
        result.innerHTML = renderServidoresAnswer(payload, answer, approximate);
        return;
    }

    if (isSpendingAnswer(answer)) {
        result.innerHTML = renderSpendingAnswer(payload, answer, approximate);
        return;
    }

    if (payload?.tipo === 'analytics_vereador') {
        result.innerHTML = renderVereadorAnswer(payload, answer, approximate);
        return;
    }

    if (answer?.resposta || Array.isArray(answer?.evidencias)) {
        result.innerHTML = renderRagAnswer(payload, answer, approximate);
        return;
    }

    if (Array.isArray(answer)) {
        result.innerHTML = renderSimpleListAnswer(payload, answer, approximate);
        return;
    }

    result.innerHTML = `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>${escapeHtml(formatAskType(payload?.tipo))}</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <p>Encontrei dados relacionados, mas eles ainda não têm um resumo próprio para este tipo de pergunta.</p>
        </div>
    `;
}

function isServidoresAnswer(payload, answer) {
    if (!answer || typeof answer !== 'object') return false;
    return payload?.tipo === 'analytics_servidores_remuneracao'
        || 'total_remuneracao_mes' in answer
        || 'total_remuneracao_bruta' in answer
        || 'total_salario_base' in answer;
}

function isSpendingAnswer(answer) {
    return Boolean(answer && typeof answer === 'object' && (
        'total_pago' in answer
        || 'total_liquidado' in answer
        || 'total_empenhado' in answer
        || Array.isArray(answer.registros)
    ));
}

function renderServidoresAnswer(payload, answer, approximate) {
    const totalMes = numberOrNull(answer.total_remuneracao_mes);
    const totalBruta = numberOrNull(answer.total_remuneracao_bruta);
    const totalBase = numberOrNull(answer.total_salario_base);
    const servidores = Number(answer.servidores || 0);
    const secretarias = Array.isArray(answer.secretarias) ? answer.secretarias.slice(0, 5) : [];
    const documents = uniqueDocuments(answer.documentos || []).slice(0, 5);
    const periodo = [
        answer.mes ? `mês ${String(answer.mes).padStart(2, '0')}` : null,
        answer.ano || null,
    ].filter(Boolean).join('/');
    const periodoLabel = periodo ? `Período consultado: ${periodo}` : 'Período consultado: todos os dados coletados';
    const summary = totalMes && totalMes > 0
        ? 'Encontrei total estruturado de gasto com servidores.'
        : (documents.length || secretarias.length)
            ? 'Encontrei dados oficiais de remuneração, mas sem total consolidado para esta pergunta.'
            : 'Não encontrei dados oficiais de remuneração para essa consulta.';

    return `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>${escapeHtml(formatAskType(payload?.tipo))}</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <h3>${escapeHtml(summary)}</h3>
            <div class="ask-total-grid">
                <div>
                    <span>Total remuneração (mês)</span>
                    <strong>${escapeHtml(formatMoney(totalMes))}</strong>
                </div>
                <div>
                    <span>Total remuneração bruta</span>
                    <strong>${escapeHtml(formatMoney(totalBruta))}</strong>
                </div>
                <div>
                    <span>Total salário base</span>
                    <strong>${escapeHtml(formatMoney(totalBase))}</strong>
                </div>
                <div>
                    <span>Registros analisados</span>
                    <strong>${escapeHtml(String(servidores || 0))}</strong>
                </div>
            </div>
            <p class="ask-note">${escapeHtml(periodoLabel)}</p>
            ${secretarias.length ? `
                <div class="ask-section">
                    <span class="ask-section-title">Top secretarias por remuneração</span>
                    <div class="ask-record-list">
                        ${secretarias.map(renderServidorSecretariaRecord).join('')}
                    </div>
                </div>
            ` : ''}
            ${documents.length ? renderAskDocuments(documents) : ''}
            ${answer.observacao ? `<p class="ask-observation">${escapeHtml(answer.observacao)}</p>` : ''}
        </div>
    `;
}

function renderServidorSecretariaRecord(record) {
    const hasLink = Boolean(officialSourceUrl(record.url_origem));
    return `
        <article class="ask-record">
            <strong>${escapeHtml(record.secretaria || 'Secretaria não informada')}</strong>
            <div class="ask-record-meta">
                <span>Servidores: ${escapeHtml(String(record.servidores || 0))}</span>
                <span>Remuneração mês: ${escapeHtml(formatMoney(record.total_remuneracao_mes))}</span>
            </div>
            <div class="ask-money-row">
                <span>Bruta: <b>${escapeHtml(formatMoney(record.total_remuneracao_bruta))}</b></span>
                <span>Salário base: <b>${escapeHtml(formatMoney(record.total_salario_base))}</b></span>
            </div>
            <a class="${hasLink ? '' : 'disabled'}" href="${escapeHtml(officialSourceUrl(record.url_origem) || '#')}" target="_blank" rel="noopener noreferrer">
                Ver origem
            </a>
        </article>
    `;
}

function renderSpendingAnswer(payload, answer, approximate) {
    const positiveTotals = [
        ['Pago identificado', answer.total_pago],
        ['Liquidado identificado', answer.total_liquidado],
        ['Empenhado identificado', answer.total_empenhado],
    ].filter(([, value]) => Number.isFinite(Number(value)) && Number(value) > 0);

    const records = uniqueByUrl(answer.registros || []).slice(0, 5);
    const documents = uniqueDocuments(answer.documentos || []).slice(0, 5);
    const summary = positiveTotals.length
        ? 'Encontrei valores estruturados relacionados à pergunta.'
        : records.length || documents.length
            ? 'Encontrei registros oficiais relacionados, mas sem valor pago ou liquidado estruturado para somar com segurança.'
            : 'Não encontrei registros estruturados nos dados coletados para esta pergunta.';

    return `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>${escapeHtml(formatAskType(payload?.tipo))}</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <h3>${escapeHtml(summary)}</h3>
            ${positiveTotals.length ? `
                <div class="ask-total-grid">
                    ${positiveTotals.map(([label, value]) => `
                        <div>
                            <span>${escapeHtml(label)}</span>
                            <strong>${escapeHtml(formatMoney(value))}</strong>
                        </div>
                    `).join('')}
                </div>
            ` : `
                <p class="ask-note">
                    Isso não significa que o gasto foi zero. Significa que, nas fontes coletadas até agora,
                    não apareceu um valor consolidado confiável para essa pergunta.
                </p>
            `}
            ${records.length ? `
                <div class="ask-section">
                    <span class="ask-section-title">Registros relacionados</span>
                    <div class="ask-record-list">
                        ${records.map(renderAskRecord).join('')}
                    </div>
                </div>
            ` : ''}
            ${documents.length ? renderAskDocuments(documents) : ''}
            ${answer.observacao ? `<p class="ask-observation">${escapeHtml(answer.observacao)}</p>` : ''}
        </div>
    `;
}

function renderAskRecord(record) {
    const title = record.objeto || record.fornecedor || record.secretaria || 'Registro relacionado';
    const hasLink = Boolean(officialSourceUrl(record.url_origem));
    return `
        <article class="ask-record">
            <strong>${escapeHtml(title)}</strong>
            <div class="ask-record-meta">
                <span>${escapeHtml(record.secretaria || 'Secretaria não informada')}</span>
                <span>${escapeHtml(record.fornecedor || 'Fornecedor não informado')}</span>
                <span>${escapeHtml(record.ano || 'Ano não informado')}</span>
            </div>
            <div class="ask-money-row">
                <span>Pago: <b>${escapeHtml(formatMoney(record.valor_pago))}</b></span>
                <span>Liquidado: <b>${escapeHtml(formatMoney(record.valor_liquidado))}</b></span>
                <span>Empenhado: <b>${escapeHtml(formatMoney(record.valor_empenhado))}</b></span>
            </div>
            <a class="${hasLink ? '' : 'disabled'}" href="${escapeHtml(officialSourceUrl(record.url_origem) || '#')}" target="_blank" rel="noopener noreferrer">
                Ver origem
            </a>
        </article>
    `;
}

function renderRagAnswer(payload, answer, approximate) {
    const evidences = Array.isArray(answer.evidencias) ? answer.evidencias.slice(0, 5) : [];
    return `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>${escapeHtml(formatAskType(payload?.tipo || answer?.tipo))}</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <h3>${escapeHtml(answer.resposta || 'Encontrei documentos relacionados.')}</h3>
            ${evidences.length ? `
                <div class="ask-section">
                    <span class="ask-section-title">Trechos encontrados</span>
                    <div class="ask-record-list">
                        ${evidences.map(renderAskEvidence).join('')}
                    </div>
                </div>
            ` : ''}
            ${answer.observacao ? `<p class="ask-observation">${escapeHtml(answer.observacao)}</p>` : ''}
        </div>
    `;
}

function renderAskEvidence(item) {
    const doc = item.documento || {};
    const hasLink = Boolean(officialSourceUrl(doc.url_origem));
    return `
        <article class="ask-record">
            <strong>${escapeHtml(doc.titulo || 'Documento relacionado')}</strong>
            <p>${escapeHtml(item.trecho || '').slice(0, 360)}</p>
            <div class="ask-record-meta">
                <span>${escapeHtml(sourceLabel(doc.fonte))}</span>
                <span>${escapeHtml(formatType(doc.tipo_documento))}</span>
            </div>
            <a class="${hasLink ? '' : 'disabled'}" href="${escapeHtml(officialSourceUrl(doc.url_origem) || '#')}" target="_blank" rel="noopener noreferrer">
                Ver origem
            </a>
        </article>
    `;
}

function renderSimpleListAnswer(payload, rows, approximate) {
    return `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>${escapeHtml(formatAskType(payload?.tipo))}</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <h3>Encontrei ${rows.length} resultado${rows.length === 1 ? '' : 's'} relacionado${rows.length === 1 ? '' : 's'}.</h3>
            <div class="ask-chip-list">
                ${rows.slice(0, 12).map((row) => `
                    <span>${escapeHtml(Object.values(row).filter(Boolean).join(' - '))}</span>
                `).join('')}
            </div>
        </div>
    `;
}

function renderVereadorAnswer(payload, answer, approximate) {
    const vereador = answer.vereador || {};
    const atuacoes = (answer.atuacoes || []).slice(0, 10);
    const temas = (answer.temas || []).slice(0, 5);
    const documentos = (answer.documentos || []).slice(0, 5);

    return `
        <div class="ask-answer">
            <div class="ask-answer-header">
                <span>Atuação Parlamentar</span>
                ${approximate ? '<b>Relação provável</b>' : ''}
            </div>
            <div class="ask-profile-header">
                <div class="ask-profile-info">
                    <h3>${escapeHtml(vereador.nome || 'Vereador')}</h3>
                    <p>${escapeHtml(vereador.partido || 'Partido não informado')}</p>
                </div>
            </div>

            ${answer.resumo_ia ? `
                <div class="ask-ia-summary">
                    <p>${escapeHtml(answer.resumo_ia)}</p>
                </div>
            ` : ''}

            ${temas.length ? `
                <div class="ask-section">
                    <span class="ask-section-title">Temas mais trabalhados</span>
                    <div class="ask-chip-list">
                        ${temas.map((t) => `<span>${escapeHtml(t.tema)} (${t.total})</span>`).join('')}
                    </div>
                </div>
            ` : ''}

            ${atuacoes.length ? `
                <div class="ask-section">
                    <span class="ask-section-title">Projetos e Atuações</span>
                    <div class="ask-record-list">
                        ${atuacoes.map(renderAtuacaoCard).join('')}
                    </div>
                </div>
            ` : ''}

            ${documentos.length ? renderAskDocuments(documentos) : ''}
            ${answer.observacao ? `<p class="ask-observation">${escapeHtml(answer.observacao)}</p>` : ''}
        </div>
    `;
}

function renderAtuacaoCard(atuacao) {
    const hasLink = Boolean(officialSourceUrl(atuacao.url_origem));
    return `
        <article class="ask-record">
            <div class="ask-record-header">
                <span class="badge">${escapeHtml(atuacao.tipo_atuacao || 'Atuação')}</span>
                ${atuacao.data_atuacao ? `<span>${new Date(atuacao.data_atuacao).toLocaleDateString('pt-BR')}</span>` : ''}
            </div>
            <strong>${escapeHtml(atuacao.titulo || 'Atuação parlamentar')}</strong>
            <p>${escapeHtml(atuacao.descricao || '').slice(0, 200)}${atuacao.descricao?.length > 200 ? '...' : ''}</p>
            <div class="ask-record-meta">
                <span>Tema: ${escapeHtml(atuacao.tema || 'Geral')}</span>
                ${atuacao.bairro ? `<span>Bairro: ${escapeHtml(atuacao.bairro)}</span>` : ''}
            </div>
            <a class="${hasLink ? '' : 'disabled'}" href="${escapeHtml(officialSourceUrl(atuacao.url_origem) || '#')}" target="_blank" rel="noopener noreferrer">
                Ver documento completo
            </a>
        </article>
    `;
}

function renderAskDocuments(documents) {
    return `
        <div class="ask-section">
            <span class="ask-section-title">Fontes oficiais</span>
            <div class="ask-source-list">
                ${documents.map((doc) => `
                    <a href="${escapeHtml(officialSourceUrl(doc.url_origem) || '#')}" target="_blank" rel="noopener noreferrer" class="${officialSourceUrl(doc.url_origem) ? '' : 'disabled'}">
                        <strong>${escapeHtml(doc.titulo || 'Documento oficial')}</strong>
                        <span>${escapeHtml(sourceLabel(doc.fonte))} · ${escapeHtml(formatType(doc.tipo_documento))}</span>
                    </a>
                `).join('')}
            </div>
        </div>
    `;
}

function uniqueByUrl(rows) {
    const seen = new Set();
    return rows.filter((row) => {
        const key = row.url_origem || `${row.objeto}|${row.fornecedor}|${row.secretaria}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function uniqueDocuments(documents) {
    const seen = new Set();
    return documents.filter((doc) => {
        const key = doc.url_origem || doc.id || doc.titulo;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function formatAskType(type) {
    const labels = {
        analytics_gastos_termo: 'Gastos por assunto',
        analytics_gastos_secretaria: 'Gastos por secretaria',
        analytics_gastos_secretarias: 'Gastos por secretarias',
        analytics_servidores_remuneracao: 'Gasto com servidores',
        analytics_receitas: 'Arrecadação',
        analytics_vereador: 'Atuação Parlamentar',
        rag_vetorial_local: 'Busca nos documentos',
        rag_textual_fallback: 'Busca textual',
    };
    return labels[type] || 'Resultado';
}

function rankingValue(row, totalField, collectedField) {
    return numberOrNull(row?.[totalField]) ?? numberOrNull(row?.[collectedField]);
}

function scrollToTab(tabId) {
    getElement('tabs-nav').scrollIntoView({block:'start',behavior:'instant'});
}

function switchTab(tabId) {
    const panel = document.querySelector(`[data-tab-panel="${tabId}"]`);
    if (!panel) return;

    state.activeTab = tabId;
    if (tabId === 'documentos') documentBrowser.load();

    document.querySelectorAll('.tab-button').forEach((button) => {
        const isActive = button.dataset.tab === tabId;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });

    document.querySelectorAll('.tab-panel').forEach((item) => {
        item.classList.toggle('active', item.dataset.tabPanel === tabId);
    });

    if (tabId === 'camara' && !getElement('council-finance').hidden && state.councilYear && getElement('council-finance').getAttribute('aria-busy') !== 'true') {
        loadCamaraFinancialSummary(state.councilYear);
    }
}

// As verificações diárias têm prazo próprio. A data do período observado continua visível.
function verificationRows(now = Date.now()) {
    const finance = typeof portalRuns === 'undefined' ? null : portalRuns.at(-1);
    const records = typeof recordRuns === 'undefined' ? null : recordRuns.at(-1);
    const audit = typeof recordAudit === 'undefined' ? null : recordAudit;
    const transfers = typeof repassesDados === 'undefined' ? null : repassesDados;
    const pix = typeof transferenciasPix === 'undefined' ? null : transferenciasPix;
    function row(name, raw, valid, note) {
        const date = /^\d{2}\/\d{2}\/\d{4}$/.test(raw)
            ? new Date(raw.split('/').reverse().join('-')+'T00:00:00-03:00') : new Date(raw || NaN);
        const age = now - date.getTime();
        const stamp = Number.isFinite(age) ? date.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}) : 'Sem data';
        const status = !Number.isFinite(age) || age < -300000 ? 'Data a conferir'
            : !valid ? 'Revisão pendente' : age > 48*3600000 ? 'Atualização pendente' : 'Conferência recente';
        return {name, stamp, status, note, pending:status!=='Conferência recente'};
    }
    const attempts = typeof pendingCollections === 'undefined' ? {} : pendingCollections;
    const rows = [
        row('Contas da Prefeitura e da Câmara',attempts.finance || finance?.time,!attempts.finance && finance?.status==='ok',
            'A conferência compara as receitas e os pagamentos com o Portal da Transparência.'),
        row('Documentos do Portal da Transparência',attempts.records || records?.time,!attempts.records && records?.ok && audit?.documents && audit?.legislature,
            'A conferência cobre os campos indicados nas fichas.'),
        row('Atuação parlamentar',audit?.parliamentChecked || audit?.localChecked || records?.time,!audit?.parliamentChecked && records?.ok && audit?.legislature,
            (audit?.parliamentChecked ? 'A fonte não respondeu à coleta. Mantivemos a última verificação bem-sucedida. ' : '')+'Projetos e pedidos vão até 24/12/2026.'),
        row('Transferências especiais da União',pix?.date,!transfers?.pixPending && pix?.items?.length,
            'O Transferegov informa os planos e as movimentações. Crédito em conta e entrega são etapas diferentes.')
    ];
    for(const [key,name] of [['city','Receitas de transferências'],['sp','Emendas estaduais']]){
        const groups=['2025','2026'].map(y=>transfers?.[key+y]);
        const dates=groups.map(g=>g?.date?.split('/').reverse().join('-')||'').sort();
        rows.push(row(name,dates[0] && dates[0]+'T00:00:00-03:00',groups.every(g=>g?.rows?.length && !g.pending),
            'Exercícios de 2025 e 2026. Mostramos a coleta mais antiga dos dois anos.'));
    }
    return rows;
}

function refreshVerification() {
    const rows=verificationRows();
    const review=document.getElementById('source-review');
    const interrupted=typeof pendingCollections!=='undefined' && Object.keys(pendingCollections).length>0;
    const released=typeof packagedReview==='string' && packagedReview;
    review.hidden=false;
    review.textContent=interrupted
        ? 'Há uma coleta em andamento ou interrompida. Os números podem ser da consulta anterior.'
        : released
        ? 'Em '+new Date(released).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})+
          ', refizemos os cálculos das contas e dos repasses e conferimos os registros com os arquivos guardados. Esta versão não acompanha mudanças em tempo real.'
        : 'Prévia local. As datas abaixo indicam as consultas de cada fonte. A conferência final ocorre ao preparar a publicação.';
    const delayed=rows.filter(r=>r.pending);
    const missing=typeof recordAudit!=='undefined' && recordAudit.semPrevisao?.length;
    if(missing){
        rows[1].note+=' Em '+recordAudit.semPrevisao.join(' e ')+', o portal retornou apenas receitas com arrecadação. A previsão ficou indisponível.';
        if(!rows[1].pending)rows[1].status='Cobertura parcial';
    }
    const banner=document.getElementById('data-notice');
    banner.hidden=!delayed.length;
    banner.textContent=delayed.length?'Dados com revisão ou atualização pendente · Ver em Fontes':'';
    const panel=document.getElementById('check-list');
    panel.replaceChildren();
    for(const item of rows){
        const section=document.createElement('div');
        const title=document.createElement('strong');
        title.textContent=item.name;
        const label=document.createElement('span');
        label.textContent=item.status+' · '+item.stamp;
        if(item.pending)label.className='check-pending';
        const note=document.createElement('small');
        note.textContent=item.note;
        section.append(title,label,note);
        panel.append(section);
    }
    const press=typeof pressMatches==='undefined'?null:pressMatches.metadata;
    const last=press?.last?.split('-').reverse().join('/');
    document.getElementById('check-period').textContent='Imprensa Oficial · '+(last?'última edição pesquisada em '+last:'período indisponível')+
        (typeof repassesDados==='undefined'||repassesDados.pressPending?' · cruzamento pendente':'')+
        '. Cada entidade tem seu próprio período. Meses sem registros não significam gasto zero. Os temas, resumos e vínculos entre promessas e entregas são interpretações do Fiscaliza.';
    const heading=document.getElementById('check-heading');
    heading.textContent=delayed.length?'Consultas pendentes · '+delayed.length+' de '+rows.length:missing?'Conferência · dados parciais':'Datas e critérios de conferência';
}

function bindEvents() {
    const theme = getElement('theme');
    function applyTheme(dark) {
        document.documentElement.classList.toggle('dark', dark);
        theme.setAttribute('aria-pressed', String(dark));
        document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--cream').trim();
    }
    applyTheme(document.documentElement.classList.contains('dark'));
    theme.addEventListener('click', () => {
        const dark = !document.documentElement.classList.contains('dark');
        applyTheme(dark);
        try { localStorage.setItem('fiscaliza-tema', dark ? 'escuro' : 'claro'); } catch {}
    });
    getElement('about').addEventListener('click', () => {
        const finance = typeof portalRuns !== 'undefined' && portalRuns.at(-1);
        const records = typeof recordRuns !== 'undefined' && recordRuns.at(-1);
        function showCheck(id, label, run, ok) {
            const date = new Date(run?.time);
            const when = run && Number.isFinite(date.getTime())
                ? date.toLocaleString('pt-BR', {dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'})
                : null;
            getElement(id).textContent = label + ' · ' + (when
                ? when + (ok ? ' · concluída' : ' · com pendências')
                : 'sem registro de conferência');
        }
        const pending = typeof pendingCollections==='undefined' ? {} : pendingCollections;
        showCheck('about-finance', 'Contas', pending.finance ? {time:pending.finance} : finance, !pending.finance && finance?.status === 'ok');
        showCheck('about-records', 'Documentos do Portal', pending.records ? {time:pending.records} : records, !pending.records && records?.ok === true);
        getElement('project').showModal();
    });
    refreshVerification();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshVerification()});
    const sources = getElement('footer-sources');
    getElement('data-notice').onclick=()=>{
        sources.click();
        getElement('quality-guide').open=true;
        getElement('check-heading').focus({preventScroll:true});
    };
    function showSources() {
        switchTab('documentos');
        getElement('fontes').querySelector('h2').focus({preventScroll:true});
        scrollToTab('documentos');
    }
    sources.addEventListener('click', event => {
        if(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
        event.preventDefault();
        if(location.hash!=='#fontes'){
            history.replaceState({...history.state,previousPanel:state.activeTab},'');
            history.pushState(null,'','#fontes');
        }
        showSources();
    });
    window.addEventListener('popstate', event => {
        if(['#fontes','#documentos'].includes(location.hash))showSources();
        else if(state.activeTab==='documentos')switchTab(event.state?.previousPanel||'prefeitura');
    });
    getElement('about-sources').addEventListener('click', () => {
        getElement('project').close();
        sources.click();
    });
    getElement('ask-form').addEventListener('submit', (event) => {
        event.preventDefault();
        runAsk(getElement('ask-input').value);
    });
    getElement('ask-clear').addEventListener('click', clearAsk);
    getElement('tabs-nav').addEventListener('click', (event) => {
        const button = event.target.closest('.tab-button');
        if (!button) return;

        if (button.dataset.tab==='gestao') history.replaceState(null,'','#gestao');
        else if (location.hash) history.replaceState(null,'',location.pathname+location.search);
        switchTab(button.dataset.tab);
        requestAnimationFrame(()=>scrollToTab(button.dataset.tab));
    });
    getElement('finance-year-select')?.addEventListener('change', event => {
        loadFinancialSummary(Number(event.target.value));
    });
    getElement('camara-finance-year-select')?.addEventListener('change', event => {
        state.councilYear = Number(event.target.value);
        loadCamaraFinancialSummary();
    });
    documentBrowser.bind();
    setupCouncilMembers();
}

async function initApp() {
    bindEvents();
    switchTab(state.activeTab);
    if (location.hash === '#comparar') document.querySelector('[data-tool="compare"]').click();
    await initializeFinanceYearSwitcher();
    if (state.selectedFinanceYear) {
        await Promise.all([
            loadFinancialSummary(state.selectedFinanceYear),
            state.activeTab === 'camara' && !getElement('council-finance').hidden && loadCamaraFinancialSummary(state.councilYear)
        ]);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
