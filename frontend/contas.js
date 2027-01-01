// Os nomes do portal continuam disponíveis nos detalhes de cada categoria.
function councilCategory(title) {
    const labels = [
        [/^FOLHA DE PAGAMENTO, ENCARGOS SOCIAIS, BENEFÍCIOS E PROGRAMAS? DE ESTÁGIO$/i, 'Salários, encargos, benefícios e estágios'],
        [/^DESPESAS DE MANUTENÇÃO DAS ATIVIDADES LEGISLATIVAS$/i, 'Funcionamento da Câmara'],
        [/^MANUTENÇÃO E MODERNIZAÇÃO DE RECURSOS DE TECNOLOGIA/i, 'Informática e tecnologia'],
        [/^EXPANSÃO, ADEQUAÇÃO E MODERNIZAÇÃO DAS INSTALAÇÕES/i, 'Obras e melhorias no prédio'],
        [/^PUBLICIDADE INSTITUCIONAL E FOMENTO À PARTICIPAÇÃO/i, 'Divulgação e participação popular'],
        [/^PROMOÇÃO DE AÇÕES VOLTADAS À CAPACITAÇÃO$/i, 'Cursos e treinamentos'],
        [/^DESPESAS COM ADIANTAMENTOS? -/i, 'Adiantamentos para despesas'],
    ];
    return labels.find(([pattern]) => pattern.test(title))?.[1] ?? title;
}

function createAccounts(panelId) {
    const council = panelId === 'council-finance';
    const issuer = council ? 'Câmara' : 'Prefeitura';
    const category = council ? 'categoria' : 'área';
    const prefix = council ? 'camara-' : '';
    const el = id => document.getElementById(prefix + id);
    const template = document.getElementById('accounts-template').content.cloneNode(true);
    if (council) {
        template.querySelectorAll('[id]').forEach(node => node.id = prefix + node.id);
        template.querySelectorAll('[aria-labelledby]').forEach(node => {
            node.setAttribute('aria-labelledby', prefix + node.getAttribute('aria-labelledby'));
        });
    } else {
        template.querySelector('.council-budget').remove();
        template.querySelector('.council-trend').remove();
    }
    template.querySelector('.issuer').textContent = issuer;
    template.querySelector('.city-source a').href = council
        ? 'https://transparencia.jundiai.sp.leg.br/' : 'https://transparencia.jundiai.sp.gov.br/';
    document.getElementById(panelId).append(template);
    el('finance-ranking-list').setAttribute('aria-label', 'Pagamentos por ' + category);
    const root = el('city-accounts');
    const ring = el('city-ring');
    const areaDialog = el('city-dialog');
    const center = root.querySelector('.wheel-center');
    const mode = root.querySelector('.money-mode');
    let exact = false;
    let unit = 'share';
    let data;

    function shortMoney(value) {
        if (value === null) return 'Sem informação';
        const scale = [
            [1e9, 'bilhão', 'bilhões'], [1e6, 'milhão', 'milhões'], [1e3, 'mil', 'mil'],
        ].find(([size]) => Math.abs(value) >= size);
        if (!scale) return formatMoney(value);
        const [size, singular, plural] = scale;
        const rounded = Number((value / size).toFixed(2));
        return 'R$ ' + rounded.toLocaleString('pt-BR') + ' ' + (Math.abs(rounded) === 1 ? singular : plural);
    }

    function areaName(title) {
        const name = title
            .replace(/^(SECR\. MUN\.|UNIDADE (DE )?GESTÃO) (D[AE] )?/i, '')
            .replace(/^PROMOÇÃO DA SAÚDE$/i, 'Saúde')
            .replace(/^SEGURANÇA PUBLICA$/i, 'Segurança pública')
            .replace('INFRAEST.', 'Infraestrutura').replace('ADMINIST.', 'Administração')
            .replace('DESENVOLV.', 'desenvolvimento').replace('PLANEJ.', 'Planejamento')
            .replace('ABASTEC.', 'Abastecimento').replace('NEG.', 'Negócios').replace('DES. ECON.', 'Desenvolvimento econômico,')
            .toLocaleLowerCase('pt-BR');
        return name.charAt(0).toUpperCase() + name.slice(1);
    }

    // Sem um total confiável para soma, não produzir percentuais nem inventar o restante.
    function readData(payload) {
        const metadados = payload.metadados || {};
        const despesas = council ? { ...metadados, ...payload.despesa } : payload.despesas || {};
        const receitas = council ? { ...metadados, ...payload.receita } : payload.receitas || {};
        const items = council ? payload.acoes : payload.secretarias;
        const safe = group => !['inseguro_para_soma', 'fonte_invalida'].includes(group.nivel_confiabilidade);
        const visible = group => safe(group) && (!council || safe(metadados));
        const confirmed = group => safe(group) && group.totais_consolidados === true
            && group.nivel_confiabilidade === 'consolidado' && group.status_reconciliacao !== 'divergente';
        const payment = row => ({
            paid: rankingValue(row, 'valor_pago_coletado', 'total_pago'),
            booked: rankingValue(row, 'valor_empenhado_coletado', 'total_empenhado'),
            checked: rankingValue(row, 'valor_liquidado_coletado', 'total_liquidado'),
        });
        const unavailable = { paid: null, booked: null, checked: null };
        const totals = visible(despesas) ? payment(despesas) : unavailable;
        const income = visible(receitas) ? rankingValue(receitas, 'valor_arrecadado_coletado', 'total_arrecadado') : null;
        const budget = council && visible(despesas) ? numberOrNull(despesas.dotacao) : null;
        const allRows = (Array.isArray(items) ? items : []).map(row => {
            const title = String((council ? row.descricao : row.secretaria) || 'Sem identificação');
            const name = council ? councilCategory(title) : areaName(title);
            return { ...(visible(row) ? payment(row) : unavailable), title, name, allocation:numberOrNull(row.dotacao), url: row.url_origem };
        }).sort((a, b) => (b.paid ?? -Infinity) - (a.paid ?? -Infinity));
        const inactive = r => council && r.paid===0 && r.booked===0 && r.checked===0;
        const rows = allRows.filter(r => !inactive(r));
        const cents = n => Math.round(n * 100);
        const split = despesas.status_reconciliacao !== 'divergente' && totals.paid > 0 && rows.length > 0
            && rows.every(r => r.paid !== null && r.paid >= 0)
            && rows.reduce((sum, r) => sum + cents(r.paid), 0) === cents(totals.paid);
        const groups = rows.length <= 6 ? rows.slice() : rows.slice(0, 5);
        if (rows.length > 6 && split) {
            const rest = rows.slice(5);
            groups.push({ name: 'Outras ' + rest.length + ' ' + category + 's', rest: true,
                paid: rest.reduce((sum, r) => sum + cents(r.paid), 0) / 100 });
        }
        return { year: Number(payload.ano) || state.selectedFinanceYear,
            archive: payload.archive,
            declaredConflict: [receitas,despesas,metadados].some(r=>r.status_reconciliacao==='divergente'),
            date: council ? metadados.data_ultima_coleta : metadados.gerado_em, budget, income, totals, allRows, rows, groups, split,
            incomeConfirmed: income !== null && confirmed(receitas), paymentsConfirmed: totals.paid !== null && confirmed(despesas) };
    }

    function summary() {
        const { income, totals, rows, incomeConfirmed, paymentsConfirmed } = data;
        const show = exact ? formatMoney : shortMoney;
        el('finance-revenue').textContent = show(income);
        el('finance-paid').textContent = show(totals.paid);
        el('finance-revenue-note').textContent = income === null ? 'Não há um valor seguro para mostrar.'
            : council ? (incomeConfirmed ? 'Receitas confirmadas pela Câmara.' : 'Receitas registradas pela Câmara. Valor parcial.')
                : incomeConfirmed ? 'Total arrecadado segundo a Prefeitura.' : 'Arrecadação parcial, ainda sem confirmação.';
        el('finance-expense-note').textContent = totals.paid === null ? 'Não há um valor seguro para mostrar.'
            : paymentsConfirmed ? 'Total confirmado pela ' + issuer + '.'
                : data.split && rows.length > 1 ? 'Valor parcial dos pagamentos de ' + rows.length + ' ' + category + 's.' : 'Valor parcial dos pagamentos registrados.';
        if(data.year>=2027 && paymentsConfirmed) el('finance-expense-note').textContent = 'As somas por área e por ação coincidem no portal.';
        el('city-limit').textContent = incomeConfirmed && paymentsConfirmed
            ? 'Valores do Portal da Transparência da ' + issuer + ' de Jundiaí.'
            : 'Com dados parciais, ainda não dá para saber se sobrou dinheiro em caixa.';
        if (council) {
            root.querySelector('.finance-revenue h3').textContent = data.archive?.statement ? 'Quanto recebeu em repasses?' : 'Quanto entrou?';
            el('budget-title').textContent = data.archive ? 'Quanto a Câmara podia gastar?' : 'Quanto a Câmara pode gastar?';
            const link = root.querySelector('.city-source a');
            link.href = data.archive?.statement ? data.archive.paid.url : 'https://transparencia.jundiai.sp.leg.br/';
            link.textContent = data.archive?.statement ? 'Abrir balanço da Câmara ↗' : 'Consultar o Portal da Transparência ↗';
        }
        if (council && data.archive) {
            const pdf = data.archive.statement;
            el('finance-revenue-note').textContent = pdf ? 'Transferências financeiras recebidas pela Câmara.' : 'Total geral das receitas, incluindo entradas extraorçamentárias.';
            el('finance-expense-note').textContent = pdf ? 'Despesas pagas segundo o balanço orçamentário.' : 'Pagamentos conferidos com a soma das ações.';
            el('city-limit').textContent = 'Valores originais de '+data.year+', sem correção pela inflação. '+(pdf
                ? 'O balanço mostra pagamentos por grupo de despesa. Os repasses não incluem as demais entradas que aparecem no total de receitas a partir de 2023.'
                : 'O total pago confere com a soma das ações do mesmo portal.');
        } else if (data.archive) {
            el('finance-revenue-note').textContent = 'Receita orçamentária registrada pela Prefeitura.';
            el('finance-expense-note').textContent = 'Soma dos pagamentos de ' + rows.length + ' áreas.';
            const {byAction, totals} = data.archive.paid;
            const stage = {paid:'pagamentos',booked:'empenhos',checked:'liquidações',budget:'dotação orçamentária'};
            const note = byAction.differences.filter(k=>k!=='budget').map(k=>'Diferença de '+formatMoney(Math.abs(totals[k]-byAction.totals[k])/100)+' em '+stage[k]+' entre as consultas por área e por ação.').join(' ');
            el('city-limit').textContent = (note ? note+' Usamos a soma por área. ' : 'Os pagamentos por área e por ação somam o mesmo valor no Portal. ')+'Valores originais de '+data.year+', sem correção pela inflação.';
        }
        el('exact-values').textContent = exact ? 'Ver valores resumidos' : 'Ver valores exatos';
        el('exact-values').setAttribute('aria-pressed', String(exact));
        for (const [id,partial] of [['finance-revenue-note',!incomeConfirmed],['finance-expense-note',!paymentsConfirmed]]) {
            const badge=document.createElement('span');
            badge.className='seal '+(partial?'partial':'pass');
            if (data.archive) {
                badge.className='seal partial';
                badge.textContent=!council && id==='finance-expense-note' && data.archive.paid.byAction.differences.some(k=>k!=='budget') ? 'Divergência' : 'Histórico';
            } else badge.textContent=partial?'Parcial':'Conferido';
            el(id).prepend(badge);
        }
        if (!data.archive && transparency.last && transparency.last.status!=='ok') {
            el('city-limit').textContent='A última atualização falhou. Estes valores são da coleta anterior.';
        }
        root.classList.toggle('city-exact', exact);
    }

    function showBudget() {
        const { budget, totals } = data;
        const section = root.querySelector('.council-budget');
        section.hidden = budget === null;
        if (section.hidden) return;
        el('budget-limit').textContent = formatMoney(budget);
        const idle = data.allRows.filter(r => !data.rows.includes(r) && r.allocation > 0);
        const note = el('unused-budget');
        note.hidden = idle.length===0;
        note.replaceChildren(...idle.map(r => {
            const p = document.createElement('p');
            const name = r.title.toLocaleLowerCase('pt-BR');
            p.textContent = name[0].toUpperCase()+name.slice(1)+' · '+formatMoney(r.allocation)+' autorizados e '+formatMoney(r.paid)+' pagos. Essa ação fica fora do gráfico de pagamentos.';
            return p;
        }));
        const bar = section.querySelector('.budget-paid');
        bar.hidden = !(budget > 0 && totals.paid !== null && totals.paid >= 0 && totals.paid <= budget);
        if (bar.hidden) return;
        const paidPercent = 100 * totals.paid / budget;
        bar.querySelector('i').style.width = paidPercent + '%';
        el('budget-share').textContent = 'Os pagamentos registrados equivalem a ' + percent(paidPercent) + ' desse limite.';
    }

    function steps(values) {
        const phases = [
            ['Reservado', 'A ' + issuer + ' separou dinheiro para essa despesa.', 'Empenhado', values.booked],
            ['Conferido', 'A ' + issuer + ' conferiu os documentos e confirmou o valor a pagar.', 'Liquidado', values.checked],
            ['Pago', 'O dinheiro saiu da conta da ' + issuer + '.', 'Pago', values.paid],
        ];
        const max = Math.max(0, ...phases.map(p => p[3] ?? 0));
        return phases.map(([label, explanation, term, value], i) => `
            <div class="city-step">
                <div class="step-label"><span>${i + 1}</span>${label}</div>
                <strong>${formatMoney(value)}</strong>
                <div class="step-track" aria-hidden="true"><i style="width:${max && value > 0 ? 100 * value / max : 0}%"></i></div>
                <p>${explanation} ${label !== term ? 'No portal, aparece como “' + term.toLowerCase() + '”.' : ''}</p>
            </div>`).join('');
    }

    const share = row => 100 * row.paid / data.totals.paid;
    function percent(value) {
        if (value > 0 && value < 0.01) return '< 0,01%';
        if (value > 0 && value < 0.1) return value.toFixed(2).replace('.', ',') + '%';
        return formatPercent(value);
    }
    function perHundred(row) {
        const n = share(row);
        return n > 0 && n < 0.01 ? 'menos de R$ 0,01' : formatMoney(n);
    }

    function centerLabel(index) {
        if (!data?.split) return;
        if(chart.classList.contains('fan-open')) return highlightPart(index);
        const item = data.groups[index];
        center.querySelector('strong').textContent = item ? percent(share(item)) : unit === 'share' ? 'R$ 100' : '100%';
        percentageAction(index,item);
        center.querySelector('span').textContent = item ? item.name : 'em pagamentos';
        amount.textContent=item ? (unit==='share' ? perHundred(item) : formatMoney(item.paid)) : '';
        center.classList.toggle('show-part',Boolean(item));
        ring.querySelectorAll('g').forEach((slice, i) => {
            slice.classList.toggle('emphasis', index === i);
            slice.classList.toggle('dim', Boolean(item) && index !== i);
        });
        el('finance-ranking-list').querySelectorAll('button').forEach((button, i) => {
            button.classList.toggle('pointed', i === index);
        });
    }

    // Abaixo deste tamanho, o percentual fica na lista para não cruzar as bordas da fatia.
    const minLabelShare = 6.5;
    const detailPercent = row => share(row) > 0 && share(row) < .01 ? '< 0,01%' :
        share(row).toLocaleString('pt-BR',{maximumFractionDigits:2,minimumFractionDigits:2})+'%';
    const tones = ['#7640aa','#be426f','#217568','#9b591d','#5159a6','#b277d7','#e794b7','#64b7a3','#f0b45f','#8597dd','#983c91','#cd7057','#bca3ce'];
    const tone = i => tones[i % tones.length];
    const fanSpan=72;
    const firstPart=5;
    const fanLabelMin=5.8;
    let lens=null;
    let frame=0;
    function makeLens(rows,total){
        const base=rows.map(row=>fanSpan*row.paid/total);
        const cut=base.findIndex(n=>n>0 && n<fanLabelMin);
        if(cut<=0)return null;
        const small=base.slice(cut);
        const sum=small.reduce((a,b)=>a+b,0);
        const space=fanSpan-14;
        if(sum>=space)return null;
        // Manter a ordem e a proporção dentro dos grupos, reservando largura para os rótulos.
        const floor=Math.min(5.3,space/small.filter(Boolean).length*.9);
        let scale=space/sum;
        for(let i=0;i<small.length;i++){
            const fixed=small.filter(n=>n>0 && n*scale<floor);
            const remaining=sum-fixed.reduce((a,b)=>a+b,0);
            if(!remaining)break;
            scale=(space-fixed.length*floor)/remaining;
        }
        const wide=base.map((n,i)=>i<cut ? n*14/(fanSpan-sum) : n ? Math.max(floor,n*scale) : 0);
        return {base,wide,cut,active:false,progress:0};
    }

    function focusSmall(pos){
        if(!lens)return;
        const active=pos>=lens.cut;
        if(active===lens.active)return;
        lens.active=active;
        chart.classList.toggle('reading-small',active);
        cancelAnimationFrame(frame);
        ring.getAnimations({subtree:true}).filter(a=>a.id==='fan-opening').forEach(a=>a.cancel());
        const from=lens.progress, to=active?1:0;
        const start=performance.now();
        const duration=matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 440;
        const parts=Array.from(ring.querySelectorAll('g'),g=>({
            g,circle:g.querySelector('circle'),text:g.querySelector('text')
        }));
        function move(now){
            const t=duration ? Math.min(1,Math.max(0,(now-start)/duration)) : 1;
            const k=from+(to-from)*t*t*(3-2*t);
            lens.progress=k;
            let offset=-fanSpan/2;
            parts.forEach(({g,circle,text},i)=>{
                const length=lens.base[i]+(lens.wide[i]-lens.base[i])*k;
                const angle=(offset+length/2)*Math.PI/50;
                const x=Math.cos(angle),y=Math.sin(angle);
                circle.setAttribute('stroke-dasharray',length+' '+(100-length));
                circle.setAttribute('stroke-dashoffset',-offset);
                g.style.setProperty('--lift-x',9*x+'px');
                g.style.setProperty('--lift-y',9*y+'px');
                if(text){
                    text.setAttribute('transform',`translate(${150+116*x} ${150+116*y}) rotate(90)`);
                    text.style.opacity=i<lens.cut ? Math.max(0,1-3*k) : Math.max(0,3*k-2);
                }
                offset+=length;
            });
            if(t<1)frame=requestAnimationFrame(move);
        }
        move(start);
    }

    function ringSlices(rows, total, nested=false) {
        let offset = nested ? -fanSpan/2 : 0;
        return rows.map((row, index) => {
            const length = (nested ? fanSpan : 100) * row.paid / total;
            const angle = (offset + length / 2) * Math.PI / 50;
            const x = 150 + 116 * Math.cos(angle);
            const y = 150 + 116 * Math.sin(angle);
            const value = nested ? detailPercent(row) : percent(length);
            const hidden=nested && length<fanLabelMin;
            const label = nested ? (length>0 && value.length<=5 && (!hidden || lens?.wide[index]>=5)
                ? `<text transform="translate(${x} ${y}) rotate(90)" dy=".34em" style="opacity:${hidden?0:1}">${escapeHtml(value)}</text>` : '') : length>=minLabelShare
                ? `<text transform="translate(${x} ${y}) rotate(90)" dy=".34em">${escapeHtml(value)}</text>` : '';
            const slice = `<circle data-area="${nested ? index+firstPart : index}" cx="150" cy="150" r="116"
                pathLength="100" stroke-dasharray="${length} ${nested ? 100-length : 100}" stroke-dashoffset="${-offset}" />`;
            offset += length;
            const lift = nested ? 9 : 6;
            const attrs = (nested ? '' : `class="slice-${index}" `) +
                `style="${nested ? '--slice:'+tone(index)+';' : ''}--lift-x:${lift*Math.cos(angle)}px;--lift-y:${lift*Math.sin(angle)}px"`;
            return `<g ${attrs}>${slice}${label}</g>`;
        }).join('');
    }

    function drawRing(open=false, animate=false) {
        gesture=null;
        center.classList.remove('show-part');
        const group=data.groups.find(item=>item.rest);
        const expanded=Boolean(open && group?.paid>0);
        cancelAnimationFrame(frame);
        lens=expanded ? makeLens(data.rows.slice(firstPart),group.paid) : null;
        chart.classList.remove('reading-small');
        chart.classList.toggle('fan-open',expanded);
        ring.innerHTML=expanded ? ringSlices(data.rows.slice(firstPart),group.paid,true)
            : ringSlices(data.groups,data.totals.paid);
        if(!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if(!expanded){
            ring.animate([{opacity:.3},{opacity:1}],{duration:220});
            return;
        }
        // A fatia original termina em 12h. Ampliar mantendo as proporções.
        const ratio=share(group)/fanSpan;
        const duration=530;
        ring.querySelectorAll('circle').forEach(part=>{
            const size=parseFloat(part.getAttribute('stroke-dasharray'));
            const start=Number(part.getAttribute('stroke-dashoffset'));
            part.animate([
                {strokeDashoffset:String((start+fanSpan/2)*ratio),strokeDasharray:size*ratio+' '+(100-size*ratio),stroke:'var(--c5)'},
                {strokeDashoffset:String(start),strokeDasharray:size+' '+(100-size),stroke:'var(--slice)'}
            ],{id:'fan-opening',duration,easing:'cubic-bezier(.25,.75,.22,1)'});
        });
        ring.querySelectorAll('text').forEach(t=>t.style.opacity!=='0' && t.animate([{opacity:0,offset:.55},{opacity:1}],{duration,id:'fan-opening'}));
    }

    function breakdown() {
        return `<div class="sub-intro"><p class="lens-note">Fatias menores ampliadas para leitura.</p><p>Deslize ou use as setas. Toque na porcentagem do centro para abrir os detalhes.</p>
            <p>Percentuais sobre o total pago pela ${issuer} em ${data.year}.</p></div>` +
            data.rows.slice(5).map((row,i)=>areaButton(row,i+5,true)).join('');
    }

    function areaButton(row, index, nested=false) {
        const current = data.split && unit === 'share' ? perHundred(row) : formatMoney(row.paid);
        const action = row.rest ? 'aria-expanded="false" aria-controls="' + prefix + 'city-others"' : 'aria-haspopup="dialog"';
        const pct = data.split ? escapeHtml(nested ? detailPercent(row) : percent(share(row))) : '';
        const accessible = data.split ? `aria-label="${escapeHtml(row.name)}, ${current}, ${pct} dos pagamentos"` : '';
        const color = nested ? `style="--slice:${tone(index-5)}"` : '';
        return `<button type="button" class="area-row ${!data.split || unit === 'total' ? 'full-amount' : ''} slice-${Math.min(index, 5)}" data-area="${index}" ${action} ${accessible} ${color}>
            <span class="area-name">${escapeHtml(row.name)}</span>
            <b>${current}${data.split && (nested || share(row)<minLabelShare) ? `<small class="area-share">${pct}</small>` : ''}</b>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>`;
    }

    function amounts() {
        const { rows, groups, split } = data;
        const insight = el('city-insight');
        if (split) {
            const leading = groups[0];
            const destination = council ? leading.name.charAt(0).toLowerCase() + leading.name.slice(1) : leading.name;
            insight.innerHTML = unit === 'share'
                ? `De cada R$ 100 pagos pela ${issuer} em ${data.year}, <strong>${perHundred(leading)}</strong> foram para <strong>${escapeHtml(destination)}</strong>.`
                : `Pagamentos registrados em ${data.year}. Selecione uma ${category} para ver os detalhes.`;
        } else {
            insight.textContent = rows.length ? 'A lista não permite calcular as proporções com segurança. Veja os valores disponíveis por ' + category + '.'
                : 'Não há pagamentos por ' + category + ' disponíveis para este ano.';
        }
        if(split) insight.insertAdjacentHTML('beforeend','<small class="ring-hint">Deslize para explorar. Toque na porcentagem do centro para abrir.</small>');
        mode.hidden = !split;
        el('rounding-note').hidden = !split;
        el('rounding-note').textContent = unit === 'share' ? 'Valores e percentuais arredondados. A soma pode variar um pouco.' : 'Os percentuais são arredondados.';
        mode.querySelectorAll('button').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.unit === unit)));
        el('city-split').classList.toggle('no-ring', !split);
        el('finance-ranking-list').innerHTML = (split ? groups : rows).map((row,i)=>areaButton(row,i)).join('');
        const more = el('city-others');
        more.hidden = true;
        const group = split && groups.find(item => item.rest);
        more.innerHTML = group ? breakdown() : '';
        if(chart.classList.contains('fan-open') && split) drawRing();
        centerLabel(-1);
    }

    function receipt(kind, row) {
        const revenue=kind==='revenue';
        const evidence=data.archive ?? (typeof portalCheck==='undefined' ? null : portalCheck[(council?'camara':'PMJ')+data.year]);
        const source=row && council ? evidence?.actions : evidence?.[kind];
        if (council && evidence?.statement) {
            const label = revenue ? 'Transferências Financeiras Recebidas (II)' : row?.title || 'TOTAL (XIV)';
            const amount = revenue ? data.income : row ? row.paid : data.totals.paid;
            const location = revenue ? 'Página 1 · Balanço financeiro · Exercício atual' : 'Página 2 · Balanço orçamentário · Despesas pagas';
            return `<section class="proof">
                <h3>${revenue?'Repasses recebidos':'Despesas pagas'}</h3>
                <strong>${formatMoney(amount)}</strong>
                <p>${location}</p><p>Procure a linha “${escapeHtml(label)}”.</p>
                ${!revenue && !row ? '<p>Somamos pessoal e encargos sociais, outras despesas correntes e investimentos. O resultado confere com o total pago.</p>' : ''}
                <a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">Abrir balanço de ${data.year} (PDF) ↗</a>
                <details><summary>Identificação do arquivo</summary><p>SHA-256</p><code>${source.sha256}</code></details>
            </section>`;
        }
        const entries=source?.rows || [];
        const found=row ? entries.filter(r=>r.label===row.title) : [];
        const value=row ? row.paid : revenue ? data.income : data.totals.paid;
        const reference=row ? (found.length===1 ? found[0].paid : null) : source?.value;
        const diff=Number.isFinite(value)&&Number.isSafeInteger(reference) ? Math.round(value*100)-reference : null;
        const section=revenue?'Receitas':'Despesas';
        const url=council ? 'https://transparencia.jundiai.sp.leg.br/'+(revenue?'receita':'despesas')+'/por-classificacao-orcamentaria/' :
            'https://web21.cijun.sp.gov.br/PMJ/YC/'+section+'/ClassificacaoOrcamentaria';
        const group=row&&council?'Ação':'Secretaria';
        const label=row?.title || (revenue ? (council?'TOTAL GERAL DAS RECEITAS':'TOTAL RECEITA ORÇAMENTÁRIA') :
            council?'CÂMARA MUNICIPAL':'Todas as secretarias');
        const summed=!row&&!council&&!revenue;
        const title=revenue?'Quanto entrou':row?'Pagamento da área':'Quanto foi pago';
        const status=summed && data.archive && source.byAction.differences.includes('paid')?'Consultas divergentes':diff===null?'Sem comparação disponível':diff!==0?'Valores diferentes':summed?'Soma confere':'Valor confere';
        const when=source ? new Date(source.time).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) : '';
        const cash=n=>n==null?'Indisponível':formatMoney(n/100);
        const field=(name,v)=>`<div class="proof-row"><span>${name}</span><b>${escapeHtml(v)}</b></div>`;
        return `<section class="proof">
            <h3>${title}</h3>
            <strong class="proof-state ${diff===0 && status!=='Consultas divergentes'?'matched':''}">${status}</strong>
            ${field('Painel',value==null?'Indisponível':formatMoney(value))}
            ${field(summed?'Soma das linhas do portal':'Linha do portal',cash(reference))}
            ${summed && data.archive && diff===0 ? '' : field('Diferença absoluta',cash(diff===null?null:Math.abs(diff)))}
            ${summed && data.archive ? `${field('Por ação no Portal',cash(source.byAction.totals.paid))}
                ${field('Diferença entre consultas',cash(Math.abs(reference-source.byAction.totals.paid)))}
                ${source.byAction.differences.includes('budget') ? `<p>A dotação orçamentária diverge entre consultas. Essa diferença não entra no total pago.</p>
                    ${field('Dotação por área',cash(source.totals.budget))}
                    ${field('Dotação por ação',cash(source.byAction.totals.budget))}
                    ${field('Diferença na dotação',cash(Math.abs(source.totals.budget-source.byAction.totals.budget)))}` : ''}
                <a target="_blank" rel="noopener noreferrer" href="${escapeHtml(source.byAction.url)}">Ver as ${source.byAction.count} ações no Portal ↗</a>` : ''}
            ${diff!==null&&diff!==0?'<p>Confira as datas das duas consultas antes de interpretar a diferença.</p>':''}
            <p>${summed?'Somamos a coluna “Pago” de cada secretaria, em centavos. A soma não confirma que o portal publicou todas as despesas.':revenue?(council?'A Câmara usa o total geral, incluindo receitas extraorçamentárias.':'A Prefeitura usa a receita orçamentária, sem os valores extraorçamentários.'):'Usamos somente a coluna “Pago”. Valores empenhados e liquidados não são somados a ela.'}</p>
            ${summed&&entries.length?`<details><summary>Ver a soma das ${entries.length} secretarias</summary>${entries.map(r=>field(escapeHtml(r.label),cash(r.paid))).join('')}</details>`:''}
            ${row&&data.split?`<p>Participação da área = ${formatMoney(row.paid)} ÷ ${formatMoney(data.totals.paid)} × 100. O gráfico arredonda o resultado.</p>`:''}
            <h4>Como encontrar no portal</h4>
            <ol><li>Abra ${section} por classificação orçamentária.</li>
            <li>Escolha ${data.year}, de janeiro a dezembro${revenue?'':', por '+group.toLowerCase()}.</li>
            <li>Procure <b>${escapeHtml(label)}</b> e confira a coluna “${revenue?'Arrecadado':'Pago'}”.</li></ol>
            <a href="${url}" target="_blank" rel="noopener noreferrer">Abrir consulta oficial ↗</a>
            ${source?`<p>Referência consultada em ${when} (Brasília). O portal pode mudar depois da coleta.</p>
            <details><summary>Dados da consulta</summary>
            <a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">Resposta atual do portal (JSON) ↗</a>
            <p>Identificador da resposta coletada (SHA-256)</p><code>${source.sha256}</code></details>`:''}
        </section>`;
    }

    function explainAccounts(){
        el('city-area').innerHTML=`<h2 id="${prefix}area-title">Confira as contas</h2>
            <p>${issuer} de Jundiaí · ${data.year}</p>
            <p>${escapeHtml(el('city-date').textContent)}. A conferência usa valores exatos e a mesma fonte pública, sem auditoria independente.</p>
            ${receipt('paid')}${receipt('revenue')}`;
        areaDialog.showModal();
        areaDialog.scrollTop=0;
    }
    el('audit-values').addEventListener('click',explainAccounts);

    function details(row) {
        const { year, split } = data;
        el('city-area').innerHTML = `
            <h2 id="${prefix}area-title">${escapeHtml(row.name)}</h2>
            <p class="area-origin">${escapeHtml(row.title)} · ${year}</p>
            ${split ? `<p>Esta ${category} representa <b>${escapeHtml(data.groups.at(-1)?.rest && data.rows.indexOf(row)>=firstPart ? detailPercent(row) : percent(share(row)))}</b> dos pagamentos registrados. Isso equivale a <b>${perHundred(row)}</b> a cada R$ 100.</p>` : ''}
            <div>${steps(row)}</div>
            <p class="area-note">São etapas da mesma despesa. Não some os três valores.</p>
            ${receipt('paid',row)}`;
        areaDialog.showModal();
        areaDialog.scrollTop = 0;
    }

    function showPeriod() {
        const now = Number(new Intl.DateTimeFormat('pt-BR',{year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date()));
        const org = council ? 'camara' : 'PMJ';
        const last = transparency.last;
        const latest = Number(el('finance-year-select')?.options[0]?.value);
        const status = el('year-status');
        status.hidden = data.year !== latest || now < 2027;
        const box = el('period-check');
        box.hidden = true;
        if (status.hidden) return;
        const current = data.year === now;
        const review = last?.time?.startsWith(String(now)) && last?.pendingYears?.[org] === 'review';
        status.textContent = current ? now + ' em andamento · Valores acumulados até a última consulta.'
            : now + (review ? ' · Conferência pendente.' : ' · Aguardando publicação oficial.') + ' Mostramos as contas de ' + data.year + '.';
        if (!current) return;
        const periods = last?.periods?.[org+now];
        if (!periods || periods.length !== 2) {
            status.textContent += last?.time?.slice(5,7) === '01'
                ? ' A comparação com janeiro do ano passado começa após o fim do mês.'
                : ' Aguardando dados comparáveis do mesmo período.';
            return;
        }
        const [before,after] = periods;
        const month = new Intl.DateTimeFormat('pt-BR',{month:'long'}).format(new Date(2000,after.month-1,15));
        const range = after.month === 1 ? 'janeiro' : 'janeiro a ' + month;
        box.hidden = false;
        box.querySelector('summary').textContent = 'Comparar ' + range + ' de ' + before.year + ' e ' + after.year;
        const line = (key,title) => {
            const a = before[key].value, b = after[key].value;
            const change = a > 0 ? ((b-a)/a).toLocaleString('pt-BR',{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:2}) : '';
            return '<h3>'+title+' '+change+'</h3>'+periods.map(p =>
                '<a target="_blank" rel="noopener noreferrer" href="'+escapeHtml(p[key].url)+'"><span>'+p.year+' ↗</span><strong>'+formatMoney(p[key].value/100)+'</strong></a>').join('');
        };
        box.querySelector('div').innerHTML = line('revenue','Receitas')+line('paid','Pagamentos')
            +'<p>Mesmos meses encerrados nos dois anos, sem correção pela inflação. Toque no valor para consultar o portal.</p>';
    }

    function render(payload) {
        const keepExpanded = data?.year === Number(payload.ano) && !el('city-others').hidden;
        data = readData(payload);
        const status=transparency.verify(data,council);
        if(status!=='ok'){
            const warning=el('finance-quality-warning');
            root.hidden=true;
            if(areaDialog.open)areaDialog.close();
            warning.hidden=false;
            warning.textContent=status==='diff'?'Divergência entre o painel e a referência. Valores em revisão. ':'Faltam dados para conferir este exercício. ';
            const explain=document.createElement('button');
            explain.type='button';
            explain.textContent='Consultar referências';
            explain.onclick=transparency.open;
            warning.append(explain);
            return;
        }
        el('finance-quality-warning').hidden = true;
        root.hidden = false;
        showPeriod();
        summary();
        if (council) showBudget();
        chart.classList.remove('fan-open');
        if (data.split) drawRing();
        else ring.replaceChildren();
        amounts();
        if (keepExpanded && data.groups.some(group => group.rest)) toggleOthers(true);
        el('steps-bars').innerHTML = steps(data.totals);
        el('city-steps').hidden = Object.values(data.totals).every(v => v === null);
        const date = new Date(data.date);
        el('city-date').textContent = data.date && !isNaN(date)
            ? 'Dados consultados em ' + date.toLocaleDateString('pt-BR') : 'Dados de ' + data.year;
    }

    // A aba pode continuar aberta durante a virada, mesmo com o celular bloqueado.
    document.addEventListener('visibilitychange', () => {
        if (data && !document.hidden) showPeriod();
    });

    function empty(year, failed = false) {
        data = null;
        root.hidden = true;
        const warning = el('finance-quality-warning');
        warning.hidden = false;
        warning.textContent = failed ? 'Não foi possível carregar as contas. Tente novamente em instantes.'
            : year ? 'Ainda não há dados da ' + issuer + ' para ' + year + '.' : 'Ainda não há dados da ' + issuer + ' disponíveis.';
    }

    el('exact-values').addEventListener('click', () => {
        exact = !exact;
        summary();
    });
    function switchUnit(event) {
        const button = event.target.closest('button[data-unit]');
        if (!button || unit === button.dataset.unit) return;
        const expanded = !el('city-others').hidden;
        const selected=ring.querySelector('.emphasis circle')?.dataset.area;
        unit = button.dataset.unit;
        amounts();
        if (expanded) toggleOthers(true);
        if(selected!==undefined) centerLabel(Number(selected));
    }
    mode.addEventListener('click',switchUnit);
    const chart = el('city-split');
    const amount=document.createElement('b');
    amount.className='slice-amount';
    center.append(amount);
    let selectedPart=-1;
    let gesture=null;

    const percentButton=document.createElement('button');
    percentButton.type='button';
    percentButton.className='percent-action';
    const figure=center.querySelector('strong');
    figure.replaceWith(percentButton);
    percentButton.append(figure);
    center.closest('.wheel').removeAttribute('aria-hidden');
    ring.setAttribute('aria-hidden','true');
    function percentageAction(index,item){
        percentButton.disabled=!item;
        percentButton.dataset.index=String(index);
        if(item)percentButton.setAttribute('aria-label',
            (item.rest?'Explorar ':'Abrir detalhes de ')+item.name+', '+figure.textContent);
        else percentButton.removeAttribute('aria-label');
    }
    percentButton.addEventListener('click',()=>{
        if(!percentButton.disabled)openArea(Number(percentButton.dataset.index),ring);
    });
    // A captura mantém o toque no elemento inicial. Calcular a fatia pelo ângulo
    // evita depender do deslocamento visual ou da largura de cada divisão.
    function trackSlice(event) {
        const rect=ring.getBoundingClientRect();
        const x=(event.clientX-rect.left)/rect.width-.5;
        const y=(event.clientY-rect.top)/rect.height-.5;
        const radius=Math.hypot(x,y);
        if(radius<.22 || radius>.62)return;
        const fan=chart.classList.contains('fan-open');
        let angle=Math.atan2(x,-y)*50/Math.PI;
        if(fan && Math.abs(angle)>fanSpan/2)return;
        if(!fan && angle<0)angle+=100;
        const rows=fan ? data.rows : data.groups;
        let end=fan ? -fanSpan/2 : 0;
        const total=fan ? data.groups.at(-1).paid : data.totals.paid;
        for(let i=fan?firstPart:0;i<rows.length;i++){
            end+=gesture.widths ? gesture.widths[i-firstPart] : (fan?fanSpan:100)*rows[i].paid/total;
            if(angle<end){
                if(gesture.index!==i){
                    gesture.index=i;
                    centerLabel(i);
                }
                return;
            }
        }
    }
    let groupTap=null;
    ring.addEventListener('pointerdown',event=>{
        groupTap=null;
        if(!event.isPrimary || event.button!==0 || !event.target.closest('circle')){
            if(gesture)gesture.group=false;
            return;
        }
        const index=Number(event.target.dataset.area);
        gesture={id:event.pointerId,index:-1,x:event.clientX,y:event.clientY,
            group:!chart.classList.contains('fan-open') && data.groups[index]?.rest};
        // Durante um deslize, não trocar o mapa de toque sob o dedo.
        if(lens)gesture.widths=lens.base.map((n,i)=>n+(lens.wide[i]-n)*lens.progress);
        event.target.setPointerCapture(event.pointerId);
        trackSlice(event);
    });
    ring.addEventListener('pointermove',event=>{
        if(gesture?.id!==event.pointerId)return;
        trackSlice(event);
        if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>8 ||
           !data.groups[gesture.index]?.rest)gesture.group=false;
    });
    function finishGesture(event){
        if(gesture?.id!==event.pointerId)return;
        if(event.type==='pointerup' && gesture.group && data.groups[gesture.index]?.rest &&
           Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<=8)groupTap=gesture.index;
        gesture=null;
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
        ring.addEventListener(type,finishGesture);
    }
    ring.addEventListener('click',event=>{
        event.stopPropagation();
        const index=groupTap;
        groupTap=null;
        if(index!==null && Number(event.target.dataset.area)===index &&
           !chart.classList.contains('fan-open') && data.groups[index]?.rest) openArea(index,ring);
    });
    function point(event) {
        if(gesture || center.contains(event.target) || event.target===ring || event.target.closest('.part-step'))return;
        if(ring.contains(event.target) && chart.classList.contains('fan-open') && event.type==='pointerover')return;
        if(chart.classList.contains('fan-open') && !event.target.closest('circle'))return;
        const target = event.target.closest('[data-area]');
        centerLabel(target ? Number(target.dataset.area) : -1);
    }
    chart.addEventListener('pointerover', point);
    ring.addEventListener('pointermove',event=>{
        if(event.pointerType==='mouse' && !gesture && chart.classList.contains('fan-open') && !ring.getAnimations({subtree:true}).some(a=>a.id==='fan-opening') && (!lens || lens.progress===Number(lens.active))) point(event);
    });
    chart.addEventListener('focusin', point);
    chart.addEventListener('pointerleave', event => {
        if(!gesture && event.pointerType==='mouse')centerLabel(-1);
    });
    chart.addEventListener('focusout', event => { if(!gesture && event.relatedTarget && event.target.matches('.area-row'))centerLabel(-1); });

    const breakdownPanel = el('city-others');
    function highlightPart(index) {
        selectedPart=index;
        const pos=index-firstPart;
        focusSmall(pos);
        const group=data.groups.at(-1);
        const row=pos>=0 ? data.rows[index] : null;
        center.classList.toggle('show-part',Boolean(row));
        center.querySelector('strong').textContent=row ? detailPercent(row) : percent(share(group));
        percentageAction(index,row);
        const name=row && /^SECR\. MUN\./i.test(row.title)
            ? 'Secretaria '+(/^SECR\. MUN\. DA /i.test(row.title)?'da ':'de ')+row.name : row?.name;
        center.querySelector('span').textContent=row ? name : group.name;
        amount.textContent=unit==='share' ? perHundred(row || group) : formatMoney((row || group).paid);
        ring.querySelectorAll('g').forEach((g,i)=>{
            g.classList.toggle('dim',pos>=0 && i!==pos);
            g.classList.toggle('emphasis',i===pos);
        });
        breakdownPanel.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('pointed',i+5===index));
    }
    for(const type of ['pointerover','pointerleave','focusin','focusout']){
        breakdownPanel.addEventListener(type,event=>{
            if(!chart.classList.contains('fan-open'))return;
            const part=event.type==='focusout' ? null : event.target.closest('[data-area]');
            highlightPart(part ? Number(part.dataset.area) : -1);
        });
    }

    // Navegação por uma área de cada vez.
    for(const direction of [-1,1]){
        const step=document.createElement('button');
        step.type='button';
        step.className='part-step';
        step.textContent=direction===1?'›':'‹';
        step.setAttribute('aria-label',direction===1?'Próxima fatia':'Fatia anterior');
        step.addEventListener('click',()=>{
            const count=data.rows.length-firstPart;
            const start=selectedPart<firstPart ? (direction===1?-1:0) : selectedPart-firstPart;
            highlightPart(firstPart+(start+direction+count)%count);
            step.setAttribute('aria-description',center.textContent);
        });
        const list=el('finance-ranking-list');
        if(direction===1)list.after(step);
        else list.before(step);
    }

    function toggleOthers(open, animate=false) {
        breakdownPanel.hidden = !open;
        const button=el('finance-ranking-list').querySelector('[aria-expanded]');
        button.setAttribute('aria-expanded',String(open));
        drawRing(open,animate);
        const caption=button.querySelector('.area-name');
        caption.textContent=open?'Voltar ao gráfico completo':data.groups.at(-1).name;
        if(open){
            button.dataset.original=button.getAttribute('aria-label');
            button.setAttribute('aria-label',caption.textContent);
        }else button.setAttribute('aria-label',button.dataset.original);
        centerLabel(-1);
    }

    root.addEventListener('click', event => {
        const target = event.target.closest('[data-area]');
        if (!target) return;
        openArea(Number(target.dataset.area),target);
    });
    function openArea(index,target){
        const more = el('city-others');
        const isPart=chart.classList.contains('fan-open') && ring.contains(target);
        if (data.split && data.groups[index]?.rest && !more.contains(target) && !isPart) {
            toggleOthers(more.hidden,true);
            if(chart.getBoundingClientRect().top<0) chart.scrollIntoView({block:'start',behavior:'instant'});
            return;
        }
        details(data.rows[index]);
    }
    return { render, empty };
}

const transparency = (function central(){
    const sourceHistory = typeof portalRuns === 'undefined' ? [] : portalRuns;
    const sources = typeof portalCheck === 'undefined' ? {} : portalCheck;
    const last = sourceHistory.at(-1);
    const reviewed = new Map();
    const label = key => (key.startsWith('PMJ')?'Prefeitura':'Câmara')+' · '+key.slice(-4);
    const stamp = t => new Date(t).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
    const money = n => formatMoney(n/100);
    const chip = (tone, text) => `<span class="seal ${tone}">${text}</span>`;
    const hub = document.getElementById('transparency');
    function recordSection(){
        if(typeof recordAudit==='undefined')return '<p>Verificação dos registros indisponível.</p>';
        const {documents,legislature:l,time,mandate:m}=recordAudit;
        const labels={licitacao:'Licitações',contrato:'Contratos e empenhos',receita_classificacao:'Receitas',despesa_secretaria:'Despesas por secretaria'};
        const line=(text,n)=>`<div class="proof-row"><span>${text}</span><b>${n.toLocaleString('pt-BR')}</b></div>`;
        const offline=chip('error','Conferência pendente')+' Mantivemos o recorte anterior para consulta.';
        return `<p>Última tentativa em ${stamp(time)}. A consulta cobre a prévia local. O banco online pode ter outros registros.</p>
            <h4>Catálogo da prévia</h4>
            ${documents?`${chip('pass','Campos conferidos')} ${documents.reduce((sum,d)=>sum+d.count,0).toLocaleString('pt-BR')} registros
            ${Object.entries(labels).map(([kind,name])=>line(name,documents.filter(d=>d.kind===kind).reduce((s,d)=>s+d.count,0))).join('')}
            <p>Comparamos os dados de identificação e objeto nas licitações, fornecedor, empenho e valor nos contratos e valores por rubrica ou secretaria nas contas. Linhas repetidas com os mesmos campos entram uma vez.</p>`:offline}
            <h4>Atividade dos vereadores</h4>
            ${l?`${recordAudit.parliamentChecked ? chip('error','Atualização pendente')+' Última consulta à Câmara em '+stamp(recordAudit.parliamentChecked)+'. Arquivos anteriores conferidos.' : chip('pass','Registros conferidos')+(recordAudit.localChecked?' Câmara consultada em '+stamp(recordAudit.localChecked)+'.':'')} ${l.members} mandatos
            ${line('Projetos em primeira autoria',l.bills)}${line('Coautorias',l.co)}
            ${line('Indicações e requerimentos',l.requests)}
            ${line('Chamadas de abertura',l.sessions)}${line('Listas nominais',l.votes)}
            ${l.unreported!=null?`<p>Em ${l.unreported} listas, todos aparecem como “Não informado”, inclusive em adiamentos e retiradas de pauta. Listas com informação parcial · ${l.partial||0}. Só comparamos votos registrados.</p>`:''}
            <p>Comparamos autoria e número das matérias, ementas disponíveis, chamadas e votos individuais. Os projetos e pedidos cobrem 01/01/2025 a 24/12/2026. Das votações de 2025 e 2026, ${l.unnamed||0} sem nomes ficaram fora.</p>`:offline}
            <h4>Mesa, comissões e despesas</h4>
            ${m?`<p>Consulta em ${stamp(m.time)}. Cada linha é conferida separadamente.</p>
            ${line('Mesa de 2025–2026 · cargos',m.board||'Pendente')}
            ${line('Eleição de 2027–2028 · cargos',m.election||'Pendente')}
            ${line('Comissões permanentes em 24/12/2026',m.committees?.groups||'Pendente')}
            ${line('Participações nas permanentes',m.committees?.seats??'Pendente')}
            ${line('Outras participações registradas',m.committees?.other??'Pendente')}
            ${line('Folha bruta de novembro de 2026 · vereadores',m.payroll||'Pendente')}
            ${line('Adiantamentos em nome de vereador',m.advances?.count??'Pendente')}
            ${m.advances?`<p>Das ${m.advances.pages} prestações consultadas em 2025 e 2026, conferimos os valores das que identificam vereador como destinatário. Em cada uma, o utilizado mais o devolvido corresponde ao recebido.</p>`:''}`:offline}
            <p>${chip('partial','Revisão separada')} O custo total por gabinete, os resumos, os temas, a execução das leis e os dados eleitorais do TSE ficam fora desta verificação automática.</p>
            <details><summary>Histórico dos registros</summary>${[...recordRuns].reverse().map(r=>`<p>${stamp(r.time)} · ${r.parliamentChecked?'Câmara pendente · ':''}${r.ok?(r.parliamentChecked?'Catálogo conferido':'Conferência concluída'):'Verificação pendente'} · ${r.added} inclusões e ${r.updated} atualizações no catálogo.</p>`).join('')}</details>`;
}
    function verify(data,council){
        const key=(council?'camara':'PMJ')+data.year;
        const source=data.archive ?? sources[key];
        const fields=['paid','checked','booked'];
        const value=x=>Number.isFinite(x)?Math.round(x*100):null;
        let status='ok';
        if(!source || data.income===null || !data.rows.length || fields.some(f=>data.totals[f]===null)) status='missing';
        else {
            const rows=(source.actions||source.paid).rows;
            const matched=new Set();
            const rowMatches=data.allRows.every(r=>{
                const ref=rows.find(e=>e.label===r.title);
                if(!ref||matched.has(r.title))return false;
                matched.add(r.title);
                return (!council || value(r.allocation)===ref.budget) && fields.every(f=>value(r[f])===ref[f]);
            });
            if(!rowMatches || data.declaredConflict || value(data.income)!==source.revenue.value ||
                (council && value(data.budget)!==source.paid.rows[0].budget) ||
                rows.some(r=>!matched.has(r.label)) ||
                fields.some(f=>value(data.totals[f])!==source.paid.rows.reduce((s,r)=>s+r[f],0) ||
                    value(data.totals[f])!==data.rows.reduce((s,r)=>s+value(r[f]),0))) status='diff';
        }
        reviewed.set(key,status);
        return status;
    }
    function open(){
        const order=Object.keys(sources).sort((a,b)=>b.slice(-4)-a.slice(-4)||b.localeCompare(a));
        const failed=last && last.status!=='ok';
        const warning=failed?`<p class="hub-alert">${last.status==='blocked'?'Consulta inconsistente':'Consulta indisponível'} em ${stamp(last.time)}. Mantivemos a última referência válida.</p>`:'';
        const sourceRows=order.map(key=>{
            const s=sources[key],city=key.startsWith('PMJ'), seen=reviewed.get(key);
            const lines=(s.actions||s.paid).rows;
            const detail=(title,ref,text,partial)=>`<div class="hub-entry"><div>${title} ${partial?chip('partial','Parcial'):chip('pass','Conferido')}</div>
                <b>${money(ref.value)}</b><small>${text} · ${stamp(ref.time)}</small>
                <a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener noreferrer">Consultar dados atuais (JSON) ↗</a></div>`;
            return `<details class="hub-year" ${key===order[0]?'open':''}><summary>${label(key)}</summary>
                ${seen==='diff'?chip('error','Divergência no painel · publicação bloqueada'):seen==='missing'?chip('partial','Dados insuficientes no painel'):''}
                ${detail('Pagamentos',s.paid,city?'Soma de '+lines.length+' secretarias'+(s.paid.byAction?' comparada a '+s.paid.byAction.count+' ações do mesmo portal':', sem total independente'):'Total da Câmara comparado às ações',city)}
                ${city && s.paid.byAction ? `<a href="${escapeHtml(s.paid.byAction.url)}" target="_blank" rel="noopener">Conferir por ação da Prefeitura ↗</a>` : ''}
                ${detail('Receitas',s.revenue,city?'Somente orçamentárias':'Total geral, incluindo extraorçamentárias',false)}
                <details><summary>Linhas que compõem os pagamentos</summary>
                ${lines.map(r=>`<div class="proof-row"><span>${escapeHtml(r.label)}</span><b>${money(r.paid)}</b></div>`).join('')}
                ${s.actions?`<a href="${escapeHtml(s.actions.url)}" target="_blank" rel="noopener">Ver ações da Câmara ↗</a>`:''}</details></details>`;
        }).join('');
        document.getElementById('hub-content').innerHTML=`
            <p>Veja de onde vêm os números e o que conseguimos verificar. Horários de Brasília.</p>
            ${warning}
            <div class="hub-legend">
                <div>${chip('pass','Conferido')} Valor da linha oficial na coleta indicada.</div>
                <div>${chip('partial','Parcial')} A soma confere, mas falta um total independente ou há dados incompletos.</div>
                <div>${chip('error','Divergência')} Valores incompatíveis ficam fora dos gráficos até revisão.</div>
            </div>
            <h3>Referências financeiras</h3>
            <p>Janeiro a dezembro de cada exercício. O ano em curso ainda pode mudar. A conferência usa a própria fonte pública.</p>
            ${sourceRows||'<p>Nenhuma referência disponível.</p>'}
            <a class="hub-download" href="data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({consultas:sources,historico:sourceHistory,registros:typeof recordAudit==='undefined'?null:recordAudit,verificacoes:typeof recordRuns==='undefined'?[]:recordRuns},null,2))}" download="conferencia-jundiai.json">Baixar referências e histórico (JSON) ↓</a>
            <details class="hub-year"><summary>Histórico de conferências</summary>
            ${[...sourceHistory].reverse().map(run=>`<div class="hub-entry"><b>${run.status==='initial'?'23 → 24/12/2026':stamp(run.time)}</b>
                ${run.status==='offline'?'Fonte indisponível. Mantivemos a coleta anterior.':run.status==='blocked'?'Inconsistência. Atualização bloqueada.':run.changes.length?run.changes.map(c=>`<span>${label(c.key)} · ${({paid:'Pagamentos',revenue:'Receitas',booked:'Empenhos',checked:'Liquidações',budget:'Dotação'})[c.mode]}<br>${money(c.before)} → ${money(c.after)}</span>`).join(''):'Totais de receita e pagamento sem alteração.'}</div>`).join('')||'Histórico indisponível.'}</details>
            <details class="hub-year"><summary>Documentos e vereadores ${typeof recordAudit!=='undefined' && (!recordAudit.documents || !recordAudit.legislature || recordAudit.parliamentChecked)?chip('error','Revisão pendente'):''}</summary>
            <p>Os documentos têm data de coleta própria. Um contrato pode aparecer em vários empenhos. Não somamos o valor do contrato repetido.</p>
            <p>Projetos e votações vêm da Câmara. Presença considera a abertura das sessões ordinárias. A classificação por assunto é uma estimativa. Uma lei vinculada não comprova execução.</p>
            ${recordSection()}
            <a href="https://jundiai.sp.leg.br/atividade-legislativa/relatorio" target="_blank" rel="noopener">Relatórios da Câmara ↗</a> ·
            <a href="https://dadosabertos.tse.jus.br/dataset/candidatos-2024" target="_blank" rel="noopener">Dados eleitorais ↗</a></details>
            <section class="hub-report"><h3>Encontrou uma diferença?</h3>
            <p>Informe o órgão, o ano, o valor no painel e a fonte. O formulário abre no GitHub e exige uma conta. A mensagem será pública se você decidir enviá-la. Não inclua dados pessoais.</p>
            <a target="_blank" rel="noopener noreferrer" href="https://github.com/aj1no/fiscaliza-jundiai/issues/new?title=${encodeURIComponent('Correção de dados do painel')}&body=${encodeURIComponent('Órgão e ano — \nIndicador ou documento — \nValor exibido — \nValor na fonte — \nLink oficial — \nData da consulta e filtros — \n')}">Preparar pedido de correção ↗</a></section>`;
        hub.showModal();
        hub.scrollTop=0;
    }
    document.getElementById('sources-checks').addEventListener('click',open);
    return {verify,open,last};
})();
const cityAccounts = createAccounts('tab-prefeitura');
const councilAccounts = createAccounts('council-finance');
