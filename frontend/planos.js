(() => {
    const panel=document.getElementById('management-home').parentElement;
    if(!panel || typeof planosDados==='undefined')return;
    const root=document.createElement('section');
    root.id='planos';
    panel.append(root);
    const esc=escapeHtml;
    const arquivo=location.protocol==='file:'?'Fiscaliza-Niagara/frontend/plano-governo-2025-2028.pdf':'plano-governo-2025-2028.pdf';
    const ppa='https://transparencia.jundiai.sp.gov.br/wp-content/uploads/PPA_LEI-N-10.423-DE-05-DE-NOVEMBRO-DE-2025.pdf';
    const link=(url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
    const actions=planosDados.ppa.items;
    const proposals=planosDados.plano.items;
    const news='https://jundiai.sp.gov.br/noticias/';
    // Associações editoriais. As publicações descrevem a execução relatada pelo próprio órgão.
    const reviews=[
        [33,'Promover ações nos bairros','Microchipagem nos bairros','Ação relatada',
         'Em março, a Prefeitura registrou 287 animais atendidos na sede do DEBEA e na região do Retiro, todos com microchip.',
         'O total reúne os dois locais. A publicação não separa os atendimentos de cada bairro.',
         news+'2026/03/30/jundiai-atende-mais-de-280-animais-em-marco-com-castracao-e-microchipagem/','Prefeitura · 30/03/2026',2031],
        [49,'Ampliar a oferta de vagas','Mais vagas em creches','Entrega parcial relatada',
         'A Prefeitura informou que entregou a ampliação da EMEB Amélia Lima Lopes, na Vila Esperança. Em agosto, a nova EMEB Helena Galimberti ainda estava em obras.',
         'As 446 vagas anunciadas incluíam duas escolas e mais de uma faixa etária. Falta comparar as matrículas de 0 a 3 anos antes e depois.',
         news+'2026/08/16/escola-da-gente-amplia-investimentos-em-infraestrutura-escolar-e-fortalece-atendimento-a-populacao-com-novas-unidades-e-melhorias/','Prefeitura · 16/08/2026',2787],
        [129,'Diminuir o intervalo','Menos espera pelo ônibus','Medida anunciada',
         'A Prefeitura anunciou reforço na linha 974 nos dias úteis e na 579 aos sábados.',
         'Para medir a mudança, precisamos dos intervalos efetivos antes e depois, por linha e horário.',
         news+'2026/10/15/linhas-579-e-974-terao-mais-onibus-e-novos-horarios-a-partir-de-segunda-feira-19/','Prefeitura · 15/10/2026',2744],
        [100,'Realizar divulgação focada','Divulgação da tarifa social da DAE','Falta comprovação',
         'A DAE divulgou o benefício e descreveu a inclusão automática de famílias pelo Cadastro Único.',
         'A proposta fala em divulgação dirigida ao público elegível. A publicação não comprova o alcance dessa campanha.',
         'https://daejundiai.com.br/2026/09/tarifa-social-da-dae-ja-beneficia-24-mil-familias-e-garante-desconto-de-ate-50-na-conta/','DAE · setembro de 2026'],
        [129,'Estudar a criação do bilhete','Estudo de passe mensal ilimitado','Falta comprovação',
         'O compromisso é estudar um passe mensal com preços diferenciados fora dos horários de pico.',
         'Precisamos localizar o estudo ou seu protocolo. Mesmo um parecer contrário pode comprovar que a análise foi feita.']
    ].map(([page,start,title,status,result,missing,url,source,code])=>{
        const item=proposals.find(x=>x.page===page && x.text.startsWith(start));
        const action=actions.find(x=>x.text.startsWith(code+' '));
        const review={item,title,status,result,missing,url,source,action};
        if(item)item.review=review;
        return review;
    }).filter(r=>r.item);
    const glossary=[
        ['Plano de governo','O que foi proposto na eleição?','São as propostas apresentadas pela candidatura. Estudar uma obra, iniciar a construção e entregar a obra são compromissos diferentes.'],
        ['PPA','O que a cidade planeja para quatro anos?','O Plano Plurianual organiza programas, ações e metas. O mandato atual vai de 2025 a 2028. Em 2025 ainda valia o PPA anterior. O novo cobre 2026 a 2029.'],
        ['LDO','Quais são as prioridades do próximo ano?','A Lei de Diretrizes Orçamentárias orienta a elaboração do orçamento anual e define prioridades e metas fiscais.'],
        ['LOA','Quanto pode ser gasto no ano?','A Lei Orçamentária Anual estima quanto vai entrar e autoriza despesas. A previsão pode mudar ao longo do ano.'],
        ['Execução','O que aconteceu com o dinheiro?','No empenho, o governo reserva parte do orçamento. Na liquidação, confere o que o fornecedor entregou e quanto deve. No pagamento, transfere o dinheiro.'],
        ['Meta física','O que chegou à população?','É a quantidade prevista de um produto ou serviço. Para conferir uma creche, por exemplo, compare as vagas previstas com as abertas na mesma faixa etária. Pagar a obra, por si só, não comprova que ela abriu.']
    ];
    root.innerHTML=`
    <div class="plan-content"><h3>O que saiu do papel?</h3>
    <p>Gustavo Martinelli e Ricardo Benassi · Mandato de 2025 a 2028</p>
    <details class="plan-guide"><summary>Entenda o caminho do orçamento</summary>
    ${glossary.map(([name,q,a])=>`<h4>${name} · ${q}</h4><p>${a}</p>`).join('')}
    ${link('https://jundiai.sp.gov.br/ppa/','PPA')} · ${link('https://transparencia.jundiai.sp.gov.br/financeiro/orcamentos-e-contas/lei-de-diretrizes-orcamentarias-ldo/','LDO')} · ${link('https://transparencia.jundiai.sp.gov.br/sobre/glossario/','Glossário municipal')}</details>
    <div class="plan-switch">${['Balanço','Plano de governo','Metas do PPA'].map((s,i)=>`<button type="button" data-mode="${i}">${s}</button>`).join('')}</div>
    <p data-description></p>
    <div class="plan-filter"><input type="search" aria-label="Pesquisar nos planos" placeholder="Busque por assunto ou palavra"><select aria-label="Filtrar resultados"></select></div>
    <p role="status"></p><div data-results></div><button type="button" data-more>Ver mais</button>
    <details class="plan-guide"><summary>Fontes e critérios de avaliação</summary>
    <p>Revisão de 27/12/2026. O balanço é uma seleção manual. Uma notícia da Prefeitura registra o que o órgão informou. Para fechar o balanço do mandato, é preciso verificar o prazo, o local e o resultado em documentos de execução. A falta de prova deixa o item em aberto.</p>
    <p>O índice busca trechos extraídos automaticamente. Pode haver quebras de texto ou subtítulos. As relações com o PPA são temáticas. Uma ação pode atender a várias propostas. As metas são as da lei original, sujeitas a revisão.</p>
    <p>${link(arquivo,'Plano da candidatura · PDF')} · ${link('https://dadosabertos.tse.jus.br/dataset/candidatos-2024','TSE · Candidatos 2024')}<br>Propostas de governo de SP · 2024SP250002117767_01.pdf</p>
    <small>SHA-256 · ${planosDados.plano.sha256}</small>
    <p>${link(ppa,'PPA · Lei 10.423/2025, anexo IV')}</p><small>SHA-256 · ${planosDados.ppa.sha256}</small></details></div>`;
    const el=s=>root.querySelector(s);
    const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const source=x=>link(arquivo+'#page='+x.page,'Plano de governo · pág. '+x.page);
    function goals(x){
        return `<h4>${esc(x.text.toLocaleLowerCase('pt-BR'))}</h4><p>${esc(x.metric.toLowerCase())} · ${esc(x.unit.toLowerCase())}</p>
        <div class="plan-years">${x.targets.map((v,i)=>`<span>${2026+i}<b>${esc(v.replace(/,00$/,''))}</b></span>`).join('')}</div>
        ${link(ppa+'#page='+x.page,'PPA · pág. '+x.page)}`;
    }
    function assessment(r){
        return `<span class="plan-tag">${r.status}</span><h4>${r.title}</h4><p>${r.result}</p>
        ${r.url?link(r.url,r.source):''}<p><b>O que falta conferir?</b> ${r.missing}</p>
        <details><summary>Proposta original${r.action?' e meta relacionada':''}</summary>
        <p>${esc(r.item.text)}</p>${source(r.item)}
        ${r.action?'<p>Esta ação do PPA agrupa serviços. A meta abaixo não mede sozinha o cumprimento da proposta.</p>'+goals(r.action):''}</details>`;
    }
    const input=el('input'), select=el('select'), more=el('[data-more]');
    let mode,limit;
    function render(reset=true){
        limit=reset?8:limit+8;
        const query=fold(input.value.trim());
        const list=[reviews,proposals,actions][mode].filter(x=>{
            const filter=mode===0?x.status:mode===1?x.theme:x.unit;
            if(select.value && select.value!==filter)return false;
            return fold([x.title,x.text,x.theme,x.metric,x.result,x.item?.text,x.item?.theme,x.missing].join(' ')).includes(query);
        });
        el('[role=status]').textContent=list.length===0?'Nenhum resultado. Tente outra palavra ou filtro.':list.length===1?'1 resultado':list.length+' resultados';
        el('[data-results]').innerHTML=list.slice(0,limit).map(x=>`<article>${mode===0?assessment(x):mode===2?goals(x):
            `<span class="plan-tag">${esc(x.theme)}</span><p>${esc(x.text)}</p>${source(x)}
            ${x.review?'<details><summary>Abrir avaliação</summary>'+assessment(x.review)+'</details>':'<small>Sem avaliação individual</small>'}`}</article>`).join('');
        more.hidden=list.length<=limit;
    }
    function change(i){
        mode=i;
        el('h3').textContent=['O que saiu do papel?','Plano de governo','Planejamento da cidade'][i];
        el('h3 + p').textContent=i===2?'Metas municipais · PPA de 2026 a 2029':'Gustavo Martinelli e Ricardo Benassi · Mandato de 2025 a 2028';
        root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.mode===i)));
        el('[data-description]').textContent=[
            'Acompanhamos '+reviews.length+' propostas até agora. Este recorte não representa o desempenho geral do governo.',
            proposals.length+' trechos marcados no plano eleitoral. Alguns são subtópicos de uma mesma proposta.',
            actions.length+' ações da lei original de 2026 a 2029. Os números são metas previstas para cada ano. A execução ainda precisa ser conferida.'
        ][i];
        const opts=[reviews.map(r=>r.status),proposals.map(x=>x.theme),actions.map(x=>x.unit)][i];
        select.replaceChildren(new Option(['Todas as situações','Todos os temas','Todas as unidades'][i],''));
        for(const value of [...new Set(opts)].sort())select.add(new Option(value,value));
        input.value='';
        render();
    }
    root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>change(+b.dataset.mode));
    input.oninput=select.onchange=()=>render();
    more.onclick=()=>render(false);
    change(0);
})();
