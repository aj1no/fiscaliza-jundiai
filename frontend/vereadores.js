function setupCouncilMembers() {
    const el = id => document.getElementById(id);
    const esc = escapeHtml;
    const normalize = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const kinds = ['Regras e serviços', 'Nomes de vias e locais', 'Datas e eventos', 'Reconhecimentos', 'A revisar'];
    const descriptions = [
        'Há termos ligados a direitos, obrigações, serviços ou políticas públicas. A categoria não garante benefício nem execução.',
        'A proposta dá ou muda o nome de uma rua, praça ou outro espaço público.',
        'O texto menciona o calendário do município ou uma data comemorativa municipal.',
        'Inclui declarações de utilidade pública, reconhecimentos, selos e homenagens.',
        'Faltam sinais claros para classificar o assunto com estas regras.',
    ];
    const dot = k => `<i class="kind-dot tone-${k}" aria-hidden="true"></i>`;
    const photo = p => `<img width="94" height="94" alt="" src="vereadores/${p.id}.png">`;
    const portrait = p => `<span class="member-photo">${photo(p)}</span>`;
    const profile = p => 'https://sapl.jundiai.sp.leg.br/consultas/parlamentar/parlamentar_mostrar_proc?cod_parlamentar=' + p.id;
    const proofFor = b => typeof recordAudit !== 'undefined' && recordAudit.projects?.[b.id];
    const billUrl = b => proofFor(b)?.url || 'https://sapl.jundiai.sp.leg.br/consultas/materia/materia_mostrar_proc?cod_materia=' + btoa(String(b.id));
    const lawUrl = b => 'https://sapl.jundiai.sp.leg.br/consultas/norma_juridica/norma_juridica_mostrar_proc?cod_norma=' + b.law[0];
    const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>`;
    const laws = p => p.bills.filter(b => b.law).length;
    const dialog = el('member-dialog');
    const content = el('member-content');
    const finance = el('council-finance');
    const activity = councilActivity;
    const audit = typeof recordAudit === 'undefined' ? null : recordAudit.mandate;
    const verification = key => audit?.[key]
        ? 'Conferido em ' + new Date(audit.parliamentChecked || audit.time).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}) + '.'
        : 'Conferência pendente. Os dados exibidos são da coleta anterior.';
    const {sessions, votes, requests, districts, details} = activity;
    const alpha = [...councilMembers].sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
    const indexOf = p => activity.ids.indexOf(p.id);
    const labels = ['Sim', 'Não', 'Abstenção', 'Ausente na votação', 'Na presidência', 'Não informado'];
    const presence = ['Presente na abertura', 'Ausência justificada', 'Falta na abertura'];
    const percentage = n => n.toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:1});
    const number = n => n.toLocaleString('pt-BR',{maximumFractionDigits:1});
    const money = n => n == null ? 'Sem valor disponível' : n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const shortDate = t => t ? t.split('-').reverse().join('/') : 'em aberto';
    const official = 'https://sapl.jundiai.sp.leg.br/';
    const report = 'https://jundiai.sp.leg.br/atividade-legislativa/relatorio';
    const voteReport = official+'relatorios_administrativos/votacaoNominalMaterias/votacaoNominalMaterias_novo_index_html';
    const sessionUrl = s => official+'consultas/sessao_plenaria/agenda_sessao_plen_mostrar_proc?cod_sessao_plen='+s.id+'&dat_sessao='+s.date;
    const info = new Map(alpha.map(p => {
        const records = requests.filter(r => r.owner === p.id);
        const present = sessions.filter(s => s.marks[indexOf(p)] === '0').length;
        return [p.id, {records, present, attendance:present/sessions.length, bills:p.bills.length,
            law:laws(p), co:p.co.length, seats:p.committees.length, info:records.filter(r=>r.info).length,
            suggestions:records.filter(r=>r.type==='IND').length,
            kinds:kinds.map((_,i)=>p.bills.filter(b=>b.kind===i).length/p.bills.length)}];
    }));
    const summary = p => info.get(p.id);
    const sum = fn => alpha.reduce((v,p)=>v+fn(summary(p)),0);
    const tool = el('council-tool');
    const body = el('tool-body');
    const options = (list,selected) => list.map(([value,text])=>`<option value="${esc(String(value))}" ${value===selected?'selected':''}>${esc(text)}</option>`).join('');
    const line = (label,value) => `<div class="civic-line"><span>${esc(label)}</span><b>${esc(String(value))}</b></div>`;
    const intro = message => `<p class="stats-note">${message}</p>`;
    const more = (title,html) => `<details><summary>${title}</summary>${html}</details>`;
    const meter = (value,label) => `<span class="civic-meter" aria-hidden="true"><i style="width:${value*100}%"></i></span><b>${label}</b>`;
    function xray(p) {
        const s=summary(p);
        const main=s.kinds.indexOf(Math.max(...s.kinds));
        const count=p.bills.filter(b=>b.kind===main).length;
        return `<div class="mandate-top">
            <button type="button" data-jump="attendance"><strong>${s.present} de ${sessions.length}</strong>Aberturas com presença ${meter(s.attendance,percentage(s.attendance))}</button>
            <button type="button" data-jump="requests"><strong>${s.info}</strong>Pedidos de informação<span>${number(s.suggestions)} indicações</span></button>
            <button type="button" data-jump="profile"><strong>${s.seats}</strong>Comissões permanentes<span>Perfil e histórico →</span></button>
        </div>
        <button class="method-link" type="button" data-compare>Comparar com outros vereadores →</button>
        <div class="grape-tip"><img src="marca/olho.svg" alt="" width="42" height="42"><span>O grupo mais frequente é <b>${kinds[main].toLowerCase()}</b>. São ${count} de ${s.bills} projetos, ou ${percentage(s.kinds[main])} do total.</span></div>`;
    }

    function comparisonTopic(v,topics) {
        const known=topics.get(v.bill);
        if(known && known!=='Consultar proposta')return known==='Segurança'?'Segurança pública':known;
        const text=normalize(v.text);
        const rules=[
            [/^denomina |estende a denominacao|denominac(?:ao|oes) (?:da |de )?(?:rua|avenida|praca|via)|prolongamento da rua/,'Nome de via ou espaço público'],
            [/calendario (municipal|oficial)|^institui (?:a semana|o dia) municipal/,'Datas e eventos'],
            [/utilidade publica/,'Reconhecimento público'],
            [/codigo de obras|edificacoes|permutar imovel|uso de imovel|uso do solo/,'Cidade e moradia'],
            [/previdencia|iprejun/,'Previdência'],
            [/vencimento|funcao de confianca|funcoes de confianca|quadro de pessoal|servidor|gratificac|salario|auxilio-alimentacao|funcionarios publicos|cargo[s]? de/,'Pessoal e remuneração'],
            [/or[cç]ament|credito adicional|diretrizes orcamentarias|plano plurianual|operacao de credito|securitizac/,'Orçamento e finanças'],
            [/imposto|tributari|iptu|issqn|incentivado de parcelamento/,'Impostos e taxas'],
            [/defesa civil|pancadoes|guarda municipal|seguranca publica|seguranca urbana/,'Segurança pública'],
            [/cursinhos|ensino|educacao|escolas?|creche/,'Educação'],
            [/saude|hospita|medicamento|sanitaria|odontolog|suicidio|diabetes|cancer|vacinacao|alergenicos/,'Saúde'],
            [/infancia|criancas|adolescentes|pedofilia/,'Infância e juventude'],
            [/deficiencia|acessibilidade|pessoas surdas|autismo/,'Inclusão e acessibilidade'],
            [/maus.tratos|animais|animal|caes e gatos/,'Proteção animal'],
            [/habitacao|moradia|regularizacao fundiaria|plano diretor|conselho municipal da cidade/,'Cidade e moradia'],
            [/transporte|transito|circulacao de caminhoes|mobilidade urbana/,'Transporte e mobilidade'],
            [/meio ambiente|arborizacao|residuos solidos|sustentavel/,'Meio ambiente'],
            [/guardador e lavador|comercio|emprego|empreendedor/,'Economia e trabalho'],
            [/esporte|esportivo|\bcece\b/,'Esporte'],
            [/cultura|patrimonio historico/,'Cultura'],
            [/comunicacao|transparencia|acesso a informacao|sitio eletronico|divulgacao/,'Acesso à informação'],
        ];
        return rules.find(([pattern])=>pattern.test(text))?.[1]||'Outros assuntos';
    }

    function voteCategory(v,theme) {
        const text=normalize(v.text);
        if(['Nome de via ou espaço público','Datas e eventos','Reconhecimento público'].includes(theme)||
            /^(denomina |estende a denominacao|declara de utilidade publica)|calendario (municipal|oficial)/.test(text))return 'ceremony';
        if(/vencimentos|gratificac|auxilio-alimentacao|decimo terceiro|subsidios|remuneracao|salarios/.test(text))return 'pay';
        if(theme==='Impostos e taxas'||/impostos?|iptu|taxas? municipais|issqn/.test(text))return 'tax';
        if(theme==='Orçamento e finanças'||/orcamento|credito adicional|plano plurianual|diretrizes orcamentarias/.test(text))return 'budget';
        if(['Saúde','Educação','Segurança pública','Direitos das mulheres','Inclusão e acessibilidade','Direitos do consumidor','Cidade e moradia','Infância e juventude','Proteção contra a violência','Transporte e mobilidade','Serviços e atendimento','Pessoas idosas'].includes(theme)||
            /direitos?|servicos publicos|atendimento|assistencia social/.test(text))return 'services';
        return 'other';
    }

    function compare(start) {
        const choices=[start?.id||'', ''];
        const pick=alpha.map(p=>[p.id,p.name]);
        const topics=new Map(allBills.map(b=>[b.id,b.topic]));
        const main=votes.filter(v=>/^(PL|PLC) /.test(v.ref) && v.subject==='Matéria'
            && ['Aprovado(a)','Rejeitado(a)'].includes(v.result));
        const records=main.map(v=>{
            const theme=comparisonTopic(v,topics);
            const [yes,no,abstain]=['0','1','2'].map(symbol=>v.marks.split(symbol).length-1);
            return {...v,theme,yes,no,abstain,category:voteCategory(v,theme)};
        });
        const categories=[['','Todos os tipos'],['nonCeremony','Sem homenagens, datas e nomes'],['services','Serviços públicos e direitos'],
            ['tax','Impostos e taxas'],['pay','Salários e benefícios'],['budget','Orçamento e finanças'],
            ['ceremony','Homenagens, datas e nomes'],['other','Outros tipos']];
        body.innerHTML=intro('Escolha dois vereadores para comparar os votos por assunto.')+
            `<div class="compare-picks">${choices.map((id,i)=>`<label>${i+1}º vereador
              <select aria-label="Vereador ${i+1}">${options([['','Selecionar'],...pick],id)}</select></label>`).join('')}</div>
            <div id="comparison"></div>`;
        const selects=[...body.querySelectorAll('.compare-picks select')];
        const box=el('comparison');
        const count=n=>n===1?'1 projeto':n+' projetos';
        function render() {
            selects.forEach((s,i)=>Array.from(s.options).forEach(o=>{
                o.disabled=!!o.value && Number(o.value)===choices[1-i];
            }));
            const people=choices.map(id=>alpha.find(p=>p.id===id));
            const selected=people.filter(Boolean);
            if(selected.length!==2||choices[0]===choices[1]){
                box.innerHTML=`<div class="compare-start">${selected.length?portrait(selected[0]):''}
                  <b>${selected.length?esc(selected[0].name)+' · Escolha mais um nome':'Como votaram nos projetos?'}</b>
                  <span>Veja em quais assuntos os votos coincidiram e abra cada projeto para conferir.</span>
                  ${selected.length?'':'<button type="button" class="ledger-next" id="compare-example">Ver exemplo com os dois primeiros da lista</button>'}</div>`;
                if(!selected.length)el('compare-example').onclick=()=>{
                    selects.forEach((s,i)=>{choices[i]=alpha[i].id;s.value=String(choices[i]);});
                    render();
                };
                return;
            }
            const indices=people.map(indexOf);
            let mode=-1,divided=false;
            const face=p=>`<div>${portrait(p)}<strong>${esc(p.name)}</strong><small>${esc(p.party)}</small></div>`;
            box.innerHTML=`<div class="scope-toggle" role="group" aria-label="Votações do plenário">
                <button type="button" aria-pressed="true">Todas</button><button type="button" aria-pressed="false">Com Sim e Não</button></div>
              <div class="pair-category"><select aria-label="Tipo de projeto">${options(categories,'')}</select></div>
              <details class="pair-filter"><summary>Buscar projeto ou filtrar por ano</summary>
              <div class="ledger-fields"><input type="search" placeholder="Assunto ou projeto" aria-label="Buscar assunto ou projeto">
              <select aria-label="Ano da votação">${options([['','Todos os anos'],...Array.from(new Set(records.map(v=>v.date.slice(-4)))).sort().reverse().map(y=>[y,y])])}</select></div></details>
              <div class="vote-pair">${face(people[0])}<div class="pair-ring"><div><b></b><small>votos iguais</small></div></div>${face(people[1])}</div>
              <div class="pair-count" role="status"></div>
              <div class="pair-actions"><button type="button" aria-controls="pair-topics">Votaram igual <b></b></button>
              <button type="button" aria-controls="pair-topics">Votaram diferente <b></b></button></div>
              <h3>Por assunto</h3>
              <small class="topic-help"></small>
              <div id="pair-topics"></div>
              <footer class="pair-method">
                ${intro('Uma votação mostra a decisão sobre aquele projeto. Os dois podem votar igual em uma proposta e diferente em outra do mesmo assunto.')}
                ${more('Como comparamos?',intro('Entram projetos de lei (PL) e de lei complementar (PLC) aprovados ou rejeitados em votação nominal de 2025 a 24/12/2026. Consideramos a matéria principal, sem emendas, vetos ou adiamentos. O ano é o da votação.')+
                intro('O percentual divide os votos iguais (dois Sim ou dois Não) pelo total de projetos em que ambos votaram Sim ou Não. Abstenções, ausências, presidência e votos sem registro ficam fora. “Com Sim e Não” exige votos nos dois sentidos no plenário, mesmo que a dupla tenha votado igual.')+
                intro('O Fiscaliza estima o assunto e o tipo pelo texto da ementa. As categorias não medem impacto. Consulte a ficha e procure no relatório nominal a data, o número e a votação da matéria.'))}
                ${link(voteReport,'Relatório de votações nominais')}
              </footer>`;
            const search=box.querySelector('[type=search]');
            const year=box.querySelector('.pair-filter select');
            const category=box.querySelector('.pair-category select');
            const scopes=[...box.querySelectorAll('.scope-toggle button')];
            const buttons=[...box.querySelectorAll('.pair-actions button')];
            function project({v,marks}){
                return `<article>
                    <div class="pair-ref">${link(billUrl({id:v.bill}),v.ref)}<small>${esc(v.date)}</small></div>
                    <p>${esc(v.text)}</p>
                    ${people.map((p,j)=>`<div class="pair-vote"><span>${esc(p.name)}</span><strong>${labels[marks[j]]}</strong></div>`).join('')}
                    <div class="pair-score"><b>Plenário</b> ${v.yes} Sim · ${v.no} Não${v.abstain?' · '+v.abstain+(v.abstain===1?' abstenção':' abstenções'):''}</div>
                    <small>${esc(v.turn)} · ${esc(v.result)} · Votação ${esc(String(v.id))}</small>${memberEvidence('votes',v.id)}
                  </article>`;
            }
            function draw(){
                const query=normalize(search.value.trim());
                const applied=[search.value.trim(),year.value].filter(Boolean);
                box.querySelector('.pair-filter summary').textContent=applied.length?'Filtros · '+applied.join(' · '):'Buscar projeto ou filtrar por ano';
                scopes.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===Number(divided))));
                const groups=new Map();
                const counts=[0,0];
                let skipped=0;
                for(const v of records){
                    if(year.value&&!v.date.endsWith(year.value))continue;
                    if(divided&&!(v.yes&&v.no))continue;
                    if(category.value&&(category.value==='nonCeremony'?v.category==='ceremony':v.category!==category.value))continue;
                    if(query&&!normalize([v.theme,v.ref,v.text].join(' ')).includes(query))continue;
                    const marks=indices.map(i=>v.marks[i]);
                    if(!marks.every(m=>m==='0'||m==='1')){skipped++;continue;}
                    const side=marks[0]===marks[1]?0:1;
                    if(!groups.has(v.theme))groups.set(v.theme,[]);
                    groups.get(v.theme).push({v,marks,side});
                    counts[side]++;
                }
                const n=counts[0]+counts[1];
                const ring=box.querySelector('.pair-ring');
                ring.style.setProperty('--same',(n?counts[0]/n*100:0)+'%');
                ring.classList.toggle('no-votes',!n);
                ring.querySelector('b').textContent=n?percentage(counts[0]/n):'—';
                box.querySelector('.pair-count').textContent=(n?count(n)+' com voto dos dois':'Nenhum projeto com voto dos dois')+
                    (skipped?' · '+skipped+' sem comparação':'');
                buttons.forEach((button,i)=>{
                    button.setAttribute('aria-pressed',String(mode===i));
                    button.querySelector('b').textContent=counts[i];
                });
                const topics=[...groups].map(([theme,items])=>({
                    theme,items,same:items.filter(r=>!r.side).length,
                    visible:mode===-1?items:items.filter(r=>r.side===mode)
                })).filter(g=>g.visible.length).sort((a,b)=>b.visible.length-a.visible.length||a.theme.localeCompare(b.theme,'pt-BR'));
                const target=el('pair-topics');
                box.querySelector('.topic-help').textContent=mode===-1?'Abra um assunto para ver os projetos. O roxo indica votos iguais, o rosa indica votos diferentes.':
                    'Exibindo só projetos com votos '+(mode?'diferentes':'iguais')+'. Toque de novo no botão para ver todos. As barras mantêm o total de cada assunto.';
                if(!topics.length){
                    target.innerHTML=intro(!n?'Não há dois votos Sim ou Não para os filtros escolhidos.':mode?'Nenhum voto diferente neste recorte.':'Nenhum voto igual neste recorte.');
                    return;
                }
                target.innerHTML=topics.map(({theme,items,same})=>`<details class="pair-topic"><summary>
                    <span>${esc(theme)}</span><b>${percentage(same/items.length)}</b>
                    <i aria-hidden="true" style="--same:${100*same/items.length}%"></i>
                    <small>${same} de ${count(items.length)} com votos iguais</small>
                    </summary><div></div></details>`).join('');
                target.querySelectorAll('details').forEach((details,i)=>{
                    details.ontoggle=()=>{
                        const panel=details.lastElementChild;
                        if(!details.open||panel.childElementCount)return;
                        panel.innerHTML=topics[i].visible.map(project).join('');
                    };
                });
            }
            scopes.forEach((button,i)=>button.onclick=()=>{divided=!!i;mode=-1;draw();});
            buttons.forEach((button,i)=>button.onclick=()=>{mode=mode===i?-1:i;draw();});
            search.oninput=year.onchange=category.onchange=()=>{mode=-1;draw();};
            draw();
        }
        selects.forEach((s,i)=>s.onchange=()=>{choices[i]=Number(s.value)||'';render()});
        render();
    }
    function overview(){
        const total=sum(s=>s.bills);
        el('panorama-summary').innerHTML=intro('19 vereadores · 1º de janeiro de 2025 a 24 de dezembro de 2026')+
            `<div class="overview-top"><div><strong>${total}</strong>projetos em primeira autoria</div><div><strong>${sum(s=>s.law)}</strong>com lei vinculada</div><div><strong>${percentage(sum(s=>s.attendance)/alpha.length)}</strong>de presença nas aberturas</div></div>
            <h3>O que foi proposto?</h3>${composition(allBills,false)}
            ${intro('Cada proposta entra uma vez. A lei vinculada indica um registro oficial. A execução precisa ser verificada separadamente.')}
            <h3>O que os vereadores pediram?</h3>
            ${line('Indicações de serviços e melhorias',number(sum(s=>s.suggestions)))}
            ${line('Requerimentos',number(requests.filter(r=>r.type!=='IND').length))}
            ${line('Destes, pedidos de informação identificados',number(sum(s=>s.info)))}
            <h3>Em plenário</h3>${line('Sessões ordinárias com chamada de abertura',sessions.length)}
            ${line('Votações com lista nominal',number(votes.length))}
            ${intro('Uma proposta pode ir a voto várias vezes. A presença considera somente a abertura das sessões ordinárias.')}
            <button class="method-link" data-explain>Como contamos?</button> · ${link(report,'Conferir na Câmara')}`;
    }
    function browserList(root,items,filters,match,draw,placeholder){
        root.innerHTML=`<div class="ledger-fields">
            ${placeholder?`<input type="search" aria-label="${placeholder}" placeholder="${placeholder}">`:''}
            ${filters.map(([label,list])=>`<select aria-label="${label}">${options(list)}</select>`).join('')}</div>
            <p class="stats-note" role="status"></p><div class="ledger-rows"></div><button class="ledger-next" type="button">Mostrar mais</button>`;
        const field=root.querySelector('input');
        const selects=[...root.querySelectorAll('select')];
        const target=root.querySelector('.ledger-rows');
        const next=root.querySelector('button');
        let filtered=[],limit;
        function render(append=false){
            const start=append?limit:0;
            limit=start+8;
            target.insertAdjacentHTML('beforeend',filtered.slice(start,limit).map(draw).join(''));
            next.hidden=limit>=filtered.length;
            if(append)target.children[start]?.querySelector('a')?.focus({preventScroll:true});
        }
        function update(){
            const term=normalize(field?.value.trim()||'');
            const values=selects.map(s=>s.value);
            filtered=items.filter(x=>match(x,values,term));
            root.querySelector('[role=status]').textContent=filtered.length?`${number(filtered.length)} ${filtered.length===1?'registro encontrado':'registros encontrados'}`:'Nenhum registro com esses filtros.';
            target.replaceChildren();
            render();
        }
        if(field)field.oninput=update;
        selects.forEach(s=>s.onchange=update);
        next.onclick=()=>render(true);
        update();
        return {selects,update};
    }
    function attendance(){
        const mark=s=>Number(s.marks[indexOf(current)]);
        content.innerHTML=`<h3>Chamada de abertura</h3>${presence.map((label,i)=>line(label,sessions.filter(s=>mark(s)===i).length)).join('')}
            ${intro('A Câmara registra chamadas em vários momentos. Estar fora da abertura não significa faltar à sessão inteira. Confira a lista oficial de cada sessão ordinária.')}<div id="ledger"></div>`;
        browserList(el('ledger'),sessions,[['Presença',[['','Todas as chamadas'],...presence.map((s,i)=>[i,s])]]],
            (s,[v])=>!v||String(mark(s))===v,
            s=>`<article>${link(sessionUrl(s),`${s.num}ª sessão · ${s.date}`)}<strong>${presence[mark(s)]}</strong>${memberEvidence('sessions',s.id)}</article>`);
    }
    function voting(){
        const mark=v=>Number(v.marks[indexOf(current)]);
        content.innerHTML=`<h3>Como votou?</h3>${intro('Cada linha é uma votação. Em emendas, o voto vale para a alteração indicada. O resumo descreve a proposta principal. Ausência na votação não equivale a falta na sessão.')}
        ${link(voteReport,'Relatório de votações nominais')}<div id="ledger"></div>`;
        browserList(el('ledger'),votes,[['Voto',[['','Todos os votos'],...labels.map((l,i)=>[i,l])]],['Ano da votação',[['','Todos os anos'],[2026,'2026'],[2025,'2025']]]],
            (v,[m,y],q)=>(!m||String(mark(v))===m)&&(!y||v.date.endsWith(y))&&normalize(v.text+' '+v.ref+' '+v.subject).includes(q),
            v=>`<article><div class="vote-top"><strong class="vote-${mark(v)}">${labels[mark(v)]}</strong>${esc(v.date)}</div>
            <b>${esc(v.subject)} · ${esc(v.turn)}</b><span>${esc(v.text)}</span>
            <div>${link(billUrl({id:v.bill}),v.ref)} Resultado: ${esc(v.result)}</div>${memberEvidence('votes',v.id)}</article>`,'Tema ou número do projeto');
    }
    const requestOptions=[['','Todos os pedidos'],['info','Pedidos de informação'],['IND','Indicações'],['RPL','Ao plenário'],['RPR','À presidência']];
    const matchRequest=(r,type,q)=>(!type||r.type===type||(type==='info'&&r.info))&&normalize(r.text+' '+r.ref).includes(q);
    function drawRequest(r){
        const description=r.info?'Pedido de informação':r.type==='IND'?'Indicação':r.type==='RPL'?'Requerimento ao plenário':'Requerimento à presidência';
        return `<article><strong>${esc(alpha.find(p=>p.id===r.owner).name)} · ${description}</strong><span>${esc(r.text)}</span>${link(billUrl(r),r.ref)}${memberEvidence('requests',r.owner+':'+r.id)}</article>`;
    }
    function oversight(){
        const s=summary(current);
        content.innerHTML=`<h3>Pedidos e indicações</h3>${line('Pedidos de informação identificados',s.info)}${line('Outros requerimentos',s.records.length-s.suggestions-s.info)}${line('Indicações',s.suggestions)}
        ${intro('Contamos os requerimentos que começam com “Informações”. Outros pedidos podem tratar de audiências ou de retirar projetos. Indicações sugerem melhorias e não confirmam a realização do serviço. Primeira autoria.')}
        <div id="ledger"></div>`;
        browserList(el('ledger'),s.records,[['Tipo de pedido',requestOptions]],(r,[t],q)=>matchRequest(r,t,q),drawRequest,'Buscar assunto ou local');
    }
    function neighborhood(){
        const counts=districts.map((_,i)=>requests.filter(r=>r.areas.includes(i)).length);
        const max=Math.max(...counts);
        body.innerHTML=intro('Escolha uma região no mapa ou na lista. A busca procura menções ao nome do bairro em indicações e requerimentos. Um pedido pode citar mais de uma região.')+
            `<div class="district-map"><svg viewBox="0 0 367 412" role="img" aria-label="Bairros de Jundiaí. Roxo mais forte indica mais menções.">${districts.map((a,i)=>`<path data-area="${i}" d="${a.path}" fill-opacity="${.12+.88*Math.sqrt(counts[i]/max)}"><title>${esc(a.name)} · ${counts[i]}</title></path>`).join('')}</svg>
            <div><h3 id="area-summary"></h3><p>Os limites são do GeoJundiaí. O mapa mostra citações no texto, sem confirmar o local exato ou a execução do serviço.</p>
            <p>Para buscar uma rua ou um loteamento, selecione “Todas as regiões” e digite o nome abaixo.</p>${link('https://geo.jundiai.sp.gov.br/','GeoJundiaí')}</div></div>
            <div id="area-list"></div>`;
        const {selects,update}=browserList(el('area-list'),requests,[['Bairro',[['','Todas as regiões'],...districts.map((d,i)=>[i,d.name])]],['Vereador',[['','Todos os vereadores'],...alpha.map(p=>[p.id,p.name])]]],
            (r,[a,p],q)=>(!p||r.owner===Number(p))&&(!a||r.areas.includes(Number(a)))&&matchRequest(r,'',q),drawRequest,'Rua, bairro ou assunto');
        const select=selects[0];
        function highlight(){
            const i=select.value;
            body.querySelectorAll('[data-area]').forEach(path=>path.classList.toggle('chosen',path.dataset.area===i));
            el('area-summary').textContent=i===''?'Jundiaí · '+districts.length+' bairros':districts[i].name+' · '+counts[i]+' menções no total';
        }
        select.addEventListener('change',highlight);
        body.querySelector('svg').onclick=e=>{
            const area=e.target.dataset.area;
            if(area==null)return;
            select.value=select.value===area?'':area;
            highlight();update();
        };
        highlight();
    }
    function expenses(){
        const p=details[current.id];
        const treasury='https://transparencia.jundiai.sp.leg.br/';
        content.innerHTML=`<h3>Remuneração bruta</h3>${line('Novembro de 2026',money(p.gross))}
            ${intro((p.note?'A folha registra '+esc(p.note)+'. ':'')+'Valor bruto do mês antes dos descontos. Pode incluir parcelas eventuais. Não representa o custo do gabinete.')}
            ${intro(verification('payroll'))}
            ${more('Como conferir na folha',intro('Escolha novembro de 2026 e o cargo '+(current.id===256?'PRESIDENTE':'VEREADOR')+'. Busque por '+esc(current.full)+' e compare a coluna Bruto e as observações.')+link(treasury+'despesas/remuneracao-mensal-de-servidores-publicos/','Abrir folha da Câmara'))}
            <h3>Adiantamentos com prestação de contas</h3>${intro('De janeiro de 2025 a 24/12/2026. São recursos para despesas oficiais, separados da remuneração. '+verification('advances'))}
            ${p.trips.length ? [2025,2026].map(year=>{
                const rows=p.trips.filter(([ref])=>ref.endsWith('/'+year));
                if(!rows.length)return '';
                const total=i=>money(rows.reduce((sum,r)=>sum+Math.round(r[i]*100),0)/100);
                return line('Utilizado em '+year,total(2))+intro('Dos '+total(1)+' recebidos, foram devolvidos '+total(3)+'.');
            }).join(''):''}
            ${p.trips.length?p.trips.map(([ref,gross,paid,returned,url])=>more('Adiantamento '+ref+' · '+money(paid)+' usados',line('Recebido',money(gross))+line('Utilizado',money(paid))+line('Devolvido',money(returned))+link(url,'Prestação de contas'))).join(''):intro('Nenhum registro nominal localizado nas páginas consultadas. Isso não significa gasto zero.')}
            ${link(treasury+'prestacao-de-contas/diarias-passagens-e-adiantamentos-2/','Consultar adiantamentos')}
            <h3>Quanto custa o gabinete?</h3>${intro('Custo total por gabinete indisponível nesta coleta. A folha e os adiantamentos não cobrem toda a assessoria, os veículos e outras despesas. Consulte os valores gerais em Contas da Câmara.')}
            ${more('Como pedir o detalhamento',intro('No pedido de acesso à informação, indique o gabinete e o período. Você pode usar este texto.')+intro('Solicito as despesas mensais do gabinete de '+esc(current.full)+' em 2025 e 2026, por categoria, com valores pagos, devoluções, documentos de referência e critérios de divisão dos custos compartilhados, se houver.')+link('https://www.jundiai.sp.leg.br/acesso-a-informacao/servico-de-informacoes-ao-cidadao-sic','Abrir o SIC da Câmara'))}`;
    }
    function history(p){
        const d=details[p.id];
        return `<h3>Perfil eleitoral de 2024</h3>${line('Escolaridade',d.education)}${line('Ocupação declarada',d.job)}
            ${more('Mandatos registrados',d.terms.map(([a,b,t])=>line(t,shortDate(a)+' a '+shortDate(b))).join(''))}
            ${more('Filiações registradas',d.parties.map(([t,a,b])=>line(t,shortDate(a)+' a '+shortDate(b))).join(''))}
            ${more('Bens declarados ao TSE',line('Eleição de 2020',money(d.previous))+line('Eleição de 2024',money(d.assets))+intro('Valores nominais declarados em cada eleição. Sem valor disponível pode indicar ausência de registro ou de candidatura correspondente.')+link('https://dadosabertos.tse.jus.br/dataset/candidatos-2020-subtemas','TSE 2020')+link('https://dadosabertos.tse.jus.br/dataset/candidatos-2024','TSE 2024'))}
            ${more('Receitas de campanha em 2024',Object.entries(d.funds).map(([s,n])=>line(s,money(n))).join('')+line('Total declarado',money(Object.values(d.funds).reduce((a,b)=>a+b,0)))+intro('Inclui valores estimados em dinheiro. Os recursos são da campanha eleitoral.')+link('https://dadosabertos.tse.jus.br/dataset/prestacao-de-contas-eleitorais-2024','Prestação de contas no TSE'))}`;
    }
    function openTool(name,start){
        const menu = el('panorama-menu');
        const summary = el('panorama-summary');
        menu.hidden = name === 'map';
        el('tool-title').textContent = menu.hidden ? 'No meu bairro' : 'Panorama da Câmara';
        if (menu.hidden) {
            summary.hidden = true;
            body.hidden = false;
            neighborhood();
        } else {
            overview();
            body.replaceChildren();
            const buttons = menu.querySelectorAll('button');
            function showPanel(id) {
                summary.hidden = id !== summary.id;
                body.hidden = id !== body.id;
                buttons.forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('aria-controls') === id)));
                if (!body.hidden && !body.firstChild) compare(start);
                tool.scrollTop = 0;
            }
            buttons.forEach(b => b.onclick = () => showPanel(b.getAttribute('aria-controls')));
            showPanel(name === 'compare' ? body.id : summary.id);
        }
        tool.showModal();
        tool.scrollTop=0;
    }
    document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>openTool(b.dataset.tool));
    tool.addEventListener('click',e=>{if(e.target.closest('[data-explain]'))showMethod()});
    let current;
    let filter;
    let role;
    let period;
    let members;

    function selectBoard(years) {
        period = years;
        const latest = years === '2027–2028';
        const beforeTerm = Date.now() < Date.parse('2027-01-01T00:00:00-03:00');
        const board = latest ? electedBoard : councilMembers.filter(p => p.role).map(p => [p.id, p.role]);
        const ids = new Set(board.map(([id]) => id));
        const directors = board.map(([id, office, elected]) => ({
            ...councilMembers.find(p => p.id === id),
            role: latest && beforeTerm ? office + ' ' + elected : office
        }));
        const others = councilMembers.filter(p => !ids.has(p.id))
            .map(p => ({...p, role: ''}))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        members = [...directors, ...others];
        el('board-period').value = years;
        el('board-title').textContent = latest && beforeTerm ? 'Mesa Diretora eleita' : 'Mesa Diretora';
        el('board-note').textContent = latest
            ? (beforeTerm ? 'Posse em 1º de janeiro de 2027. Até lá, Edicarlos Vieira preside a Câmara.' : 'Mandato de 1º de janeiro de 2027 a 31 de dezembro de 2028.')
            : 'Mandato de 1º de janeiro de 2025 a 31 de dezembro de 2026.';
        el('board-note').textContent += ' '+verification(latest?'election':'board');
        cards();
    }

    // Identificador parlamentar do SAPL. A composição coletiva não cria novas cadeiras.
    const collective = p => p.id === 276 ? {
        name: 'Coletivo Cardume',
        members: [
            {name:'Patrícia Torricelli', photo:'vereadores/cardume-patricia.jpg', key:'patricia'},
            {name:'Carol Lemos', photo:'vereadores/cardume-carol.jpg', key:'carol'}
        ],
        source: 'https://tribunadejundiai.com.br/mais/entrevistao/mandato-coletivo-jundiai-cardume/'
    } : null;

    function collectiveInfo(p, compact = false) {
        const team = collective(p);
        if (!team) return '';
        const photo = member => `<span class="collective-photo ${member.key}"><img loading="lazy" src="${member.photo}" alt="" width="72" height="72"></span>`;
        if (compact) return `<span class="collective-line"><b>Mandato coletivo</b>
            <span class="collective-mini">${team.members.map(photo).join('')}
            <span>Covereadoras · ${team.members.map(m=>esc(m.name)).join(' e ')}</span></span></span>`;
        return `<section class="bill-example collective-info">
            <h3>${esc(team.name)}</h3>
            <div class="collective-pair">${team.members.map(m=>`<div>${photo(m)}
                <strong>${esc(m.name)}</strong><small>Covereadora</small></div>`).join('')}</div>
            <p>Patrícia e Carol participam das decisões do mandato com Henrique Parra.</p>
            <details><summary>Como funciona o mandato coletivo?</summary>
                <p>Segundo o Cardume, o grupo discute as propostas e toma decisões por consenso. Henrique do Cardume ocupa a cadeira na Câmara. Os votos e as autorias que aparecem aqui seguem os registros da Câmara em nome dele.</p>
                ${link(team.source,'Entrevista com o coletivo')} · ${link(profile(p),'Ficha na Câmara')}
                <small class="collective-credit">Fotos das covereadoras · Arquivo pessoal / Movimento Cardume, via Tribuna de Jundiaí.</small>
            </details>
        </section>`;
    }

    function card(p) {
        const lead = p === members[0];
        return `<button class="member-card${lead ? ' president' : ''}" type="button" data-person="${p.id}" aria-haspopup="dialog">
            ${portrait(p)}
            <span class="member-name">
                ${p.role ? `<span class="member-role">${esc(p.role)}</span>` : ''}
                <strong>${esc(p.name)}</strong>
                <span class="party">${esc(p.party)}</span>
            </span>
            ${collectiveInfo(p, true)}
            ${lead ? `<span class="president-note"><b>Uma das propostas</b>${esc(p.summary)}</span>` : ''}
            <span class="member-numbers">
                <span><b>${p.bills.length}</b>Projetos</span>
                <span><b>${laws(p)}</b>Com lei vinculada</span>
            </span>
            ${lead ? '' : `<span class="member-seats">${p.committees.length === 1 ? '1 comissão permanente' : p.committees.length ? p.committees.length + ' comissões permanentes' : 'Sem comissão permanente registrada'}</span>`}
            <span class="member-more">Ver atuação <span aria-hidden="true">→</span></span>
        </button>`;
    }

    function cards() {
        const section = (title, list) => list.length ? `<section class="member-group">
            ${title ? `<h3>${esc(title)}<span>${list.length}</span></h3>` : ''}
            <div class="member-grid">${list.map(card).join('')}</div>
        </section>` : '';
        el('member-cards').innerHTML = section('', members.filter(p => p.role))
            + section('Demais vereadores', members.filter(p => !p.role));
    }

    function composition(bills, interactive) {
        const total = bills.length;
        const counts = kinds.map((_, i) => bills.filter(b => b.kind === i).length);
        const percent = n => (100 * n / total).toLocaleString('pt-BR', {maximumFractionDigits:1}) + '%';
        const rows = kinds.map((text, i) => {
            const linked = bills.filter(b => b.kind === i && b.law).length;
            const cells = `<span>${dot(i)}${text}</span><strong>${counts[i]}</strong><span>${percent(counts[i])}</span><strong>${linked}</strong>`;
            return interactive
                ? `<button type="button" data-kind="${i}" ${counts[i] ? '' : 'disabled'} aria-label="${text}, ${counts[i]} projetos, ${percent(counts[i])}, ${linked} com lei vinculada">${cells}</button>`
                : '<div>' + cells + '</div>';
        }).join('');
        return `<div class="composition" aria-hidden="true">${counts.map((n,i) => `<i class="tone-${i}" style="flex:${n}"></i>`).join('')}</div>
            <div class="bill-legend">
                <div class="bill-columns"><span>Assunto</span><span>Projetos</span><span>Parcela</span><span>Com lei</span></div>${rows}
            </div>`;
    }

    function work() {
        const total = current.bills.length;
        const example = current.bills.find(b => b.id === current.example);
        content.innerHTML = `
            ${collectiveInfo(current)}
            <div class="member-stats">
                <button type="button" data-kind="all"><strong>${total}</strong>Primeira autoria</button>
                <button type="button" data-kind="co"><strong>${current.co.length}</strong>Coautorias</button>
                <button type="button" data-kind="law"><strong>${laws(current)}</strong>Com lei vinculada¹</button>
            </div>
            <p class="stats-note">¹ Entre os projetos em primeira autoria. A lei, por si só, não comprova execução.</p>
            ${xray(current)}
            <h3>O que propôs?</h3>
            ${total ? `${composition(current.bills, true)}
                <p class="stats-note">Triagem automática de ${total} projetos em primeira autoria. Selecione um grupo para conferir as propostas.</p>`
                : '<p>Sem projetos em primeira autoria neste período.</p>'}
            <button class="method-link" type="button" data-explain>Como contamos?</button>
            ${example ? `<section class="bill-example"><h3>Uma das propostas</h3><p>${esc(current.summary)}</p>
                ${link(billUrl(example), example.ref)} ${example.law ? link(lawUrl(example), 'Lei ' + example.law[1]) : ''}
                <details><summary>Como verificar o efeito na cidade?</summary>
                    <p>${esc(current.question)}</p><p>Essa é uma pergunta para acompanhar a proposta. Ainda não verificamos se ela foi colocada em prática.</p>
                </details></section>` : ''}`;
    }

    function projectSummary(b) {
        const original = activity.abstracts[b.id];
        if (!original || original.startsWith('Consulte o texto na ficha')) return '<span>Consulte a proposta na ficha oficial.</span>';
        const plain = {
            255049: 'Propõe diretrizes para que as escolas municipais se adaptem às mudanças climáticas.',
            254683: 'Propõe incluir no Plano Diretor o incentivo à criação de jardins de chuva e vagas verdes.',
            254626: 'Propõe transformar áreas de estacionamento em espaços verdes onde a água da chuva possa penetrar no solo.'
        };
        const actions = {Institui:'criar', Cria:'criar', Altera:'alterar', Denomina:'dar o nome de',
            Autoriza:'autorizar', Declara:'declarar', Estabelece:'estabelecer', Reconhece:'reconhecer',
            Proíbe:'proibir', Assegura:'garantir', Inclui:'incluir', Determina:'determinar', Revoga:'revogar'};
        const brief = plain[b.id] || original.replace(/^[^ ]+/, word => actions[word] ? 'Propõe ' + actions[word] : word);
        const short = brief.length > 190 ? brief.slice(0,190).replace(/\s+\S*$/, '') + '…' : brief;
        const note = memberEvidence(role === 'first' ? 'bills' : 'co', current.id+':'+b.id, true);
        return `<div class="bill-brief">${esc(short)}</div>` +
            more('Conferir na Câmara', `${short !== original ? '<b>Ementa oficial</b><p>'+esc(original)+'</p>' : '<p>O texto acima é a ementa da Câmara.</p>'}
                ${link(billUrl(b),'Abrir ficha de '+b.ref)}
                <p>Se abrir a busca, procure por ${esc(b.ref)} e confira a ementa e a tramitação.</p>${note}`);
    }

    function projectRows() {
        const items = role === 'first' ? current.bills : current.co;
        const year = el('bill-year').value;
        const query = normalize(el('bill-query').value.trim());
        const filtered = items.filter(b => (!year || b.date.startsWith(year))
            && (!query || normalize([b.ref,b.topic,activity.abstracts[b.id]].join(' ')).includes(query))
            && (filter === 'all' || (filter === 'law' ? b.law : b.kind === Number(filter))))
            .sort((a,b) => b.date.localeCompare(a.date) || b.id - a.id);
        el('bill-total').textContent = filtered.length === 1 ? '1 projeto' : filtered.length + ' projetos';
        el('bill-list').innerHTML = filtered.map(b => `<article class="member-bill">
            <strong>${esc(b.topic)}</strong>${projectSummary(b)}
            <span>Apresentação em ${b.date.split('-').reverse().join('/')}</span>
            <span>${dot(b.kind)}${kinds[b.kind]}</span>
            <div>${link(billUrl(b), b.ref)} ${b.law ? link(lawUrl(b), 'Lei ' + b.law[1]) : 'Sem lei vinculada'}</div>
        </article>`).join('');
        el('bill-end').textContent = filtered.length ? 'Fim da lista · ' + el('bill-total').textContent : 'Tente mudar os filtros ou a busca.';
    }

    function projects(kind) {
        role = kind === 'co' ? 'co' : 'first';
        filter = kind === 'co' ? 'all' : kind;
        content.innerHTML = `<div class="project-selects">
            <select id="author-filter" aria-label="Autoria">
                <option value="first">Primeira autoria</option><option value="co">Coautoria</option>
            </select>
            <select id="bill-filter" aria-label="Filtrar projetos">
                <option value="all">Todos os projetos</option><option value="law">Com lei vinculada</option>
                ${kinds.map((k, i) => `<option value="${i}">${k}</option>`).join('')}
            </select>
            <select id="bill-year" aria-label="Ano da apresentação">
                <option value="">Todos os anos</option><option>2026</option><option>2025</option>
            </select>
        </div>
        <div class="ledger-fields"><input type="search" id="bill-query" placeholder="Buscar assunto ou número do projeto" aria-label="Buscar projetos"></div>
        <p class="stats-note">O filtro usa o ano da apresentação. Os resumos e temas são interpretações do Fiscaliza.</p>
        <h3 id="bill-total" aria-live="polite"></h3><div id="bill-list"></div>
        <footer class="bill-notes">
            <strong id="bill-end"></strong>
            <p>Dados da Câmara Municipal de Jundiaí até 24/12/2026. O Fiscaliza resume as ementas. Abra “Conferir na Câmara” em cada projeto para ler o texto original.</p>
            ${link('https://jundiai.sp.leg.br/atividade-legislativa/relatorio','Relatórios por autor')}
            <div><button type="button" id="bill-top">Voltar ao início ↑</button>
            <button type="button" id="bill-close">Fechar perfil</button></div>
        </footer>`;
        el('author-filter').value = role;
        el('bill-filter').value = filter;
        el('bill-query').oninput = projectRows;
        projectRows();
    }

    function profileInfo() {
        const p = current;
        const committee = c => `<li><b>${esc(c.name)}</b><br>${esc(c.role)} · ${esc(c.seat)}${c.start ? ' · Desde ' + c.start.split('-').reverse().join('/') : ''}</li>`;
        content.innerHTML = `<h3>Dados do mandato</h3>
            <p>${esc(p.full)} · ${esc(p.party)}<br>${Number(p.votes).toLocaleString('pt-BR')} votos na eleição de 2024</p>
            ${collectiveInfo(p)}
            ${history(p)}
            <h3>Contato do gabinete</h3>
            <p><a href="mailto:${esc(p.email)}">${esc(p.email)}</a><br><a href="tel:+55${p.phone.replace(/\D/g,'')}">${esc(p.phone)}</a></p>
            <h3>Comissões permanentes</h3>
            ${intro('Participações em 24/12/2026. '+verification('committees'))}
            ${more('Como conferir as comissões',intro('No cadastro de '+esc(p.full)+', procure “comissoes” e confira o cargo, a vaga e as datas. Na lista de comissões, o campo “tipo” identifica as permanentes.')+link('https://sapl.jundiai.sp.leg.br/@@vereadores/'+p.id,'Cadastro oficial (JSON)')+' · '+link('https://sapl.jundiai.sp.leg.br/@@comissoes','Lista oficial (JSON)'))}
            ${p.committees.length ? `<ul>${p.committees.map(committee).join('')}</ul>` : '<p>Não há participação registrada para a data da consulta.</p>'}
            ${p.other.length ? `<details><summary>Outras participações registradas (${p.other.length})</summary>
                <p>O cadastro pode trazer o mesmo grupo em períodos diferentes. As datas indicam o início de cada participação.</p>
                <ul>${p.other.map(committee).join('')}</ul></details>` : ''}
            <p class="stats-note">Uma vaga em comissão não comprova presença nas reuniões.</p>
            ${link(profile(p), 'Ver perfil oficial')}`;
    }

    function view(name, kind = 'all') {
        dialog.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(name === b.dataset.view)));
        if (name === 'projects') projects(kind);
        else if (name === 'profile') profileInfo();
        else if (name === 'attendance') attendance();
        else if (name === 'votes') voting();
        else if (name === 'requests') oversight();
        else if (name === 'expenses') expenses();
        else work();
        dialog.scrollTop = 0;
    }

    el('member-cards').addEventListener('click', event => {
        const card = event.target.closest('[data-person]');
        if (!card) return;
        current = members.find(p => p.id === Number(card.dataset.person));
        el('member-head').innerHTML = portrait(current) + `<div>
            <span>${current.role ? esc(current.role) + ' · ' + period : 'Câmara Municipal'} · ${esc(current.party)}</span>
            <h2 id="person-title">${esc(current.name)}</h2>
            <small>Projetos de 01/01/2025 a 24/12/2026</small></div>`;
        view('work');
        dialog.showModal();
    });
    dialog.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.view) view(button.dataset.view);
        if (button.dataset.jump) {
            view(button.dataset.jump);
            dialog.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        }
        if (button.hasAttribute('data-compare')) openTool('compare',current);
        if (button.dataset.kind) {
            view('projects', button.dataset.kind);
            el('author-filter').focus({preventScroll:true});
        }
        if (button.id === 'bill-close') dialog.close();
        if (button.id === 'bill-top') {
            dialog.scrollTop = 0;
            dialog.querySelector('[data-view="projects"]').focus({preventScroll:true});
        }
        if (button.hasAttribute('data-explain')) showMethod();
    });
    content.addEventListener('change', () => {
        if (!el('author-filter')) return;
        role = el('author-filter').value;
        filter = el('bill-filter').value;
        projectRows();
    });
    const allBills = councilMembers.flatMap(p => p.bills);
    el('member-overview').innerHTML = `<h3>Os ${allBills.length} projetos em conjunto</h3>
        ${composition(allBills, false)}
        <p class="stats-note">${allBills.filter(b => b.law).length} têm lei vinculada. A coluna “Com lei” mostra quantos projetos de cada assunto têm esse registro.</p>`;
    function showMethod() {
        el('member-method').showModal();
        el('member-method').scrollTop = 0;
    }
    el('method-kinds').innerHTML = [1,2,3,0,4].map(i => `<p>${dot(i)}<b>${kinds[i]}.</b> ${descriptions[i]}</p>`).join('');
    document.querySelector('.how-count').addEventListener('click', showMethod);
    document.querySelectorAll('.council-menu button').forEach(btn => btn.addEventListener('click', () => {
        const show = btn.getAttribute('aria-controls') === 'members';
        if (btn.getAttribute('aria-pressed') === 'true') return;
        el('members').hidden = !show;
        finance.hidden = show;
        document.querySelectorAll('.council-menu button').forEach(b => b.setAttribute('aria-pressed', String(btn === b)));
        if (!show && state.councilYear && finance.getAttribute('aria-busy') !== 'true') {
            loadCamaraFinancialSummary();
        }
    }));
    const legislature = el('legislature');
    const past = el('past-members');
    const photoRoot = new URL('legislaturas/', document.baseURI);
    const offlinePhotos = null;
    let request;
    function loadCouncils(){
        if (!request) request = new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            script.src='legislaturas.js';
            script.onload=()=>window.pastCouncils ? resolve(window.pastCouncils) : reject();
            script.onerror=()=>{script.remove();reject();};
            document.head.append(script);
        }).catch(error=>{request=null;throw error;});
        return request;
    }
    async function selectLegislature(){
        const id=legislature.value;
        const currentTerm=id==='19';
        el('members-title').textContent=currentTerm?'Quem representa você?':'Quem representou Jundiaí?';
        el('current-members').hidden=!currentTerm;
        el('past-directory').hidden=currentTerm;
        if (currentTerm) {
            past.replaceChildren();
            return;
        }
        past.textContent='Carregando legislatura…';
        try {
            const {terms,people}=await loadCouncils();
            if (legislature.value!==id) return;
            const term=terms[id];
            const date=s=>s.split('-').reverse().join('/');
            const profile=([key,role])=>{
                const [name,full,photo]=people[key];
                const src=offlinePhotos ? offlinePhotos[key] : new URL(key+'.webp',photoRoot).href;
                return `<a class="past-person" href="https://sapl.jundiai.sp.leg.br/consultas/parlamentar/parlamentar_mostrar_proc?cod_parlamentar=${key}" target="_blank" rel="noopener noreferrer">
                    <span class="past-face">${photo?`<img loading="lazy" decoding="async" width="64" height="64" alt="" src="${esc(src)}">`:esc(name[0])}</span>
                    <span><strong>${esc(name)}</strong>
                    ${normalize(name)!==normalize(full)?`<small>${esc(full)}</small>`:''}
                    ${role.includes('/')?'<small>Também consta como suplente</small>':''}</span>
                    <span aria-hidden="true">↗</span></a>`;
            };
            const group=(title,role)=>{
                const list=term.members.filter(([,r])=>r.startsWith(role))
                    .sort(([a],[b])=>people[a][0].localeCompare(people[b][0],'pt-BR'));
                return list.length ? `<section class="member-group"><h3>${title}<span>${list.length}</span></h3>
                    <div class="member-grid">${list.map(profile).join('')}</div></section>` : '';
            };
            past.innerHTML=`<h3>${id}ª Legislatura</h3>
                <p>${date(term.start)} a ${date(term.end)}</p>
                <p>Abra um nome para consultar o perfil na Câmara. Cada pessoa aparece uma vez, mesmo que tenha assumido em mais de uma ocasião.</p>
                ${group('Titulares','Titular')}${group('Suplentes','Suplente')}
                <p class="member-sources">Nomes e fotos da Câmara Municipal de Jundiaí · Consulta em ${date(term.date)}. As fotos são do cadastro e podem ser de outra época.<br>
                <a href="https://sapl.jundiai.sp.leg.br/consultas/parlamentar?num_legislatura_sel=${id}" target="_blank" rel="noopener noreferrer">Conferir legislatura na Câmara ↗</a></p>`;
        } catch {
            if (legislature.value!==id) return;
            past.innerHTML='<p>Não foi possível abrir a legislatura.</p><button class="method-link" type="button">Tentar novamente</button>';
            past.querySelector('button').onclick=selectLegislature;
        }
    }
    legislature.addEventListener('change',selectLegislature);
    selectLegislature();
    el('board-period').addEventListener('change', event => selectBoard(event.target.value));
    selectBoard(Date.now() < Date.parse('2027-01-01T00:00:00-03:00') ? '2025–2026' : '2027–2028');
}
