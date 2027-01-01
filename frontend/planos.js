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
         'Em março de 2026, a Prefeitura registrou 287 animais atendidos na sede do DEBEA e na região do Retiro, todos com microchip.',
         'O total reúne os dois locais. A publicação não separa os atendimentos de cada bairro.',
         news+'2026/03/30/jundiai-atende-mais-de-280-animais-em-marco-com-castracao-e-microchipagem/','Prefeitura · 30/03/2026',2031],
        [49,'Ampliar a oferta de vagas','Mais vagas em creches','Entrega parcial relatada',
         'A Prefeitura informou que entregou a ampliação da EMEB Amélia Lima Lopes, na Vila Esperança. Em agosto de 2026, a nova EMEB Helena Galimberti ainda estava em obras.',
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
    // Recorte editorial de 2026. A dotação inicial cobre a ação inteira.
    const examples=[
        [2787,'Vagas em creches','Ampliar as vagas em creches e recorrer à rede particular, se necessário, com acompanhamento municipal.',
         'gestão de vagas na educação infantil I e II','36.075.000',179,'O indicador não conta novas vagas em creches.',
         'A ampliação incluiu berçário e salas de atividades. As 446 vagas anunciadas somam as duas escolas e incluem crianças de até 5 anos.'],
        [2744,'Intervalo dos ônibus','Reduzir o tempo entre as viagens de ônibus.',
         'operação e fiscalização do transporte coletivo','291.700',171,'O indicador não mede o tempo de espera pelo ônibus.',
         'O reforço anunciado foi de um ônibus a mais por linha nos dias indicados. O anúncio não confirma a redução da espera.'],
        [2031,'Microchipagem de animais','Levar a identificação de animais por microchip aos bairros.',
         'atividades do Departamento de Bem-Estar Animal','1.500.000',165,'O indicador não conta animais microchipados.',
         'A equipe realizou mutirões gratuitos de castração e identificação de cães e gatos.']
    ].map(([code,title,proposal,area,budget,page,limit,how])=>({
        code,title,proposal,area,budget,page,limit,how,
        review:reviews.find(r=>r.action?.text.startsWith(code+' '))
    })).filter(x=>x.review);
    const uploads='https://transparencia.jundiai.sp.gov.br/wp-content/uploads/';
    function example(x){
        const r=x.review, action=r.action;
        const target=action.targets[0].replace(/,00$/,'');
        const stages=[
            ['Plano de governo','O que foi proposto?',x.proposal,source(r.item)],
            ['PPA','Como a cidade planejou essa área?',
             'A ação '+x.code+' trata de '+x.area+'. A meta de 2026 é de '+target+' pacotes de serviços. '+esc(x.limit),
             link(ppa+'#page='+action.page,'PPA 2026–2029 · pág. '+action.page)],
            ['LDO','Como foram definidas as prioridades?',
             'Em 2026, a Lei de Diretrizes Orçamentárias remeteu ao PPA a definição das metas e prioridades da cidade. Por isso, a meta acima vem do PPA.',
             link(uploads+'LEI-10358-LDO-1.pdf#page=16','LDO 2026 · art. 44, pág. 16')],
            ['LOA','Quanto foi autorizado?',
             '<strong>R$ '+x.budget+'</strong> no orçamento inicial de 2026 para toda a ação '+x.code+'. Esse valor não indica quanto foi pago nem quanto custou esta proposta.',
             link(uploads+'LOA_2026.pdf#page='+x.page,'LOA 2026 · pág. '+x.page)],
            ['Execução','O que a Prefeitura informou?',
             '<span class="plan-tag">'+esc(r.status)+'</span><br>'+esc(r.result)+' '+esc(x.how),link(r.url,r.source)],
            ['Meta física','Como conferir o resultado?',esc(r.missing),'']
        ];
        return stages.map(([name,q,text,ref])=>`<div class="plan-step"><small>${name}</small><h4>${q}</h4><p>${text}</p>${ref}</div>`).join('');
    }
    root.innerHTML=`
    <div class="plan-content"><h3>O que saiu do papel?</h3>
    <p>Gustavo Martinelli e Ricardo Benassi · Mandato de 2025 a 2028</p>
    ${examples.length?`<details class="plan-guide plan-cases"><summary>Da proposta ao resultado em Jundiaí</summary>
    <p>Acompanhe exemplos de 2026. A relação com o orçamento é por tema. Uma mesma ação pode atender a várias propostas.</p>
    <label>Escolha um exemplo<select data-example>${examples.map((x,i)=>`<option value="${i}">${esc(x.title)}</option>`).join('')}</select></label>
    <div data-stages></div></details>`:''}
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
    const picker=el('[data-example]');
    if(picker){
        const showExample=()=>{el('[data-stages]').innerHTML=example(examples[Number(picker.value)]);};
        picker.onchange=showExample;
        showExample();
    }
    const input=el('input'), select=el('.plan-filter select'), more=el('[data-more]');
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
