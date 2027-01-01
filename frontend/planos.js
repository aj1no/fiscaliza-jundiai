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
        [15, "Criar planos de capacitação aos servidores, de", "Formação de servidores", "Ação relatada",
         "De janeiro a agosto de 2025, a Escola de Gestão Pública realizou 230 cursos e eventos de aperfeiçoamento para servidores municipais.",
         "Conferir o plano de formação, o número de servidores distintos e os resultados no atendimento.",
         news+"2025/10/07/capacitacao-de-servidores-cresce-e-egp-jundiai-registra-avanco-nos-indicadores/", "Prefeitura · 07/10/2025", null,
         "Criar planos de capacitação para melhorar o atendimento ao cidadão."],
        [21, "Subvenção do Seguro Agrícola;", "Seguro agrícola", "Programa relatado",
         "Em agosto de 2026, a Prefeitura descreveu o reembolso de parte do valor do seguro para culturas como o pêssego, conforme as regras dos editais.",
         "Verificar quantos produtores receberam o reembolso e os valores efetivamente pagos.",
         news+"2026/08/23/entre-flores-e-frutos-pessego-colore-as-propriedades-rurais-de-jundiai/", "Prefeitura · 23/08/2026", 2053,
         "Ajudar produtores a pagar o seguro das lavouras.", "201.000", 218],
        [27, "Aumentar o programa de Recâmbio, ou seja, forn", "Retorno à cidade de origem", "Ação relatada",
         "A assistência social informou mais de 1.200 recâmbios em 2026. O serviço auxilia no retorno e na retomada de vínculos familiares.",
         "Comparar os atendimentos com o mesmo período anterior. O total de recâmbios não indica quantas pessoas diferentes foram atendidas.",
         news+"2026/12/30/balanco-2026-assistencia-social-amplia-rede-de-protecao-e-fortalece-politicas-de-inclusao-em-jundiai/", "Prefeitura · 30/12/2026", 2110,
         "Ampliar o apoio à volta de pessoas em situação de rua ao município de origem.", "2.076.400", 207],
        [37, "Desenvolver o programa “Conecta Cultura Jovem”", "Jovens na programação cultural", "Ação relacionada",
         "O balanço de 2026 cita o Conecta Jovem. Jovens participaram da escolha e da realização de oficinas e mostras artísticas.",
         "Confirmar se é o programa previsto no plano, quais atividades ofereceu e quantos jovens participaram.",
         news+"2026/12/30/balanco-2026-cultura-investe-em-formacao-artistica-valoriza-talentos-e-amplia-acesso-da-populacao-as-artes/", "Prefeitura · 30/12/2026", 2411,
         "Criar o Conecta Cultura Jovem para aproximar a juventude da música, da dança e de outras atividades culturais.", "400.000", 229],
        [42, "Dar continuidade e melhorar o Plano de Requali", "Moradia no Centro", "Proposta em discussão",
         "Em setembro de 2026, o grupo Centro da Gente discutiu com moradores e lojistas uma proposta de incentivos fiscais para recuperar imóveis e ampliar a moradia.",
         "Verificar a aprovação dos incentivos e quantas moradias passaram a ser ocupadas.",
         news+"2026/09/18/gt-centro-avanca-em-proposta-de-incentivos-fiscais-para-estimular-ocupacao-e-revitalizacao-da-regiao-central/", "Prefeitura · 18/09/2026", 2161,
         "Recuperar imóveis e incentivar a ocupação residencial da região central.", "1.124.000", 165],
        [57, "Reorganizar e ampliar a política de bolsas de", "Bolsas para atletas", "Medida anunciada",
         "Em dezembro de 2026, a Prefeitura anunciou a previsão de regulamentar a Bolsa de Excelência Esportiva e abrir inscrições no início de 2027.",
         "Conferir decreto, edital e beneficiários. É preciso verificar se o benefício inclui bolsas de estudo.",
         news+"2026/12/26/balanco-2026-do-futebol-a-bocha-esporte-de-jundiai-atende-10-mil-pessoas-em-26-diferentes-modalidades/", "Prefeitura · 26/12/2026", null,
         "Reorganizar e ampliar a oferta de bolsas de estudo para atletas."],
        [64, "Manter o orçamento em equilíbrio, para assegur", "Equilíbrio das contas", "Falta comprovação",
         "No balanço de dezembro, a Prefeitura projetou receita de cerca de R$ 4,6 bilhões para 2026 e relatou controle de despesas.",
         "Comparar receitas realizadas e despesas do mesmo exercício no balanço orçamentário encerrado. Uma projeção de receita não comprova equilíbrio.",
         news+"2026/12/28/balanco-2026-jundiai-encerra-2026-com-nota-a-em-gestao-fiscal-controle-das-contas-publicas-e-capacidade-de-investimentos/", "Prefeitura · 28/12/2026", 2126,
         "Manter receitas e despesas em equilíbrio para evitar déficit.", "9.952.000", 150],
        [67, "Adotar uma política de transparência total, of", "Acesso às informações públicas", "Medida anunciada",
         "Em novembro de 2026, a Prefeitura informou que estava implantando um portal para reunir informações sobre os conselhos municipais.",
         "Conferir se o portal funciona, quais conselhos publicam documentos e se as informações estão acessíveis. Esse é só um aspecto da proposta.",
         news+"2026/11/26/jundiai-tera-portal-para-facilitar-o-acesso-as-informacoes-dos-conselhos-municipais/", "Prefeitura · 26/11/2026", null,
         "Oferecer informações públicas claras e acessíveis a todos."],
        [70, "Continuar com campanhas de doação de agasalhos", "Campanha de inverno", "Ação relatada",
         "O Fundo Social informou a arrecadação de 21 mil agasalhos na campanha de 2026 e a compra e distribuição de outras 5 mil peças novas para crianças e adolescentes.",
         "Conferir a distribuição dos itens arrecadados, as entidades atendidas e a entrega de cobertores.",
         news+"2026/12/22/balanco-2026-fundo-social-fortalece-rede-de-solidariedade-e-amplia-oportunidades-em-jundiai/", "Prefeitura · 22/12/2026", 2622,
         "Manter campanhas de doação de agasalhos e cobertores para famílias e entidades de acolhimento.", "315.200", 128],
        [78, "Garantir que os idosos tenham ofertas de ativi", "Atividade física perto de casa", "Ação relacionada",
         "Em dezembro de 2026, a Secretaria de Esporte relatou a participação de atletas idosos no programa Esporte Maior e em competições.",
         "Mapear locais, horários e vagas por bairro. A participação de atletas não demonstra cobertura perto da casa de todos.",
         news+"2026/12/04/atletas-de-jundiai-sao-vice-campeoes-nos-jogos-da-melhor-idade/", "Prefeitura · 04/12/2026", 2176,
         "Oferecer atividades físicas e preventivas para pessoas idosas perto de onde moram.", "62.400", 235],
        [80, "Aproximar os jovens do Conselho da Juventude n", "Participação no Conselho da Juventude", "Ação relatada",
         "O Conselho da Juventude e a Prefeitura organizaram o Mês da Juventude. Em agosto de 2026, uma oficina reuniu cerca de 52 aprendizes da Guardinha e 150 jovens do CIEE.",
         "Consultar as atas para identificar quais propostas chegaram ao conselho e que encaminhamento receberam.",
         news+"2026/08/31/jovens-ocupam-espacos-e-participam-da-construcao-de-novas-politicas-em-jundiai/", "Prefeitura · 31/08/2026", null,
         "Aproximar os jovens do conselho municipal para participar da elaboração de políticas públicas."],
        [82, "Ampliar as atividades de educação ambiental, a", "Visitas à Serra do Japi", "Programa relatado",
         "Em junho de 2026, a Fundação Serra do Japi descreveu vivências para escolas, aulas de campo e visitas institucionais na reserva.",
         "Comparar o número de visitas e de participantes com anos anteriores para medir a ampliação.",
         news+"2026/06/13/serra-do-japi-promove-experiencias-de-educacao-ambiental-para-aproximar-populacao-da-conservacao-da-natureza/", "Prefeitura · 13/06/2026", 8576,
         "Ampliar as visitas organizadas e a educação ambiental no Conhecer para Preservar.", "3.000", 282],
        [93, "Articular com o Governo Estadual o atendimento", "Delegacia da Mulher 24 horas", "Início de atendimento relatado",
         "Segundo a Prefeitura, a Delegacia de Defesa da Mulher iniciou o atendimento 24 horas em 23 de dezembro de 2026, em parceria com o Governo do Estado.",
         "Conferir com a Polícia Civil a continuidade dos plantões, inclusive aos fins de semana.",
         news+"2026/12/23/ddm-inicia-funcionamento-24-horas-em-jundiai-e-fortalece-atuacao-integrada-de-protecao-as-mulheres/", "Prefeitura · 23/12/2026", null,
         "Articular com o Governo do Estado o atendimento da Delegacia da Mulher durante todo o dia."],
        [105, "Promover a inauguração e operação de UPAs com", "Funcionamento das UPAs", "Ação relacionada",
         "No comunicado de fim de ano de 2026, a Prefeitura informou funcionamento de 24 horas na UPA Vetor Oeste.",
         "Identificar quais unidades foram inauguradas no mandato e conferir tempos de espera e indicadores de atendimento. O horário de uma unidade não demonstra expansão.",
         news+"2026/12/29/confira-o-que-abre-e-fecha-em-jundiai-no-feriado-de-ano-novo-2/", "Prefeitura · 29/12/2026", 2187,
         "Inaugurar e colocar em operação unidades de pronto atendimento com qualidade.", "131.771.200", 193],
        [114, "Aumentar a atuação da Ronda nas escolas públic", "Ronda nas escolas públicas", "Ação relatada",
         "Em julho de 2026, a Guarda relatou rondas no entorno das escolas municipais nos horários de entrada e saída e apoio a atividades e passeios.",
         "Comparar escolas atendidas, frequência e horas de ronda antes e depois, incluindo a rede estadual.",
         news+"2026/07/06/ronda-escolar-da-guarda-municipal-de-jundiai-protecao-carinho-e-proximidade-com-as-familias/", "Prefeitura · 06/07/2026", 2211,
         "Ampliar a presença da Guarda Municipal nas escolas públicas.", "3.482.200", 224],
        [121, "Limpar e conservar córregos e canais para miti", "Limpeza de córregos e canais", "Ação relacionada",
         "Em novembro de 2026, a Prefeitura incluiu o desassoreamento de córregos e rios e a desobstrução da drenagem entre os serviços do programa Quem Ama, Cuida.",
         "Conferir as ordens de serviço, os trechos atendidos e a recorrência de alagamentos nos pontos vulneráveis.",
         news+"2026/11/03/com-frentes-de-trabalho-descentralizadas-programa-quem-ama-cuida-intensifica-manutencao-urbana/", "Prefeitura · 03/11/2026", 2704,
         "Manter córregos e canais limpos para reduzir o risco de enchentes.", "898.000", 157],
        [125, "Ampliar a oferta de Wifi em equipamentos públi", "Internet gratuita nos bairros", "Expansão relatada",
         "Em março de 2026, a CIJUN informou a ativação de 68 novos pontos gratuitos no programa Conect@do, inclusive na Praça Onofre Canedo e no Parque do Trabalhador.",
         "Verificar os pontos ativos e a ordem de instalação por bairro para avaliar se as áreas mais vulneráveis tiveram prioridade.",
         news+"2026/03/25/jundiai-amplia-rede-de-wi-fi-publico-e-reforca-conectividade-nos-espacos-publicos/", "Prefeitura · 25/03/2026", null,
         "Ampliar o Wi-Fi gratuito em locais públicos, começando pelas áreas de maior vulnerabilidade."],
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
    ].map(([page,start,title,status,result,missing,url,source,code,proposal,budget,pageLOA])=>{
        const item=proposals.find(x=>x.page===page && x.text.startsWith(start));
        const action=code && actions.find(x=>x.text.startsWith(code+' '));
        const review={item,title,status,result,missing,url,source,action,proposal,budget,pageLOA};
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
    const firstCases=[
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
    const examples=firstCases.concat(reviews.filter(r=>!firstCases.some(x=>x.review===r)).map(r=>({
        title:r.title,proposal:r.proposal||r.item.text,review:r,code:r.action?.text.split(' ')[0],
        budget:r.budget,page:r.pageLOA
    })));
    const themes=[...new Set(reviews.map(r=>r.item.theme))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const uploads='https://transparencia.jundiai.sp.gov.br/wp-content/uploads/';
    function example(x){
        const r=x.review, action=r.action;
        const target=action?.targets[0].replace(/,00$/,'');
        const stages=[
            ['Plano de governo','O que foi proposto?',esc(x.proposal),source(r.item)],
            ['PPA','Como a cidade planejou essa área?',action?
             'Ação '+x.code+' · '+esc(x.area||action.text.slice(5).toLocaleLowerCase('pt-BR'))+'.<br>Meta de 2026 · <strong>'+esc(target)+'</strong> '+esc(action.metric==='PACOTE DE SERVIÇO REALIZADO'?'pacotes de serviços':action.metric.toLowerCase())+
             (action.unit==='UNIDADE'?'':' ('+esc(action.unit.toLowerCase())+')')+'. '+esc(x.limit||'O indicador abrange toda a ação e não mede sozinho o cumprimento desta proposta.'):
             'Ainda não identificamos uma ação do PPA com vínculo suficiente para atribuir uma meta à proposta.',
             action?link(ppa+'#page='+action.page,'PPA 2026–2029 · pág. '+action.page):link(ppa,'Consultar o PPA')],
            ['LDO','Como foram definidas as prioridades?',
             'Para 2026, a Lei de Diretrizes Orçamentárias remeteu ao PPA a definição das metas e prioridades de Jundiaí.',
             link(uploads+'LEI-10358-LDO-1.pdf#page=16','LDO 2026 · art. 44, pág. 16')],
            ['LOA','Quanto foi autorizado?',x.budget?
             '<strong>R$ '+x.budget+'</strong> no orçamento inicial de 2026 para toda a ação '+x.code+'. Esse valor não indica quanto foi pago nem quanto custou esta proposta.':
             'Sem valor específico identificado para esta proposta. Isso não significa que o gasto foi zero.',
             link(uploads+'LOA_2026.pdf'+(x.page?'#page='+x.page:''),x.page?'LOA 2026 · pág. '+x.page:'Consultar a LOA 2026')],
            ['Execução','O que consta na fonte?',
             '<span class="plan-tag">'+esc(r.status)+'</span><br>'+esc(r.result)+' '+esc(x.how||''),r.url?link(r.url,r.source):''],
            ['Resultado','O que falta conferir?',esc(r.missing),'']
        ];
        return stages.map(([name,q,text,ref])=>`<div class="plan-step"><small>${name}</small><h4>${q}</h4><p>${text}</p>${ref}</div>`).join('');
    }
    const departments={
        1:'Câmara Municipal',3:'Casa Civil',4:'Comunicação',6:'Justiça e Cidadania',
        7:'Administração e Gestão de Pessoas',8:'Finanças',10:'Infraestrutura e Serviços Públicos',
        11:'Planejamento Urbano e Meio Ambiente',12:'Mobilidade e Transporte',13:'Educação',
        14:'Saúde',15:'Assistência e Desenvolvimento Social',16:'Desenvolvimento Econômico, Ciência e Tecnologia',
        17:'Agronegócio, Abastecimento e Turismo',19:'Segurança Pública',22:'Cultura',23:'Esporte e Lazer',
        24:'Governo',25:'Habitação Social',50:'IPREJUN',51:'Faculdade de Medicina de Jundiaí',
        52:'Escola Superior de Educação Física',53:'Fundação Casa da Cultura e Esportes',
        55:'Fundação Escola TVTEC',56:'CIJUN',57:'DAE · Água e Esgoto',58:'Escola de Gestão Pública',59:'Fundação Serra do Japi'
    };
    const groups=[
        ['Ações ou entregas relatadas',['Ação relatada','Programa relatado','Expansão relatada','Início de atendimento relatado','Entrega parcial relatada']],
        ['Ações relacionadas',['Ação relacionada']],
        ['Anúncios ou propostas em discussão',['Medida anunciada','Proposta em discussão']],
        ['Falta comprovação',['Falta comprovação']]
    ];
    const groupOf=r=>groups.findIndex(([,statuses])=>statuses.includes(r.status));
    const report=planosDados.rreo2026b5;
    const rreoURL=uploads+'RREO-Anexo-02-Funcao-e-Subfuncao-5o-Bimestre-5.pdf';
    const money=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const friendly=name=>name[0]+name.slice(1).toLocaleLowerCase('pt-BR');
    function execution(){
        if(!report)return '';
        const options=Object.entries(report.rows).filter(([,values])=>values[0]>0).map(([name])=>name).sort((a,b)=>a.localeCompare(b,'pt-BR'));
        return `<section class="plan-box fiscal-box">
            <small>Janeiro a outubro de 2026 · Dados parciais</small>
            <h4>Quanto do orçamento foi usado?</h4>
            <select aria-label="Área do orçamento de 2026" data-function><option value="">Município inteiro</option>${options.map(name=>`<option value="${esc(name)}">${esc(friendly(name))}</option>`).join('')}</select>
            <div data-amounts aria-live="polite"></div>
            <p>Uma despesa é liquidada quando o órgão confere os documentos e reconhece quanto deve. O pagamento pode ocorrer depois.</p>
            <details><summary>Como ler os valores</summary>
            <p>Dividimos o valor liquidado até outubro pelo orçamento anual atualizado. O total inclui a reserva de contingência. A lista mostra as áreas com orçamento positivo no relatório municipal.</p>
            <p>O relatório agrupa despesas por finalidade, como saúde e educação. Uma área pode reunir vários órgãos. O percentual não mede quantas metas foram cumpridas.</p>
            ${link(rreoURL,'Relatório municipal · 5º bimestre, anexo 2')}</details>
        </section>`;
    }
    function drawBudget(){
        if(!report)return;
        const key=el('[data-function]').value;
        const [approved,settled]=key?report.rows[key]:report.total;
        const pct=100*settled/approved;
        el('[data-amounts]').innerHTML=`<strong>${pct.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}% liquidado</strong>
            <progress aria-label="Parcela liquidada" value="${settled}" max="${approved}"></progress>
            <small>Orçamento atualizado de 2026</small><b>${money(approved)}</b>
            <small>Despesas liquidadas até outubro</small><b>${money(settled)}</b>`;
    }
    function reviewChart(){
        return `<div class="plan-box" data-chart>
            <h4>${reviews.length} propostas em ${themes.length} áreas</h4>
            <p>Toque em uma situação para filtrar o balanço.</p>
            ${groups.map(([label],i)=>{
                const count=reviews.filter(r=>groupOf(r)===i).length;
                return `<button type="button" data-group="${i}" aria-pressed="false"><span>${label}</span><b>${count}</b><progress aria-hidden="true" max="${reviews.length}" value="${count}"></progress></button>`;
            }).join('')}
            <small>O balanço cobre uma seleção do plano. Uma ação relatada pelo órgão pode atender só a uma parte da promessa.</small>
        </div>`;
    }
    root.innerHTML=`
    <div class="plan-content"><h3>O que saiu do papel?</h3>
    <p>Gustavo Martinelli e Ricardo Benassi · Mandato de 2025 a 2028</p>
    <div data-campaign>
    <div class="plan-switch">${['Balanço','Plano eleitoral'].map((s,i)=>`<button type="button" data-mode="${i}">${s}</button>`).join('')}</div>
    ${reviewChart()}
    </div>
    <div data-city hidden>
        <p>O <b>PPA</b> define metas para quatro anos. A <b>LDO</b> orienta as prioridades de cada ano e a <b>LOA</b> autoriza quanto pode ser gasto.</p>
        <details class="plan-guide"><summary>Entenda o caminho do orçamento</summary>
        ${glossary.slice(1).map(([name,q,a])=>`<h4>${name} · ${q}</h4><p>${a}</p>`).join('')}
        ${link(ppa,'PPA')} · ${link(uploads+'LEI-10358-LDO-1.pdf','LDO 2026')} · ${link(uploads+'LOA_2026.pdf','LOA 2026')} · ${link('https://transparencia.jundiai.sp.gov.br/sobre/glossario/','Glossário municipal')}</details>
        ${execution()}
        <h4>Metas do PPA por ano</h4>
        <p>Escolha a área responsável e o ano para ver o que foi planejado. Ainda não há dados de entrega conferidos por ação neste painel.</p>
        <label>Área responsável<select data-org><option value="">Todas as áreas</option>
        ${Object.entries(departments).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')).map(([k,name])=>`<option value="${k}">${esc(name)}</option>`).join('')}</select></label>
        <div class="plan-switch" role="group" aria-label="Ano das metas">${[2026,2027,2028,2029].map(y=>`<button type="button" data-year="${y}">${y}</button>`).join('')}</div>
    </div>
    ${examples.length?`<details class="plan-guide plan-cases"><summary>Da proposta ao resultado em Jundiaí</summary>
    <p>${examples.length} propostas em ${themes.length} áreas do plano. As ações do orçamento são relacionadas por tema e podem atender a mais de uma proposta.</p>
    <button type="button" data-example aria-haspopup="dialog" aria-controls="plan-options"></button>
    <dialog id="plan-options" aria-labelledby="plan-options-title">
        <div class="plan-options-head">
            <h4 id="plan-options-title">Escolha uma proposta</h4>
            <button type="button" data-dismiss aria-label="Fechar" autofocus>×</button>
        </div>
        <div class="plan-options-list"></div>
    </dialog>
    <div data-stages></div></details>`:''}
    <p data-description></p>
    <select data-theme aria-label="Área do plano de governo"><option value="">Todas as áreas</option>${themes.map(t=>`<option>${esc(t)}</option>`).join('')}</select><div class="plan-filter"><input type="search" aria-label="Pesquisar nos planos" placeholder="Busque por assunto ou palavra"><select aria-label="Filtrar resultados"></select></div>
    <p role="status"></p><div data-results></div><button type="button" data-more>Ver mais</button>
    <details class="plan-guide" data-plan-source><summary>Fontes e critérios do planejamento</summary>
    <p>As metas estão agrupadas pelo órgão responsável informado no anexo IV da lei original. Podem ocorrer revisões posteriores. Os valores financeiros vêm de um relatório separado, por finalidade da despesa.</p>
    ${link(ppa,'PPA · Lei 10.423/2025')} · ${link(rreoURL,'Execução de janeiro a outubro de 2026')}
    <small>SHA-256 do PPA · ${planosDados.ppa.sha256}</small><small>SHA-256 do relatório · ${report?.sha256||''}</small></details>
    <details class="plan-guide" data-method><summary>Fontes e critérios de avaliação</summary>
    <p>Revisão de 01/01/2027. O balanço é uma seleção manual por área. Priorizamos compromissos com resultados verificáveis. As publicações descrevem a situação na data indicada. Ações relacionadas podem ter começado em gestões anteriores. Uma notícia da Prefeitura registra o que o órgão informou. Para fechar o balanço do mandato, é preciso verificar o prazo, o local e o resultado em documentos de execução. A falta de prova deixa o item em aberto.</p>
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
        return `<small>${esc(r.item.theme)}</small><h4>${esc(r.title)}</h4>
        <p><b>Proposta</b> · ${esc(r.proposal||firstCases.find(x=>x.review===r)?.proposal||r.item.text)}</p>
        <span class="plan-tag">${esc(r.status)}</span><p>${esc(r.result)}</p>
        ${r.url?link(r.url,r.source):''}<p><b>O que falta conferir?</b> ${r.missing}</p>
        <button type="button" class="plan-open" data-detail="${examples.findIndex(x=>x.review===r)}">Ver etapas e orçamento →</button>
        <details><summary>Proposta original${r.action?' e meta relacionada':''}</summary>
        <p>${esc(r.item.text)}</p>${source(r.item)}
        ${r.action?'<p>Esta ação do PPA agrupa serviços. A meta abaixo não mede sozinha o cumprimento da proposta.</p>'+goals(r.action):''}</details>`;
    }
    const picker=el('[data-example]');
    const chooser=el('#plan-options');
    function showExample(index){
        const current=examples[index];
        picker.value=String(index);
        picker.innerHTML=`<span><small>${esc(current.review.item.theme)}</small>${esc(current.title)}</span>`;
        el('[data-stages]').innerHTML=example(current)+(current.review.action?
            `<a href="#planejamento/${current.review.action.text.split(' ')[0]}">Ver metas dessa ação no PPA →</a>`:'');
    }
    if(picker){
        const list=el('.plan-options-list');
        const choices=examples.map((x,i)=>({title:x.title,i})).sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'));
        picker.onclick=()=>{
            const selected=Number(picker.value);
            const ordered=[...choices.filter(x=>x.i===selected),...choices.filter(x=>x.i!==selected)];
            list.innerHTML=ordered.map(({i,title})=>
                `<button type="button" data-choice="${i}" aria-current="${i===selected}">${esc(title)}</button>`).join('');
            chooser.showModal();
            list.scrollTop=0;
        };
        el('[data-dismiss]').onclick=()=>chooser.close();
        list.onclick=event=>{
            const option=event.target.closest('[data-choice]');
            if(!option)return;
            showExample(Number(option.dataset.choice));
            chooser.close();
        };
        showExample(0);
    }
    el('[data-results]').addEventListener('click',event=>{
        const button=event.target.closest('[data-detail]');
        if(!button || !picker)return;
        showExample(Number(button.dataset.detail));
        const guide=picker.closest('details');
        guide.open=true;
        picker.focus({preventScroll:true});
        guide.scrollIntoView({block:'start'});
    });
    const input=el('input'), select=el('.plan-filter select'), more=el('[data-more]');
    const area=el('[data-theme]'),org=el('[data-org]');
    let mode,limit,group=-1,year=2026;
    function goalCard(x){
        const code=x.text.split(' ')[0];
        const related=examples.find(e=>e.review.action===x);
        const index=year-2026;
        const values=x.targets.map(t=>Number(t.replaceAll('.','').replace(',','.')));
        const max=Math.max(...values,1e-9);
        const unit=x.unit==='UNIDADE'?'':' · '+esc(x.unit.toLowerCase());
        const title=x.text.slice(code.length+1).toLocaleLowerCase('pt-BR');
        return `<small>${esc(departments[x.org])} · Ação ${esc(code)}</small>
            <h4>${esc(title.charAt(0).toUpperCase()+title.slice(1))}</h4>
            <p>${esc(friendly(x.metric))}${unit}</p>
            <div class="plan-target"><span>Meta de ${year}</span><strong>${esc(x.targets[index].replace(/,00$/,''))}</strong></div>
            <details><summary>Comparar metas de 2026 a 2029</summary>
            ${x.targets.map((t,i)=>`<div class="plan-trend"><span>${2026+i}</span><progress aria-hidden="true" max="${max}" value="${values[i]}"></progress><b>${esc(t.replace(/,00$/,''))}</b></div>`).join('')}
            <small>As barras comparam as metas previstas na lei original. Elas não mostram entregas.</small></details>
            ${link(ppa+'#page='+x.page,'PPA · pág. '+x.page)}
            ${related?`<p><a href="#planos/${code}">Proposta relacionada · ${esc(related.title)} →</a></p>`:''}`;
    }
    function render(reset=true){
        limit=reset?8:limit+8;
        const query=fold(input.value.trim());
        const list=[reviews,proposals,actions][mode].filter(x=>{
            if(mode===0 && ((area.value && x.item.theme!==area.value)||(group!==-1 && groupOf(x)!==group)))return false;
            if(mode===1 && select.value && x.theme!==select.value)return false;
            if(mode===2 && org.value && x.org!==Number(org.value))return false;
            return fold([x.title,x.proposal,x.text,x.theme,x.metric,x.result,x.item?.text,x.item?.theme,x.missing,departments[x.org]].join(' ')).includes(query);
        });
        root.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.group===group)));
        root.querySelectorAll('[data-year]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.year===year)));
        el('[role=status]').textContent=list.length===0?'Nenhum resultado. Tente outra palavra ou filtro.':list.length===1?'1 resultado':list.length+' resultados';
        el('[data-results]').innerHTML=list.slice(0,limit).map(x=>`<article>${mode===0?assessment(x):mode===2?goalCard(x):
            `<span class="plan-tag">${esc(x.theme)}</span><p>${esc(x.text)}</p>${source(x)}
            ${x.review?'<details><summary>Abrir avaliação</summary>'+assessment(x.review)+'</details>':'<small>Sem avaliação individual</small>'}`}</article>`).join('');
        more.hidden=list.length<=limit;
    }
    function change(i,code=''){
        mode=i;
        group=-1;
        const planning=i===2;
        el('[data-campaign]').hidden=planning;
        el('[data-chart]').hidden=i!==0;
        el('[data-city]').hidden=!planning;
        el('[data-method]').hidden=planning;
        el('[data-plan-source]').hidden=!planning;
        const guide=el('.plan-cases');
        guide.hidden=planning;
        guide.open=false;
        area.hidden=i!==0;
        area.value=org.value=select.value='';
        year=2026;
        el('h3').textContent=planning?'Planejamento da cidade':'Promessas de governo';
        el('h3 + p').textContent=planning?'Metas municipais · 2026 a 2029':'Gustavo Martinelli e Ricardo Benassi · Mandato de 2025 a 2028';
        root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.mode===i)));
        el('[data-description]').hidden=i!==1;
        el('[data-description]').textContent=proposals.length+' trechos do plano eleitoral. Alguns são partes de uma mesma proposta.';
        select.hidden=i!==1;
        input.placeholder=planning?'Assunto ou código da ação':'Busque por assunto ou palavra';
        input.setAttribute('aria-label',input.placeholder);
        input.value='';
        const idx=examples.findIndex(x=>x.review.action?.text.startsWith(code+' '));
        if(idx>=0){
            if(planning){
                org.value=String(examples[idx].review.action.org);
                input.value=code;
            }else{
                showExample(idx);
                guide.open=true;
            }
        }
        render();
        if(idx>=0)requestAnimationFrame(()=> (planning?el('[data-results]'):guide).scrollIntoView({block:'start'}));
    }
    select.replaceChildren(new Option('Todos os temas',''));
    for(const theme of [...new Set(proposals.map(x=>x.theme))].sort())select.add(new Option(theme,theme));
    if(report){
        el('[data-function]').onchange=drawBudget;
        drawBudget();
    }
    root.addEventListener('open-plans',e=>change(e.detail.mode,e.detail.code));
    root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>change(+b.dataset.mode));
    root.querySelectorAll('[data-year]').forEach(b=>b.onclick=()=>{year=+b.dataset.year;render();});
    root.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{
        group=group===+b.dataset.group?-1:+b.dataset.group;
        render();
    });
    input.oninput=select.onchange=area.onchange=org.onchange=()=>render();
    more.onclick=()=>render(false);
    change(0);
})();
