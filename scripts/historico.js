(() => {
    const root = document.getElementById('historico');
    function councilAccountsFor(year) {
        const archive = councilYears[year];
        if (!archive) throw new Error('Exercício da Câmara indisponível');
        const line = r => ({
            descricao:r.label, dotacao:r.budget/100, total_pago:r.paid/100,
            total_empenhado:r.booked/100, total_liquidado:r.checked/100
        });
        return {
            ano:year, archive, metadados:{data_ultima_coleta:archive.paid.time},
            receita:{total_arrecadado:archive.revenue.value/100},
            despesa:line(archive.paid.rows[0]),
            acoes:archive.actions.rows.map(line)
        };
    }
    root.accounts = (year,council=false) => {
        if (council) return councilAccountsFor(year);
        const source = historicYears.find(r=>r.year===year);
        if (!source) throw new Error('Exercício indisponível');
        const rows = source.areas.map(([label, paid, booked, checked])=>({label,paid,booked,checked}));
        const {paid,revenue} = source;
        const payments = r => ({
            total_pago:r.paid/100, total_empenhado:r.booked/100, total_liquidado:r.checked/100
        });
        return {
            ano:year, metadados:{gerado_em:paid.time},
            archive:{revenue,paid:{...paid,rows}},
            receitas:{total_arrecadado:revenue.value/100},
            despesas:payments(paid.totals),
            secretarias:rows.map(r=>({secretaria:r.label,url_origem:paid.url,...payments(r)}))
        };
    };
    const portraitPath = new URL('prefeitos/', document.currentScript?.src || document.baseURI);
    function adjustedValue(value,year) {
        const denominator = BigInt(historicPrices.sums[year]);
        const cents = BigInt(value)*BigInt(historicPrices.sums[historicPrices.base]);
        return Number((cents+denominator/2n)/denominator);
    }
    root.renderCouncilTrend = box => {
        const rows = [2021,2022,2023,2024,2025,2026].map(year=>({
            year, paid:(councilYears[year] || portalCheck['camara'+year]).paid
        }));
        box.innerHTML = `<div class="money-mode" role="group" aria-label="Valores dos pagamentos da Câmara">
            <button type="button">Corrigido pelo IPCA</button><button type="button">Valor original</button></div>
            <p class="trend-caption" role="status"></p><div class="annual-payments"></div>
            <p>Em 2021 e 2022, usamos o balanço anual. Desde 2023, usamos o total pago no Portal. Toque no ano para conferir a fonte.</p>`;
        const buttons = box.querySelectorAll('button');
        function show(corrected) {
            const series = rows.filter(r=>!corrected || r.year<=historicPrices.base).map(r=>({
                ...r, value:corrected ? adjustedValue(r.paid.value,r.year) : r.paid.value
            }));
            const max = Math.max(...series.map(r=>r.value));
            buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(corrected===(i===0))));
            box.querySelector('.trend-caption').textContent = corrected
                ? 'Pagamentos em reais de 2025. O parcial de 2026 aparece em Valor original.'
                : 'Valores da época, sem correção pela inflação. 2026 ainda é parcial.';
            box.querySelector('.annual-payments').innerHTML = series.map(r=>`
                <div><a href="${escapeHtml(r.paid.url)}" target="_blank" rel="noopener noreferrer">${r.year} ↗</a>
                <b>${formatMoney(r.value/100)}${r.year===2026?' · parcial':''}</b>
                <span><i style="width:${100*r.value/max}%"></i></span></div>`).join('');
        }
        buttons.forEach((btn,i)=>btn.onclick=()=>show(i===0));
        show(true);
    };
    root.renderSeries = () => {
        const flagged = r => r?.paid.byAction?.differences?.includes('paid');
        const originals = historicYears.concat([2025, 2026].map(year => {
            const row = portalCheck['PMJ' + year];
            return {year, revenue:row.revenue, paid:row.paid, lines:row.paid.rows.length};
        }));
        const money = value => (value/100).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
        const compact = value => value < 1e11 ? 'R$ '+(value/1e8).toLocaleString('pt-BR',{maximumFractionDigits:1})+' mi' : 'R$ ' + (value/1e11).toFixed(2).replace('.', ',') + ' bi';
        const modes = ['revenue','paid'];
        let corrected = true;
        const base = historicPrices.base;
        const adjusted = originals.filter(r=>r.year<=base).map(r=>{
            const row = {...r};
            for (const key of modes) {
                row[key] = {...r[key], value:adjustedValue(r[key].value,r.year)};
            }
            return row;
        });
        let data = adjusted;
        let mode = 'revenue';
        const terms = [2005,2009,2013,2017,2021,2025];
        const mayors = {
            fossen: 'Ary Fossen',
            haddad: 'Miguel Haddad',
            bigardi: 'Pedro Bigardi',
            machado: 'Luiz Fernando Machado',
            martinelli: 'Gustavo Martinelli'
        };
        const byTerm = {2005:'fossen',2009:'haddad',2013:'bigardi',2017:'machado',2021:'machado',2025:'martinelli'};
        function showMayor(select) {
            const key = byTerm[select.value];
            const card = select.closest('label');
            if (card.dataset.mayor === key) return;
            card.dataset.mayor = key;
            const current = Number(select.value) === 2025 && new Date().getFullYear() <= 2028;
            card.classList.toggle('in-office',current);
            const img = card.querySelector('img');
            img.hidden = false;
            img.onerror = () => { img.hidden = true; };
            img.src = new URL(key+'.jpg', portraitPath).href;
            card.querySelector('.mayor-name').textContent = mayors[key];
        }
        const options = year => terms.map(start =>
            `<option value="${start}" ${year===start?'selected':''}>${start}–${start+3}</option>`).join('');
        root.innerHTML = `<div class="plan-content">
            <h3>Jundiaí ao longo do tempo</h3>
            <p>Acompanhe a evolução das contas da Prefeitura desde 2003.</p>
            <div class="plan-switch"><button type="button" aria-pressed="true">Arrecadação</button>
            <button type="button" aria-pressed="false">Pagamentos</button></div>
            <div class="plan-switch price-switch" role="group" aria-label="Correção pela inflação">
                <button type="button" aria-pressed="true">Corrigido pelo IPCA</button>
                <button type="button" aria-pressed="false">Valor original</button>
            </div>
            <div class="price-status" role="status"></div>
            <div class="trend-nav">
                <button type="button" aria-label="Ano anterior">‹</button>
                <div class="trend-value" aria-live="polite"></div>
                <button type="button" aria-label="Próximo ano">›</button>
            </div>
            <small><span class="trend-units"></span></small>
            <div class="trend-chart">
                <svg aria-hidden="true" width="100%" height="188"></svg>
                <input type="range" min="0" max="${data.length-1}" value="${data.length-1}" aria-label="Ano do gráfico" aria-describedby="trend-help">
            </div>
            <small id="trend-help">Deslize pelo gráfico ou use as setas para ver cada ano.</small>
            <small class="trend-period"></small>
            <small class="trend-diff"></small>
            <button type="button" class="price-method" aria-haspopup="dialog">Como corrigimos pela inflação?</button>
            <h4 class="trend-compare">Comparar mandatos</h4>
            <p>Compare o mesmo ano de dois mandatos. A lista começa em 2005 porque faltam os dados de 2001 e 2002.</p>
            <div class="periods">
            ${[2021,2025].map((year,i)=>`<label>
                <span class="mayor-frame"><img alt="" width="72" height="72"></span>
                <span class="mayor-name"></span>
                <select aria-label="Mandato ${i?'B':'A'}">${options(year)}</select>
            </label>`).join('')}</div>
            <p class="history-note"></p>
            <div class="annual" aria-live="polite"></div>
            <details class="history-guide"><summary>Como fizemos a comparação?</summary>
            <p>Para estimar o poder de compra em reais de 2025, multiplicamos o total original pela média dos 12 números-índice mensais do IPCA de 2025 e dividimos pela média do ano escolhido. Arredondamos o resultado em centavos.</p>
            <p>É uma aproximação anual. As entradas e saídas variam ao longo dos meses e os preços ao consumidor podem mudar de forma diferente dos custos da Prefeitura.</p>
            <p><a href="https://sidra.ibge.gov.br/tabela/1737" target="_blank" rel="noopener noreferrer">IPCA nacional · IBGE, tabela 1737 ↗</a><small>Variável 2266 · Consulta em ${historicPrices.date.split('-').reverse().join('/')}</small></p>
            <p>Fotos da <a href="https://galeriadeprefeitos.jundiai.sp.gov.br/" target="_blank" rel="noopener">Galeria de Prefeitos ↗</a> e da <a href="https://jundiai.sp.gov.br/casa-civil/prefeito/" target="_blank" rel="noopener">Casa Civil ↗</a>.</p>
            <p>Para cada ano, usamos a receita orçamentária arrecadada e somamos os pagamentos por secretaria. Mudanças na organização da Prefeitura podem afetar os totais.</p>
            <p>A diferença percentual usa o valor do mandato A como base. Só comparamos anos encerrados. Um valor maior, por si só, não indica melhora no serviço.</p>
            <p>De 2003 a 2024, usamos consultas históricas. Para 2025 e 2026, usamos a mesma referência da aba Prefeitura. Abra cada ano para conferir os valores e a consulta.</p></details>
            <details class="all-years"><summary>Todos os anos · 2003 a 2026</summary><div></div></details>
        </div>`;
        const [first, second] = root.querySelectorAll('select');
        const buttons = root.querySelectorAll('.plan-switch:not(.price-switch) button');
        const plot = root.querySelector('.annual');
        function source(row) {
            const entry = row[mode];
            const url = officialSourceUrl(entry.url);
            const date = entry.time.slice(0,10).split('-').reverse().join('/');
            const original = originals.find(r=>r.year===row.year)[mode].value;
            return `<div class="history-proof"><strong>${row.year} · ${money(entry.value)}</strong>
                ${corrected?`<small>Em reais de 2025 · Original no Portal: ${money(original)}</small>`:''}
                ${mode==='paid' && flagged(row)?`<small>Totais originais divergentes. Por secretaria, ${money(original)}. Por ação, ${money(entry.byAction.totals.paid)}. <a href="${escapeHtml(entry.byAction.url)}" target="_blank" rel="noopener noreferrer">Ver ações ↗</a></small>`:''}
                <small>${mode==='paid'?row.lines+' linhas de despesas':'Total da receita orçamentária'} · Consulta em ${escapeHtml(date)}</small>
                ${url?`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Conferir no Portal ↗</a>`:''}
                <details><summary>Identificação do arquivo</summary><small>SHA-256 · ${escapeHtml(entry.sha256)}</small></details></div>`;
        }
        const trend = root.querySelector('.trend-chart');
        const slider = trend.querySelector('input');
        const graph = trend.querySelector('svg');
        const readout = root.querySelector('.trend-value');
        const [prev, next] = root.querySelectorAll('.trend-nav button');
        const partial = row => row.year === 2026;
        function drawTrend() {
            const i = Number(slider.value);
            const row = data[i];
            const value = row[mode].value;
            const last = data[i-1]?.[mode].value;
            const label = mode === 'paid' ? 'Pagamentos' : 'Arrecadação';
            const year = row.year + (partial(row) ? ' · parcial' : '');
            const change = last && !partial(row)
                ? ((value / last - 1) * 100).toLocaleString('pt-BR', {signDisplay:'exceptZero', maximumFractionDigits:1}) + '% em relação a ' + data[i-1].year
                : partial(row) ? 'Consulta em ' + row[mode].time.slice(0,10).split('-').reverse().join('/') : 'Início da série';
            readout.innerHTML = `<b>${year}</b><strong>${money(value)}</strong><small>${change}</small>`;
            slider.setAttribute('aria-valuetext', (corrected ? 'Em reais de 2025, ' : 'Sem correção, ') + label + ' em ' + year + ', ' + money(value) + ', ' + change);
            prev.disabled = i === 0;
            next.disabled = i === data.length - 1;
            const width = trend.clientWidth;
            if (!width) return;
            const top = Math.ceil(Math.max(...data.map(r=>r[mode].value))/1e11);
            const x = j => 20 + j * (width - 40) / (data.length - 1);
            const y = billions => 158 - 140 * billions / top;
            const points = data.map((r,j)=>[x(j),y(r[mode].value / 1e11)]);
            const end = data.length - (corrected ? 1 : 2);
            const line = points.filter((_,j)=>!partial(data[j])).join(' ');
            graph.setAttribute('viewBox',`0 0 ${width} 188`);
            graph.innerHTML = `
                <defs><linearGradient id="trend-fill" x2="0" y2="1">
                  <stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>
                </linearGradient></defs>
                ${Array.from({length:top+1},(_,v)=>`<path d="M20 ${y(v)}H${width-20}" stroke="var(--line)"/>
                  <text x="3" y="${y(v)+4}">${v}</text>`).join('')}
                <polygon points="${x(0)},158 ${line} ${x(end)},158" fill="url(#trend-fill)"/>
                <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
                <path d="M${x(i)} ${points[i][1]}V158" stroke="var(--ink)" stroke-dasharray="3 4"/>
                ${points.map(([cx,cy],j)=>`
                  ${i===j?`<circle cx="${cx}" cy="${cy}" r="10" fill="currentColor" opacity=".2"/>`:''}
                  <circle cx="${cx}" cy="${cy}" r="${i===j?6:partial(data[j])?4.5:3.5}" stroke-width="2"
                    fill="${partial(data[j])?'var(--paper)':'currentColor'}" stroke="${i===j?'var(--ink)':partial(data[j])?'currentColor':'var(--paper)'}"/>
                  ${(j%(width<450?6:4)===0 && j<=data.length-(width<450?5:3)) || j===data.length-1 ? `<text x="${cx}" y="180" text-anchor="middle">${data[j].year}${partial(data[j])?'*':''}</text>`:''}`).join('')}`;
        }
        slider.oninput = drawTrend;
        prev.onclick = () => { slider.stepDown(); drawTrend(); };
        next.onclick = () => { slider.stepUp(); drawTrend(); };
        new ResizeObserver(drawTrend).observe(trend);
        const prices = root.querySelectorAll('.price-switch button');
        prices.forEach((button,i)=>button.onclick=()=>{
            corrected = i===0;
            prices.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
            data = corrected ? adjusted : originals;
            slider.max = data.length-1;
            draw();
        });
        function draw() {
            const status = corrected ? 'Valores corrigidos pela inflação (IPCA) em reais de 2025' : 'Valores originais, sem correção pela inflação';
            root.querySelector('.price-status').textContent = status;
            root.querySelector('.trend-units').textContent = 'Em bilhões de reais';
            root.querySelector('.trend-period').textContent = corrected
                ? 'Para ver o parcial de 2026, escolha “Valor original”.'
                : '* O círculo aberto mostra 2026 ainda em andamento.';
            const warnings = data.filter(flagged).map(r=>r.year);
            root.querySelector('.trend-diff').textContent = mode==='paid' && warnings.length
                ? 'Em '+warnings.join(', ')+', a soma por ação difere da soma por secretaria usada aqui. Consulte os valores originais em “Valores e fontes”.' : '';
            root.querySelector('.history-note').textContent = status + (corrected ? '. Apenas anos encerrados.' : '. 2026 é parcial.');
            root.querySelector('.all-years summary').textContent = 'Valores e fontes · 2003 a ' + data[data.length-1].year;
            drawTrend();
            for (const select of [first,second]) {
                showMayor(select);
                for (const option of select.options) option.disabled = option.value === (select===first?second:first).value;
            }
            const pairs = [0,1,2,3].map(i => [first,second].map(s => data.find(r=>r.year===Number(s.value)+i)));
            const maximum = Math.max(...pairs.flat().filter(Boolean).map(row=>row[mode].value));
            const bar = (r,i) => `<div class="history-bar side-${i}"><b>${r.year}</b>
                <span><i style="width:${r[mode].value*100/maximum}%"></i></span>
                <strong>${compact(r[mode].value)}</strong></div>`;
            plot.innerHTML = pairs.map(([a,b],i) => {
                if (!a || !b) return '';
                const partial = [a,b].some(r=>r.year===2026);
                const pct = (b[mode].value/a[mode].value-1)*100;
                const diff = pct.toLocaleString('pt-BR',{maximumFractionDigits:1,minimumFractionDigits:1,signDisplay:'exceptZero'})+'%';
                return `<section><div class="history-title"><h4>${i+1}º ano</h4><b>${partial?'2026 parcial':diff+' em '+b.year}</b></div>
                    ${bar(a,0)}${bar(b,1)}
                    ${mode==='paid' && [a,b].some(flagged)?'<small>Há diferença entre as consultas do Portal. Usamos a soma por secretaria.</small>':''}
                    <details><summary>Valores exatos e fontes</summary>${source(a)}${source(b)}</details></section>`;
            }).join('');
            root.querySelector('.all-years div').innerHTML=data.map(source).join('');
        }
        for (const select of [first,second]) select.onchange=draw;
        buttons.forEach((button,i)=>button.onclick=()=>{
            mode=modes[i];
            buttons.forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
            draw();
        });
        draw();
    };
})();
