// O endereço aponta à consulta ao vivo. O hash identifica os bytes da coleta arquivada.
function recordEvidence(entry, fields, list, warning = '', inline = false) {
    const file = entry && typeof recordAudit !== 'undefined' && recordAudit.files?.[entry[0]];
    if (!file?.collected || !/^https:\/\/(sapl\.jundiai\.sp\.leg\.br|web21\.cijun\.sp\.gov\.br)\//.test(file.url))
        return '<small>Conferência pendente para este registro.</small>';
    const stamp = new Date(file.collected).toLocaleString('pt-BR', {timeZone:'America/Sao_Paulo'});
    const rows = [].concat(entry[1] || []);
    const location = rows.length > 1 ? ' · posições ' + rows.join(', ') : rows.length ? ' · posição ' + rows[0] : '';
    const body = `<p>${escapeHtml(fields)}</p>${warning ? '<p><b>'+escapeHtml(warning)+'</b></p>' : ''}
        <p>Coleta em ${stamp} (Brasília). Na lista <b>${escapeHtml(list)}</b>${escapeHtml(location)}, contando a partir de 1.</p>
        ${rows.length > 1 ? '<p>Essas linhas têm os mesmos campos comparados. Contamos uma vez no catálogo.</p>' : ''}
        <a href="${escapeHtml(file.url)}" target="_blank" rel="noopener noreferrer">Abrir consulta oficial (JSON) ↗</a>
        <p>A fonte pode mudar. O código SHA-256 identifica o arquivo coletado.</p>
        <small style="overflow-wrap:anywhere;display:block;user-select:all">${escapeHtml(entry[0])} · ${escapeHtml(file.sha256)}</small>`;
    return inline ? body : '<details class="record-proof"><summary>Como conferimos</summary>'+body+'</details>';
}

async function showDocumentEvidence(target, doc) {
    const entry = typeof recordAudit !== 'undefined' && recordAudit.documents && recordAudit.docTrace?.[doc.id];
    if (!entry || !globalThis.crypto?.subtle) return;
    try {
        const fields = Object.keys(doc).sort().filter(k=>doc[k]!=null).map(k=>[k,doc[k]]);
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields)));
        if (Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('') !== entry[2]) {
            target.textContent = 'Este registro difere da versão conferida. Consulte a fonte oficial.';
            return;
        }
        const [list, scope] = {
            contrato:['contratos','número do contrato, empenho, fornecedor, secretaria, objeto e valor atual'],
            licitacao:['licitacoes','número da licitação, modalidade e objeto'],
            receita_classificacao:['principal','rubrica, descrição e valores orçado e arrecadado'],
            despesa_secretaria:['retorno','secretaria e valores empenhado, liquidado e pago']
        }[doc.tipo_documento];
        target.innerHTML = recordEvidence(entry, 'Conferimos ' + scope + ' no Portal da Transparência.', list);
    } catch {
        target.textContent = 'Não foi possível confirmar esta versão do documento.';
    }
}

function memberEvidence(kind, key, inline = false) {
    const entry = typeof recordAudit !== 'undefined' && recordAudit.legislature && recordAudit.memberTrace?.[kind]?.[key];
    const scope = {
        votes:'Conferimos a matéria, a data, o turno, o resultado e os registros individuais da Câmara.',
        sessions:'Conferimos a data, o número da sessão e a chamada de abertura.',
        requests:'Conferimos a autoria, o número, o tipo e a ementa disponível no painel.',
        bills:'Conferimos a primeira autoria, o número e a ementa. O resumo e o tema são do Fiscaliza.',
        co:'Conferimos a coautoria, o número e a ementa. O resumo e o tema são do Fiscaliza.'
    };
    const list = {votes:'itens',sessions:'presenca_abertura'}[kind] || 'detalhe_paginado → materias';
    const warning = kind==='votes' && entry?.[2] ? 'A lista contém voto não informado. Não deduzimos votos pelo placar.' : '';
    return recordEvidence(entry, scope[kind], list, warning, inline);
}

function paginationRange(currentPage, totalPages) {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    const pages = new Set([1, totalPages, currentPage, currentPage - 1, currentPage + 1]);
    if (currentPage <= 3) {
        pages.add(2);
        pages.add(3);
        pages.add(4);
    }
    if (currentPage >= totalPages - 2) {
        pages.add(totalPages - 1);
        pages.add(totalPages - 2);
        pages.add(totalPages - 3);
    }

    const sorted = [...pages]
        .filter((page) => page >= 1 && page <= totalPages)
        .sort((a, b) => a - b);

    return sorted.flatMap((page, index) => {
        if (index === 0) return [page];
        return page - sorted[index - 1] > 1 ? ['...', page] : [page];
    });
}

// O catálogo é carregado ao abrir a aba. O texto oficial sempre fica disponível no detalhe.
const documentBrowser = (() => {
    const el = id => document.getElementById(id);
    const alphabet = new Intl.Collator('pt-BR', { numeric: true });
    const count = n => n.toLocaleString('pt-BR');
    const types = {
        licitacao: ['Licitações', 'Licitação', 'Este registro mostra o que a Prefeitura pretende comprar ou contratar. Ele não confirma que houve pagamento.'],
        contrato: ['Contratos', 'Contrato', 'O contrato descreve o acordo com o fornecedor. Cada reserva de dinheiro para esse contrato é chamada de empenho.'],
        receita_classificacao: ['Receitas', 'Receita', 'Mostra de onde vem o dinheiro registrado pela Prefeitura. Algumas categorias já incluem outras, por isso não some os registros.'],
        despesa_secretaria: ['Despesas', 'Despesa', 'Mostra os gastos de uma área da Prefeitura. O dinheiro reservado, conferido e pago passa por etapas. Não some esses valores.'],
        edicao_imprensa_oficial: ['Imprensa Oficial', 'Edição da Imprensa Oficial', 'Uma edição reúne publicações do município, como avisos, leis e decisões. Abra a edição original para ler os textos.'],
        sessao_plenaria: ['Sessões da Câmara', 'Sessão da Câmara', 'Registro de uma reunião dos vereadores. Consulte a Câmara para conferir a pauta e os documentos da sessão.'],
        remuneracao_servidores: ['Remuneração', 'Remuneração', 'Registro sobre a remuneração dos servidores municipais.'],
    };
    const strokes = {
        licitacao: 'M4 6h16v14H4z M8 6V3h8v3 M8 11h8 M8 15h5',
        contrato: 'M12 4H5v16h14v-7 M10 11l8-8 3 3-8 8-4 1z M16 5l3 3',
        receita_classificacao: 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
        despesa_secretaria: 'M12 15V3m-5 5 5-5 5 5 M4 15v5h16v-5',
        default: 'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4',
    };
    const icon = type => `<svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${strokes[group(type)]}"/></svg>`;
    const normalize = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
    const typeName = (type, i = 0) => Object.hasOwn(types, type) ? types[type][i] : formatType(type);
    const group = type => Object.hasOwn(strokes, type) ? type : 'default';
    const date = value => value?.slice(0, 10).split('-').reverse().join('/');
    let records;
    let availableTypes;
    let results = [];
    let selected = '';
    let page = 1;
    let loading = false;

    // Só a versão de leitura altera abreviações. Mantém siglas e a redação da fonte no detalhe.
    function readable(text) {
        const clean = String(text || '').replace(/\s+/g, ' ').trim();
        if (clean !== clean.toUpperCase()) return clean;
        const title = clean.toLocaleLowerCase('pt-BR')
            .replace(/^secr\. mun\. (d[aeo] )?/, 'Secretaria Municipal $1')
            .replace(/\b(jundia[ií]|sao paulo|são paulo|festa da uva)(?=\s|$|[,.!\/-])/g, term => ({
                jundiai: 'Jundiaí', 'sao paulo': 'São Paulo', 'festa da uva': 'Festa da Uva',
            })[normalize(term)])
            .replace(/\b(iss|iptu|ipva|icms|itbi|sus|inss|irrf|samu|fundeb|dae|pmj|smel|smsp|sp|arp|rp|ltda|cnpj|sms|smhab|ubs|fms|fmj)\b/g, s => s.toUpperCase());
        return title.charAt(0).toUpperCase() + title.slice(1);
    }

    function displayName(value) {
        return readable(value).replace(/(^| )([^ ]+)/g, (part, space, word) =>
            /^(da|do|de|das|dos|e)$/.test(word) ? part : space + word.charAt(0).toUpperCase() + word.slice(1));
    }

    function department(name) {
        return displayName(name.replace('ADMINIST.', 'ADMINISTRAÇÃO')
            .replace('INFRAEST.', 'INFRAESTRUTURA').replace('DESENVOLV.', 'DESENVOLVIMENTO')
            .replace('ABASTEC.', 'ABASTECIMENTO').replace('PLANEJ.', 'PLANEJAMENTO')
            .replace('DES. ECON.', 'DE DESENVOLVIMENTO ECONÔMICO,'));
    }

    function description(doc) {
        if (doc.tipo_documento === 'despesa_secretaria' && doc.secretaria) return department(doc.secretaria);
        if (!doc.objeto) return readable(doc.descricao || doc.titulo || 'Documento sem título');
        return readable(doc.objeto)
            .replace(/^Locação de /i, 'Aluguel de ')
            .replace(/^Aquisição de /i, 'Compra de ')
            .replace(/ destinada à realização da /i, ' para a ')
            .replace(/ destinada à eventos/i, ' para eventos')
            .replace(/ - RP( \(adesão( da prorroga[cç][aã]o)?\))?\.?$/i, '')
            .replace(/prefeitura do município de Jundiaí/gi, 'Prefeitura de Jundiaí')
            .replace(/\(ucs\)/gi, '(UCs)')
            .replace(/grupo b\)/gi, 'grupo B)')
            .replace(/(\d+) Festa da Uva e (\d+) expo vinhos/gi, '$1ª Festa da Uva e $2ª Expo Vinhos')
            .replace(/Jundiaí parque comendador antônio carbonari/i, 'Jundiaí no Parque Comendador Antônio Carbonari');
    }

    function prepare(doc) {
        const type = doc.tipo_documento || 'outros';
        const year = String(doc.ano_referencia || doc.data_publicacao?.slice(0, 4) || '');
        const number = doc.numero_contrato ?? doc.numero_licitacao;
        const label = typeName(type, 1) + (number != null ? ' ' + number + (year ? '/' + year : '') : year ? ' · ' + year : '');
        const title = description(doc);
        const contract = type === 'contrato' && number != null && year && doc.fornecedor && doc.titulo
            ? JSON.stringify([doc.fonte, year, number, doc.titulo, doc.fornecedor, doc.objeto]) : null;
        return { doc, title, label, year, type, contract };
    }

    async function load() {
        if (loading || records) return;
        loading = true;
        el('result-count').textContent = 'Carregando documentos…';
        el('doc-sort').hidden = true;
        el('source-sections').replaceChildren();
        try {
            let after = 0;
            let preview;
            const items = [];
            do {
                const batch = await catalogPage(after);
                if (!Array.isArray(batch.itens) || (batch.proximo != null && !(batch.proximo > after))) throw Error('Catálogo inválido');
                items.push(...batch.itens);
                if (batch.proximo != null) el('result-count').textContent = count(items.length) + ' registros carregados…';
                preview = batch.previa;
                after = batch.proximo;
            } while (after != null);
            // A API pode fornecer parte do acervo já incluído na versão estática.
            const seen = new Set(items.map(doc => doc.url_origem));
            if (typeof archiveDocs !== 'undefined') {
                for (const doc of archiveDocs) if (!seen.has(doc.url_origem)) items.push(doc);
            }
            records = items.map(prepare);
            el('doc-coverage').textContent = (preview ? 'Portal da Transparência · prévia de ' + preview + '. ' : '')
                + 'O texto completo das edições e sessões está na fonte oficial.';
            for (const option of el('filter-source').options) {
                option.disabled = !!option.value && !records.some(row => row.doc.fonte === option.value);
            }
            const found = new Set(records.map(row => row.type));
            availableTypes = [...new Set([...Object.keys(types), ...found])].filter(type => found.has(type));
            const years = [...new Set(records.map(item => item.year).filter(Boolean))].sort().reverse();
            for (const year of years) el('filter-year').add(new Option(year, year));
            render();
        } catch (error) {
            console.error(error);
            records = null;
            el('result-count').textContent = 'Não foi possível abrir o catálogo.';
            el('source-sections').innerHTML = '<button type="button" data-retry>Tentar de novo</button>';
        } finally {
            loading = false;
        }
    }

    // Agrupa apenas a apresentação. A contagem e cada registro da fonte permanecem intactos.
    function groupContracts(rows) {
        const byTitle = new Map();
        const list = [];
        for (const row of rows) {
            const key = row.contract;
            if (key && byTitle.has(key)) {
                byTitle.get(key).entries.push(row.doc);
                continue;
            }
            const item = { doc: row.doc, year: row.year, title: row.title, type: row.type, label: row.label, entries: [row.doc] };
            if (key) byTitle.set(key, item);
            list.push(item);
        }
        return list;
    }

    function sortRows(list) {
        const order = el('doc-sort').value;
        if (order === 'az') return list.sort((a, b) => alphabet.compare(a.title, b.title));
        // Intercala os tipos quando o portal só informa o ano, sem supor uma data de publicação.
        const dir = order === 'old' ? 1 : -1;
        list.sort((a, b) => dir * (a.doc.data_publicacao || '').localeCompare(b.doc.data_publicacao || ''));
        const ranks = new Map();
        for (const item of list) {
            const key = item.year + '-' + item.type;
            item.rank = ranks.get(key) || 0;
            ranks.set(key, item.rank + 1);
        }
        return list.sort((a, b) => {
            if (Boolean(a.year) !== Boolean(b.year)) return a.year ? -1 : 1;
            return dir * (a.year - b.year)
                || a.rank - b.rank;
        });
    }

    function render() {
        if (!records) return;
        page = 1;
        const source = el('filter-source').value;
        const years = new Set(records.filter(row => !source || row.doc.fonte === source).map(row => row.year));
        const yearFilter = el('filter-year');
        for (const option of yearFilter.options) option.disabled = !!option.value && !years.has(option.value);
        if (!years.has(yearFilter.value)) yearFilter.value = '';
        const year = yearFilter.value;
        el('clear-filters').hidden = !(source || year || selected);
        const matching = records.filter(row => (!source || row.doc.fonte === source) && (!year || row.year === year));
        const compatible = new Set(records.filter(row => !source || row.doc.fonte === source).map(row => row.type));
        if (selected && !compatible.has(selected)) selected = '';
        const counts = new Map(availableTypes.filter(type => compatible.has(type)).map(type => [type, 0]));
        for (const row of matching) counts.set(row.type, counts.get(row.type) + 1);
        const buttons = [['', matching.length], ...[...counts].filter(([type,n]) => n || type === selected)];
        const hasFocus = el('filter-type').contains(document.activeElement);
        el('filter-type').innerHTML = buttons.map(([type, n]) => `
            <button type="button" class="kind-${group(type)}" data-type="${escapeHtml(type)}" aria-pressed="${type === selected}">
                <span>${type ? escapeHtml(typeName(type)) : 'Todos'}</span>
                <b ${type ? '' : 'id="total-docs"'}>${count(n)}</b>
                ${type ? `<span class="kind-bar" aria-hidden="true"><i style="width:${100 * n / (matching.length || 1)}%"></i></span>` : ''}
            </button>`).join('');
        if (hasFocus) el('filter-type').querySelector('[aria-pressed="true"]').focus({ preventScroll:true });
        const filtered = selected ? matching.filter(row => row.type === selected) : matching;
        results = sortRows(groupContracts(filtered));
        el('result-count').textContent = count(filtered.length) + (filtered.length === 1 ? ' registro' : ' registros');
        const grouped = el('doc-groups');
        grouped.hidden = filtered.length === results.length;
        grouped.textContent = grouped.hidden ? '' : 'Os contratos com o mesmo título aparecem juntos. Abra um deles para ver cada registro.';
        el('doc-sort').hidden = results.length < 2;
        showPage();
    }

    function rowCard({ doc, title, label, type, entries }, index) {
        const extra = doc.data_publicacao ? date(doc.data_publicacao) : doc.modalidade === 'ADESÃO ARP' ? 'Adesão a uma ata de registro de preços'
            : doc.modalidade ? readable(doc.modalidade) : doc.fornecedor ? displayName(doc.fornecedor) : sourceLabel(doc.fonte);
        return `<article class="document-card kind-${group(type)}">
            <button type="button" class="open-doc" data-index="${index}" aria-haspopup="dialog">
                <span class="doc-icon">${icon(type)}</span>
                <span class="doc-copy">
                    <span class="doc-byline">${escapeHtml(label)}</span>
                    <strong>${escapeHtml(title)}</strong>
                    <span class="doc-context">${escapeHtml(extra)}${entries.length > 1 ? ' · ' + entries.length + ' registros' : doc.numero_empenho ? ' · Empenho ' + escapeHtml(doc.numero_empenho) : ''}</span>
                </span>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
            </button>
        </article>`;
    }

    function showPage() {
        const start = (page - 1) * PAGE_SIZE;
        const root = el('source-sections');
        if (!results.length) {
            const source = el('filter-source').value;
            const empty = source && !records.some(row => row.doc.fonte === source);
            root.innerHTML = `<div class="doc-empty"><img width="58" src="marca/olho.svg" alt="">
                <h3>${empty ? 'Ainda não há registros desta fonte.' : 'Nenhum documento com esses filtros.'}</h3>
                <p>Escolha outra fonte ou limpe os filtros.</p>
                <button type="button" data-reset>Ver todos os registros</button></div>`;
            return;
        }
        root.innerHTML = results.slice(start, start + PAGE_SIZE).map((row, i) => rowCard(row, i + start)).join('');
        const pages = Math.ceil(results.length / PAGE_SIZE);
        if (pages === 1) return;
        const button = (p, label = p) => `<button class="pagination-btn${p === page ? ' active' : ''}" type="button" data-page="${p}"
            ${p === page ? 'aria-current="page"' : ''} ${p < 1 || p > pages ? 'disabled' : ''}>${label}</button>`;
        root.insertAdjacentHTML('beforeend', `<nav class="pagination-controls" aria-label="Páginas dos resultados">
            ${button(page - 1, 'Anterior')}
            ${paginationRange(page, pages).map(n => n === '...' ? '<span>…</span>' : button(n)).join('')}
            ${button(page + 1, 'Próxima')}
        </nav>`);
    }

    function pressEvidence(doc) {
        if (typeof pressMatches==='undefined' || doc.fonte!=='portal_transparencia') return '';
        let source;
        try { source=new URL(doc.url_origem); } catch { return ''; }
        if (source.hostname!=='web21.cijun.sp.gov.br' || !source.pathname.endsWith('/Despesas/Contrato')) return '';
        const args=source.searchParams;
        const id=[args.get('ano'),args.get('tipo_contrato'),args.get('contrato')];
        if (!id.every(n=>/^\d+$/.test(n)) || Number(id[0])!==Number(doc.ano_referencia) ||
            Number(id[2])!==Number(doc.numero_contrato)) return '';
        const record=pressMatches.contracts[id.join('-')];
        const meta=pressMatches.metadata;
        if (!record) return '';
        const refs=record.refs.filter(r=>/^https:\/\/imprensaoficial\.jundiai\.sp\.gov\.br\//i.test(r.url)
            && Number.isInteger(r.page) && r.page>0);
        if (!refs.length) return '';
        const links=refs.map(r=>`<a href="${escapeHtml(r.url)}#page=${r.page}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)} · p. ${r.page} ↗</a>`).join(' ');
        return `<section class="proof">
            <h3>Pista na Imprensa Oficial</h3>
            <p>Encontramos o processo <b>${escapeHtml(record.process)}</b>, o nome do fornecedor e o valor original de <b>${formatMoney(record.original/100)}</b> no mesmo trecho.</p>
            <p><b>Vínculo em revisão.</b> Confira o objeto e o fornecedor na publicação. Esse trecho não comprova pagamento.</p>
            <details><summary>Como fizemos a busca</summary>
            <p>Consultamos ${meta.editions.toLocaleString('pt-BR')} edições. A mais recente no acervo é de ${date(meta.last)}. A busca considera o número e o ano do processo, o valor em centavos e o nome do fornecedor.${refs.some(r=>r.alias)?' Reconhecemos uma abreviação no nome usando o dicionário do Fiscaliza.':''}</p>
            <p>O valor original pode ser diferente do atual se houver alterações no contrato. Procure pelo número do processo na página indicada.</p></details>
            ${links}</section>`;
    }

    function detail(index, position = 0) {
        const { entries, label, type, title } = results[index];
        const doc = entries[position];
        const picker = entries.length < 2 ? '' : `
            <label class="entry-picker">Registros com o mesmo título
                <select data-result="${index}">
                    ${entries.map((item, i) => `<option value="${i}" ${i === position ? 'selected' : ''}>
                        ${i + 1} de ${entries.length} · ${item.numero_empenho ? 'Empenho ' + escapeHtml(item.numero_empenho) : 'Sem nº de empenho'}
                    </option>`).join('')}
                </select>
            </label>`;

        const fields = [];
        const field = (name, value) => {
            if (value != null && value !== '') fields.push(`<div><dt>${name}</dt><dd>${escapeHtml(value)}</dd></div>`);
        };
        const money = (name, value) => {
            const amount = numberOrNull(value);
            if (amount !== null) field(name, formatMoney(amount));
        };
        field('Fornecedor', doc.fornecedor);
        field('Área responsável', type === 'contrato' && doc.secretaria ? department(doc.secretaria) : null);
        field('Forma de contratação', doc.modalidade === 'ADESÃO ARP'
            ? 'Uso de uma ata de registro de preços já existente' : doc.modalidade && readable(doc.modalidade));
        field('Nº da reserva (empenho)', doc.numero_empenho);
        money('Valor atual do contrato', doc.valor_atual_contrato);
        if (type === 'receita_classificacao' && recordAudit.semPrevisao?.includes(doc.ano_referencia))
            field('Receita prevista', 'Previsão indisponível nesta consulta.');
        else money('Receita prevista', doc.valor_orcado);
        money('Quanto entrou', doc.valor_arrecadado);
        money('Reservado', doc.valor_empenhado);
        money('Conferido', doc.valor_liquidado);
        money('Pago', doc.valor_pago);
        field(type === 'sessao_plenaria' ? 'Data da sessão' : 'Publicado em', date(doc.data_publicacao));
        field('Fonte', sourceLabel(doc.fonte));
        const route = {
            contrato: ['Despesas → Contratos', doc.numero_contrato, doc.fornecedor],
            licitacao: ['Despesas → Licitações', doc.numero_licitacao, doc.modalidade],
            despesa_secretaria: ['Despesas → Classificação orçamentária → Secretaria', doc.secretaria, 'Coluna Pago'],
            receita_classificacao: ['Receitas → Classificação orçamentária', doc.descricao, 'Coluna Arrecadado']
        }[type];
        const status = {processado:'Leitura concluída', coletado:'Coletado', erro:'Falha na leitura'};
        const note = types[type]?.[2] || 'Consulte a publicação original para conferir as informações.';
        el('doc-detail').innerHTML = `<div class="kind-${group(type)}">
            <span class="doc-byline">${escapeHtml(label)}</span>
            <h2 id="doc-title">${escapeHtml(title)}</h2>
            <p>${escapeHtml(note)}</p>
            ${picker}
            <dl>${fields.join('')}</dl>
            ${doc.valor_atual_contrato != null ? '<p>O valor do contrato pode aparecer em vários registros. Ele não indica quanto já foi pago.</p>' : ''}
            <div data-doc-proof><small>Conferência pendente para este registro.</small></div>
            <details><summary>Como aparece na fonte</summary>
                <p>${escapeHtml(doc.titulo || 'Título não informado')}</p>
                ${doc.objeto && !doc.titulo?.includes(doc.objeto) ? `<p>${escapeHtml(doc.objeto)}</p>` : ''}
                <p>${escapeHtml([doc.data_coleta && 'Coletado em ' + date(doc.data_coleta), status[doc.status_processamento]].filter(Boolean).join(' · '))}</p>
            </details>
            ${type==='contrato' ? pressEvidence(doc) : ''}
            ${route && doc.fonte==='portal_transparencia' ? `<section class="proof">
                <h3>Como encontrar no portal</h3>
                <p>Se os filtros vierem em branco, abra <b>${escapeHtml(route[0])}</b>.</p>
                <p>${escapeHtml([doc.ano_referencia, type.includes('classificacao') || type==='despesa_secretaria' ? 'Janeiro a dezembro' : '', ...route.slice(1), doc.numero_empenho && 'Empenho '+doc.numero_empenho].filter(Boolean).join(' · '))}</p>
                <p>Confira o título e a data da coleta. O portal pode ter recebido atualizações.</p></section>` : ''}
            ${officialSourceUrl(doc.url_origem) ? `<a href="${escapeHtml(officialSourceUrl(doc.url_origem))}" target="_blank" rel="noopener noreferrer">Abrir na fonte oficial ↗</a>` : '<p>Link oficial indisponível.</p>'}
        </div>`;
        const proof = el('doc-detail').querySelector('[data-doc-proof]');
        if (doc.sha256) {
            proof.innerHTML = '<details><summary>Identificação do PDF coletado</summary><small style="overflow-wrap:anywhere">SHA-256 · '
                + escapeHtml(doc.sha256) + '</small></details>';
        } else if (type === 'sessao_plenaria') {
            proof.textContent = 'Abra a ficha da sessão no SAPL para consultar a pauta e os registros disponíveis.';
        } else showDocumentEvidence(proof, doc);
        const dialog = el('doc-dialog');
        if (dialog.open) {
            el('doc-detail').querySelector('select').focus();
        } else {
            dialog.showModal();
            dialog.scrollTop = 0;
        }
    }

    function reset() {
        selected = '';
        el('doc-filters').reset();
        el('doc-sort').value = 'new';
        render();
        el('filter-source').focus();
    }

    function toResults() {
        el('result-count').focus({ preventScroll: true });
        el('result-count').scrollIntoView({block:'start'});
    }

    function bind() {
        for (const id of ['filter-source', 'filter-year', 'doc-sort']) el(id).addEventListener('change', render);
        el('clear-filters').addEventListener('click', reset);
        el('filter-type').addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            selected = button.dataset.type;
            render();
        });
        el('doc-detail').addEventListener('change', event => {
            if (event.target.matches('select')) detail(Number(event.target.dataset.result), Number(event.target.value));
        });
        el('source-sections').addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.hasAttribute('data-index')) detail(Number(button.dataset.index));
            if (button.hasAttribute('data-retry')) load();
            if (button.hasAttribute('data-reset')) reset();
            if (button.dataset.page) {
                page = Number(button.dataset.page);
                showPage();
                toResults();
            }
        });
    }

    return { load, bind };
})();
