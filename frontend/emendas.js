(() => {
    if(typeof transferenciasPix==='undefined')return;
    const data=transferenciasPix, rows=data.items, e=escapeHtml;
    const root=document.createElement('section');
    root.id='emendas';
    (document.getElementById('planos')||document.getElementById('management-back')).after(root);
    const cash=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const day=s=>s?s.split('-').reverse().join('/'):'sem data';
    const link=(url,text)=>`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(text)} ↗</a>`;
    const press='https://imprensaoficial.jundiai.sp.gov.br/wp-content/uploads/';
    const municipal='https://web21.cijun.sp.gov.br/PMJ/YC/';
    const revenue=year=>municipal+'Receitas/GetReceitasPorClassificacao?ano='+year+'&mes_inicial=1&mes_final=12';
    const proof={
        87045:`<p>O plano fala em três motos. A edição 5804 vinculou a emenda à compra de quatro para a Guarda, processo PMJ.0004519/2026.</p>
        <p>O contrato 57/2026 soma R$ 397.960. O item do empenho 11958 é de R$ 247.500 e o do 11957 é de R$ 150.460. A Prefeitura informou que entregou quatro motos. Falta confirmar a origem do complemento e a conciliação final da compra.</p>
        ${link(press+'2026/04/c1f9d207-8699-4496-ae45-821a76d8237a_Edicao-5804-22-04-2026.pdf#page=7','Imprensa Oficial · pág. 7')} ·
        ${link(municipal+'Despesas/GetDespesaPorContrato?ano=2026&secretaria=0&tipo=C&tipo_contrato=0&contrato=&codigo_fornecedor=&nome_fornecedor=&objeto=&page=0&per_page=10000','Contratos · procure PMJ.0004519/2026')} ·
        ${link('https://jundiai.sp.gov.br/noticias/2026/10/02/caxambu-recebe-nova-torre-de-seguranca-a-16a-de-jundiai-e-novas-motos-reforcam-patrulhamento-da-guarda-municipal/','Entrega informada em 02/10/2026')}`,
        83304:`<p>O número da emenda e os R$ 297 mil aparecem na receita municipal de 2025, rubrica 241999010108011. Ainda precisamos confirmar a compra e os locais de instalação dos 16 parquinhos.</p>${link(revenue(2025),'Receita · procure 202539550001')}`,
        74365:`<p>Os empenhos 39229/2024 e 8580/2025 citam rádios da TRC Telecom. Juntos, somam R$ 163.280, como os dois documentos de liquidação. O relatório registra R$ 31.720 pendentes. Falta o aceite dos equipamentos para confirmar a entrega.</p>
        ${link(press+'2024/12/f17a0664-3bb5-43b9-bf6b-b665e25956eb_Edicao-5564-13-12-2024.pdf#page=5','Empenho 39229 · pág. 5')} ·
        ${link(press+'2025/03/8f7b3b9c-c9fe-439f-85cc-10f2968178e1_Edicao-5610-28-03-2025.pdf#page=4','Empenho 8580 · pág. 4')}`,
        80892:'<p>Este plano está impedido. Outro plano tem o mesmo número de emenda e valor. Só o plano com crédito identificado entra na soma.</p>'
    };
    const confirmed=rows.filter(x=>x.credits.length===1 && x.status!=='IMPEDIDO');
    const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    root.innerHTML=`
    <div class="plan-content"><h4>Transferências especiais da União</h4>
    <p>Aqui aparecem só as emendas federais com repasse direto ao município, sem convênio. “Emenda Pix” é o apelido dessa modalidade. O dinheiro não é enviado pelo Pix.</p>
    <div class="plan-filter"><input type="search" aria-label="Buscar emenda federal" placeholder="Autor, finalidade ou número"><select aria-label="Ano do plano"><option value="">Todos os anos dos planos</option>${[...new Set(rows.map(x=>x.year))].map(y=>`<option>${y}</option>`).join('')}</select></div>
    <small role="status"></small>
    <div data-credit-summary></div>
    <details class="plan-guide"><summary>Como conferimos</summary>
    <p>Veja a ${link('https://www.gov.br/cgu/pt-br/assuntos/auditoria-e-fiscalizacao/relatorio-de-emendas/emendas-de-bancada-de-comissoes-e-individuais/','explicação da CGU')} sobre a transferência especial.</p>
    <p>Coleta de ${data.date} · Município de Jundiaí, CNPJ 45.780.103/0001-50. Usamos o código do plano para separar indicações com o mesmo número de emenda.</p>
    <p>Para contar um crédito, buscamos uma única TED do Ministério da Fazenda pelo valor integral, em conta vinculada a um só plano deste recorte, a partir da emissão da ordem. Contas compartilhadas e repasses fracionados precisam de outra conferência.</p>
    <p>Os relatórios são declarações do executor no módulo de novos relatórios. Valores podem incluir rendimentos. Um pagamento sozinho não comprova a entrega. Os cruzamentos com a Prefeitura foram revisados em 27/12/2026.</p>
    ${link(data.city,'Beneficiário')} · ${link(rows[0].source,'Planos no Transferegov')}
    <p><a download="fontes-emendas.json" href="data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data.sources,null,2))}">Baixar consultas e códigos SHA-256</a></p></details>
    <div data-list></div>
    </div>`;
    function card(x){
        const tag=x.status==='IMPEDIDO'?'Plano impedido':confirmed.includes(x)?'Crédito localizado':x.orders.length?'Ordem bancária':'Em conferência';
        const title=x.goals[0]?.[0]||x.purpose||'Objeto a confirmar';
        return `<article><span class="plan-tag">${tag}</span><h4>${e(x.author)} · ${x.year}</h4>
        <p>${e(title.length>110?title.slice(0,107)+'…':title)}</p><b>${cash(x.amount)}</b> no plano
        <details><summary>Seguir o dinheiro</summary>
        <p>Emenda ${e(x.amendment)} · Plano ${e(x.plan)}</p>
        ${link(x.source,'Planos oficiais · procure '+x.plan)}
        <h4>Para quê?</h4>
        ${x.goals.map(([t,q,u,url])=>`<p>${e(t)}<br>${link(url,'Meta · '+q+' '+u)}</p>`).join('')||'<p>Sem meta localizada.</p>'}
        <h4>O dinheiro chegou?</h4>
        ${x.orders.map(([n,d,s,url])=>`<p>${link(url,n)} · ${day(d)}<br>${e(s)}</p>`).join('')}
        ${confirmed.includes(x)?link(x.credits[0][1],'Crédito de '+cash(x.amount)+' em '+day(x.credits[0][0])):x.shared?'Conta compartilhada entre planos. Crédito individual a confirmar.':'Crédito individual não confirmado.'}
        <h4>O que foi declarado?</h4>
        ${x.reports.map(r=>`<p>${link(r.url,r.kind+' · '+day(r.date))}<br>${e(r.status)} · ${cash(r.amount)} em execução declarada</p>
        ${r.docs.length?link(r.docs[0][2],r.docs.length+' documento(s) de liquidação · '+cash(r.docs.reduce((s,b)=>s+b[1],0))):''}`).join('')||'<p>Sem relatório localizado neste módulo.</p>'}
        ${proof[x.id]?'<h4>Conferência municipal</h4>'+proof[x.id]:'<p>A entrega ainda precisa de conferência municipal.</p>'}
        </details></article>`;
    }
    const summary=root.querySelector('[data-credit-summary]'), resultCount=root.querySelector('[role=status]');
    const input=root.querySelector('input'), select=root.querySelector('select');
    function draw(){
        const q=normalize(input.value.trim());
        const list=rows.filter(x=>(!select.value||String(x.year)===select.value)&&normalize([x.author,x.plan,x.amendment,x.purpose,...x.goals.map(g=>g[0])].join(' ')).includes(q));
        const credited=list.filter(x=>confirmed.includes(x));
        resultCount.textContent=list.length+' de '+rows.length+' planos';
        summary.innerHTML=list.length?`<div class="plan-years"><span>Planos<b>${list.length}</b></span><span>Com ordem de pagamento<b>${list.filter(r=>r.orders.length).length}</b></span><span>Com depósito identificado<b>${credited.length}</b></span><span>Planos impedidos<b>${list.filter(r=>r.status==='IMPEDIDO').length}</b></span></div>
            <p>Um plano pode aparecer em mais de um grupo. A ordem autoriza o pagamento. O depósito mostra que o dinheiro chegou.</p>
            ${credited.length?`<h4>${cash(credited.reduce((s,x)=>s+x.amount,0))}</h4><p>Total parcial dos depósitos que conseguimos ligar a um único plano na seleção. Ainda é preciso conferir como o dinheiro foi usado.</p>`:'<p>Não identificamos depósitos individuais nesta seleção. Isso não significa que o município não recebeu o dinheiro.</p>'}`:'<p>Nenhum plano encontrado. Tente outra palavra ou ano.</p>';
        root.querySelector('[data-list]').innerHTML=list.map(card).join('');
    }
    input.oninput=select.onchange=draw;
    draw();
    if(typeof repassesDados!=='undefined')setupTransfers(root,root.querySelector('.plan-content'));
})();
function setupTransfers(root, pix) {
    const data=repassesDados;
    const e=escapeHtml;
    const cash=n=>n==null?'Sem informação':(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const link=(url,text)=>`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(text)} ↗</a>`;
    const norm=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const sum=(list,key='amount')=>list.reduce((s,x)=>s+x[key],0);
    const groups={'171':'União','241':'União','172':'Estado','242':'Estado','175':'Fundeb','174':'Instituições privadas','244':'Instituições privadas','179':'Outros'};
    const origin=x=>groups[x.code.slice(0,3)]||'Outros';
    const filters=[
        ['Todas as transferências',()=>true],
        ['Educação · FNDE',x=>/^(1714|2412)/.test(x.code)],
        ['Saúde · SUS e convênios',x=>/^(1713|2411|1723|241450|172450|242250)/.test(x.code)],
        ['Convênios federais',x=>/^(1717|2414)/.test(x.code)],
        ['Convênios estaduais',x=>/^(1724|2422)/.test(x.code)],
        ['Registros que citam emendas',x=>/emenda/i.test(x.name)],
        ['Descontos (deduções)',x=>x.amount<0]
    ];
    const select=(name,options)=>`<select aria-label="${name}">${options.map((t,i)=>`<option value="${i}">${t}</option>`).join('')}</select>`;
    const box=document.createElement('div');
    box.className='plan-content';
    pix.before(box);
    const years=['2026','2025'];
    box.innerHTML=`<h3>Emendas e repasses</h3>
        <p>Um <strong>repasse</strong> é dinheiro enviado à Prefeitura, por exemplo, pelo Estado ou pela União.</p>
        <p>Por meio de uma <strong>emenda</strong>, um deputado ou senador indica para onde deve ir parte do orçamento. O dinheiro pode ainda não ter chegado.</p>
        <details class="plan-guide rep-guide"><summary>Como ler os valores</summary>
        <p>Um repasse pode vir de uma emenda ou de outra fonte, como a parte dos impostos que cabe à cidade.</p>
        <p>Se o Estado paga uma emenda e a Prefeitura registra a entrada, o mesmo dinheiro aparece em duas abas. Por isso, não some os valores das abas.</p>
        <p>Para saber se uma obra ou um serviço foi entregue, é preciso conferir também os contratos, os pagamentos e os registros de entrega.</p>
        </details>
        <div class="plan-switch" role="group" aria-label="Origem dos recursos">${['Repasses','Emendas estaduais','Emendas federais'].map((s,i)=>`<button type="button" data-which="${i}">${s}</button>`).join('')}</div>
        <section>
        <p data-intro></p>
        <div class="plan-filter">${select('Ano dos repasses',years)}${select('Tipo de transferência',filters.map(f=>f[0]))}</div>
        <input type="search" aria-label="Buscar repasse" placeholder="Nome, finalidade ou código">
        <div role="status"></div><div data-transfer-list></div>
        <button type="button" data-more>Mostrar mais</button>
        <details class="plan-guide"><summary>Como conferimos os valores</summary>
        <p>Usamos os grupos 17 e 24 das receitas municipais, incluindo deduções. As barras mostram o tamanho dos valores pela classificação do portal. O sinal negativo indica um desconto. Uma linha pode aparecer em mais de um filtro. Contamos cada registro detalhado uma única vez. O portal chama essas categorias de rubricas.</p>
        <p>Conferimos os valores orçados e arrecadados de cada grupo em centavos. Em 2026, a linha 171350300000018 repete o subtotal de vigilância em saúde e fica fora da soma dos detalhes.</p>
        <p>O ano da receita pode ser diferente do ano da indicação ou do depósito. Os valores das abas de emendas não são somados às receitas. O cruzamento estadual exige o CNPJ da Prefeitura, número completo e valor pago idêntico no mesmo ano. Falta de vínculo não comprova ausência de repasse.</p>
        <p>O recebimento não comprova o gasto ou a entrega. A consulta abrange a Prefeitura e não inclui repasses feitos diretamente a outras entidades.</p>
        <div data-source></div></details></section>`;
    const [year,kind]=box.querySelectorAll('select');
    const search=box.querySelector('input'), section=box.querySelector('section');
    const status=box.querySelector('[role=status]'), list=box.querySelector('[data-transfer-list]'), more=box.querySelector('[data-more]');
    const buttons=[...box.querySelectorAll('button[data-which]')];
    const stateUrl='https://www.transparencia.sp.gov.br/EmendasParlamentares/Concedidas';
    let mode=0, limit=8;
    function readable(x){
        const names={
            '171452010102001':'Alimentação escolar · FNDE/PNAE',
            '171452010102002':'Alimentação nas creches · FNDE/PNAE',
            '171453010102001':'Transporte escolar · FNDE/PNATE',
            '171450010102001':'Salário-educação',
            '241250910102006':'Construção da creche Helena Galimberti · FNDE',
            '171799010101001':'Restauro do Complexo Fepasa · IPHAN',
            '175150010102001':'Educação básica · Fundeb'
        };
        return e(names[x.code]||x.name.toLowerCase());
    }
    function pressRefs(x){
        if(data.pressPending)return '<p>Consulta à Imprensa Oficial pendente.</p>';
        if(!x.refs?.length)return '<p>Sem empenho vinculado por esta busca. A execução precisa de conferência.</p>';
        return `<details><summary>Empenhos com a mesma fonte · ${x.refs.length}</summary>
        <p>O extrato cita ${e(x.refs[0].label)}. A busca compara a descrição do convênio e o ano do empenho. Para salário-educação, reconhece também a sigla QSE. Um empenho reserva verba. A lista não comprova pagamento, entrega ou uso desta parcela específica.</p>
        ${x.refs.map(r=>`<p>${link(r.url,'Empenho '+r.number)} · ${cash(Number(r.value.replace(/[.,]/g,'')))}<small>Publicação de ${e(r.date.split('-').reverse().join('/'))} · pág. ${r.page}</small></p>`).join('')}</details>`;
    }
    function cityProof(x,city){
        const code=x.code;
        let note='';
        if(code==='241250910102006' && x.name.includes('960679')){
            note=`<p>O termo 960679/24 aparece na rubrica da creche Helena Galimberti. Em outubro de 2026 a Prefeitura descreveu as etapas da obra. Para verificar o uso desta parcela, falta ligar o pagamento às medições da construção.</p>
            ${link('https://jundiai.sp.gov.br/noticias/2026/10/09/nova-emeb-helena-galimberti-vai-ampliar-atendimento-a-educacao-infantil-no-cidade-nova-prefeitura-esclarece-etapas-da-obra/','Andamento da escola')}`;
        }else if(['242999010108012','242999010108013'].includes(code) && /KIKO|DEP.FEDERAL/.test(x.name)){
            note='<p><b>Origem em revisão.</b> A classificação é estadual, mas a descrição menciona uma fonte federal. Mantivemos a classificação original na soma.</p>';
        }
        return `<p>Na fonte · ${e(x.name)}</p><p>Rubrica ${code} · ${code.startsWith('17')?'Transferência corrente':'Transferência de capital'}<br>${city.rows.every(row=>row.budget===0)?'Previsão indisponível nesta consulta':'Orçado · '+cash(x.budget)}<br>Registrado · ${cash(x.amount)}</p>
        ${link(city.url,'Receitas da Prefeitura · linha '+x.pos)}${note}
        <p>Procure o código da rubrica no arquivo. A posição corresponde à coleta indicada.</p>${pressRefs(x)}`;
    }
    function draw(reset=true){
        if(mode===2)return;
        limit=reset?8:limit+8;
        const y=years[+year.value], city=data['city'+y], sp=data['sp'+y], src=mode?sp:city;
        const q=norm(search.value.trim());
        const rows=(src.rows||[]).filter(x=>mode?norm([x.number,x.author,x.purpose,x.agency,x.stage,x.code].join(' ')).includes(q):
            filters[+kind.value][1](x)&&norm([x.name,readable(x),x.code,origin(x),...(x.refs||[]).map(r=>r.number)].join(' ')).includes(q));
        const warning=src.pending||(city.pending&&mode)?'<p><b>Atualização pendente.</b> Veja a data da última consulta disponível.</p>':'';
        if(!mode)rows.sort((a,b)=>b.amount-a.amount);
        const total=sum(rows);
        let heading=warning+`<small>${mode?'Ano de indicação':'Ano de registro'} · ${y} · Coleta de ${src.date||'data indisponível'}</small>`;
        if(mode){
            heading+=`<h4>${rows.length} indicações · ${rows.filter(x=>x.code).length} com receita localizada</h4>
            <p>O ano da indicação pode ser diferente do ano em que a Prefeitura recebeu o dinheiro.</p>`;
        }else if(rows.length){
            const bars=[...new Set(rows.map(origin))].map(k=>[k,sum(rows.filter(x=>origin(x)===k))]).sort((a,b)=>b[1]-a[1]);
            const max=Math.max(1,...bars.map(b=>Math.abs(b[1])));
            heading+=`<h4>${cash(total)}</h4><p>Total de ${rows.length} ${rows.length===1?'registro':'registros'}, já com os descontos. Os dados podem mudar.</p>
            ${bars.map(([label,n])=>`<div class="rep-bar"><span>${label}</span><strong>${cash(n)}</strong><i style="width:${100*Math.abs(n)/max}%"></i></div>`).join('')}`;
        }
        status.innerHTML=heading+(rows.length?'':'<p>Nenhum registro disponível para este filtro.</p>');
        box.querySelector('[data-source]').innerHTML=src.rows?mode?
            `<p>${link(stateUrl,'Portal do Estado')} · Tipo concedidas, beneficiário JUNDIA, ano ${y}. Filtramos o CNPJ 45.780.103/0001-50.</p>
            <a download="consulta-sp-${y}.json" href="data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({url:sp.url,paginas:sp.sources},null,2))}">Baixar filtros e códigos SHA-256</a>`:
            `<p>${link(city.url,'Consulta oficial de '+y)}</p>${city.totals.map(x=>`<p>${x.code} · ${cash(x.amount)}</p>`).join('')}<small>SHA-256 · ${city.sha256}</small>`:'';
        list.innerHTML=rows.slice(0,limit).map(x=>{
            if(!mode){
                const match=sp.rows?.find(s=>s.code===x.code);
                return `<article><span class="plan-tag">${origin(x)}</span>${x.refs?.length?'<small>'+x.refs.length+' empenho(s) com a mesma fonte</small>':''}<p>${readable(x)}</p><b>${cash(x.amount)}</b>
                <details><summary>Conferir receita</summary>${cityProof(x,city)}
                ${match?link(stateUrl,match.author+' · '+match.number):''}</details></article>`;
            }
            const match=city.rows?.find(r=>r.code===x.code);
            return `<article><span class="plan-tag">${e(x.stage||'Situação não informada')}</span><h4>${e(x.author||'Autoria não informada')}</h4>
            <p>${e(x.number)} · ${e(x.agency||'')}</p><p>${e((x.purpose||'Objeto não informado').toLowerCase())}</p>
            <b>Pago pelo Estado · ${cash(x.paid)}</b>
            <p>${match?'Número e valor conferidos na receita municipal':'Receita municipal a confirmar'}</p>
            <details><summary>Seguir o dinheiro</summary>
            <p>Previsto · ${cash(x.planned)}<br>Reservado (empenhado) · ${cash(x.committed)}<br>Reconhecido como devido (liquidado) · ${cash(x.liquidated)}</p>
            ${link(stateUrl,'Consultar no Estado')}<p>Pesquise pela emenda ${e(x.number)} em ${y}.</p>
            ${match?cityProof(match,city):''}<p>Uso final a verificar nos documentos de execução.</p></details></article>`;
        }).join('');
        more.hidden=rows.length<=limit;
    }
    function switchMode(i){
        mode=i;
        buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
        section.hidden=i===2;
        pix.hidden=i!==2;
        kind.hidden=i!==0;
        box.querySelector('[data-intro]').textContent=i===1?
            'Veja as emendas indicadas por deputados estaduais para a Prefeitura de Jundiaí. Compare o que São Paulo pagou com o que a Prefeitura registrou.':
            'Veja quanto a Prefeitura registrou de cada fonte, com ou sem emenda.';
        year.setAttribute('aria-label',i===1?'Ano da indicação':'Ano de registro');
        search.placeholder=i===1?'Autor, finalidade ou número':'Nome, finalidade ou código';
        search.setAttribute('aria-label',i===1?'Buscar emenda estadual':'Buscar repasse');
        search.value='';
        if(i===2 && data.pixPending && !pix.querySelector('[data-warning]'))pix.insertAdjacentHTML('afterbegin','<p data-warning>Atualização das transferências especiais pendente. Mantivemos a última coleta.</p>');
        draw();
    }
    buttons.forEach((b,i)=>b.onclick=()=>switchMode(i));
    search.oninput=year.onchange=kind.onchange=()=>draw();
    more.onclick=()=>draw(false);
    switchMode(location.hash==='#emendas'?2:0);
}
function setupManagement(){
    const home=document.getElementById('management-home');
    const back=document.getElementById('management-back');
    const plans=document.getElementById('planos');
    const transfers=document.getElementById('emendas');
    const timeline=document.createElement('section');
    timeline.id='historico';
    transfers.after(timeline);
    const works=document.createElement('section');
    works.id='obras';
    timeline.after(works);
    function showWorks(){
        const list=typeof recordAudit==='undefined'?[]:recordAudit.obras||[];
        const cash=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
        const e=escapeHtml;
        const cards=list.map(x=>{
            const report=typeof indirectReport==='undefined'?null:indirectReport;
            const matches=report?.works?.[x.num+'/'+x.year]||[];
            const total=matches.reduce((sum,row)=>sum+row.amount,0);
            const lines=matches.map(row=>{
                const links=row.lines.map(([period,pos,value])=>{
                    const [year,month]=period.split('-');
                    const source=report.years[year].find(item=>item.month===Number(month));
                    return `<li><a href="${e(source.url)}" target="_blank" rel="noopener noreferrer">${month}/${year} · linha ${pos} ↗</a><br>${cash(value)}</li>`;
                }).join('');
                return `<p>Empenho ${e(row.key)} · ${cash(row.amount)}</p><ul>${links}</ul>`;
            }).join('');
            const months=Object.entries(report?.years||{}).flatMap(([year,rows])=>rows.filter(m=>m.sha256).map(m=>String(m.month).padStart(2,'0')+'/'+year));
            const url='https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Contrato?tipo=C&ano='+x.year+'&secretaria=0&contrato='+x.num+'&tipo_contrato=1';
            return `<article><h4>${e(x.title)}</h4>
                <small>Contrato ${x.num}/${x.year} · ${e(x.company)}</small>
                <p>Valor do contrato<br><strong>${cash(x.amount)}</strong></p>
                <p>Reservado pela Prefeitura<br><strong>${cash(x.reserved)}</strong></p>
                <p>${matches.some(row=>row.different)?'Possíveis pagamentos no TCESP':'Pagamentos localizados no TCESP'}<br><strong>${matches.length?cash(total):'A confirmar'}</strong></p>
                ${matches.some(row=>row.different)?'<p>Vínculo a confirmar. O nome da empresa difere entre as fontes.</p>':''}
                <small>${months.length?'Último mês consultado com registros · '+months.at(-1):'Sem período disponível'}</small>
                <p>Prazo do contrato · ${e(x.deadline)}</p>
                ${x.progress?`<p>Andamento do projeto · <strong>${e(x.progress)}</strong><br>Fim previsto pelo Observatório · ${e(x.end)}</p>`:'<p>Andamento a confirmar no Observatório.</p>'}
                <details><summary>Como conferir esta obra</summary>
                <p>Buscamos os pagamentos da Prefeitura pelo número e ano da reserva (empenho). Conferimos a data e o valor da reserva e se o CNPJ coincide entre os registros do Tribunal.</p>
                ${lines?`<p>CNPJ no TCESP · ${e(matches[0].cnpj)}</p>${lines}`:'<p>A falta de um pagamento nos arquivos consultados não significa que a Prefeitura não pagou.</p>'}
                <p>O contrato aparece em ${x.lines.length} registros. Contamos o valor uma só vez.</p>
                <p>O projeto inclui outras etapas além da obra. Por isso, o percentual e o prazo do projeto podem diferir dos da construção.</p>
                <p><a href="${e(url)}" target="_blank" rel="noopener noreferrer">Consultar contrato ${x.num}/${x.year} ↗</a></p>
                <p><a href="${e(x.url)}" target="_blank" rel="noopener noreferrer">Ver projeto no Observatório ↗</a></p></details>
            </article>`;
        }).join('');
        works.innerHTML=`<div class="plan-content"><h3>Obras públicas</h3>
            ${cards?`<small>Saúde · Consulta de ${new Date(recordAudit.time).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}</small>
            <p>Acompanhamos duas obras em unidades de saúde. O valor reservado é o que a Prefeitura separou para pagar o contrato.</p>
            <p><strong>Dados parciais.</strong> Os pagamentos encontrados podem não cobrir todos os meses. A entrega de cada obra ainda precisa de confirmação.</p>${cards}`:'<p>Os contratos estão em conferência.</p>'}</div>`;
    }

    let archive;
    function loadHistory(){
        if (!archive) archive = new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            script.src='historico.js';
            script.onload=()=>timeline.accounts ? resolve(timeline.accounts) : reject(new Error('Histórico incompleto'));
            script.onerror=()=>{
                script.remove();
                reject(new Error('Histórico indisponível'));
            };
            document.head.append(script);
        }).catch(error=>{archive=null;throw error;});
        return archive;
    }
    window.cityArchive = async (year,council=false) => (await loadHistory())(year,council);
    const historyPanel=document.querySelector('#council-finance .council-trend');
    historyPanel.addEventListener('toggle',async()=>{
        if (!historyPanel.open || historyPanel.dataset.ready) return;
        const container = historyPanel.querySelector('div');
        container.textContent='Carregando pagamentos…';
        try {
            await loadHistory();
            timeline.renderCouncilTrend(container);
            historyPanel.dataset.ready='true';
        } catch {
            container.textContent='Não foi possível carregar. Feche e abra novamente para tentar.';
        }
    });
    async function showHistory(){
        if(timeline.childElementCount)return;
        timeline.innerHTML='<div class="plan-content" role="status">Carregando o histórico…</div>';
        try {
            await loadHistory();
            timeline.renderSeries();
        } catch(error) {
            timeline.innerHTML='<div class="plan-content">Histórico indisponível. <button type="button">Tentar novamente</button></div>';
            timeline.querySelector('button').onclick=()=>{timeline.replaceChildren();showHistory();};
        }
    }
    const face=document.querySelector('.brand img').getAttribute('src');
    const topics=[
        ['planos','Promessas de governo','O que o prefeito propôs e o que já tem comprovação?',
         '<g transform="rotate(9 63 40)"><rect x="40" y="10" width="47" height="61" rx="7" fill="#fffcf4"/><rect x="52" y="6" width="22" height="10" rx="4" fill="#f2b1ce"/><path d="m51 32 4 4 7-9m-11 23 4 4 7-9M68 33h10M68 51h10"/></g>'],
        ['planejamento','Metas e orçamento','Veja as metas de cada ano e entenda como a cidade planeja os gastos.',
         '<path fill="#fffcf4" d="M33 18 50 9l19 10 18-9v53L69 73 50 63 33 73Z"/><path d="M50 9v54m19-44v54" stroke="#ba9bbd"/><path d="M49 49q12-14 19 0l10-9" stroke-dasharray="3 5"/><path fill="#83d6b9" d="M70 39q-21-20-7-28a13 13 0 0 1 19 11q0 6-12 17Z"/><circle cx="70" cy="21" r="4" fill="#fff"/>'],
        ['repasses','Emendas e repasses','Quem indicou os recursos e quanto a Prefeitura recebeu?',
         '<g transform="rotate(14 60 40)"><rect x="28" y="17" width="59" height="39" rx="6" fill="#87d8ba"/><circle cx="57" cy="36" r="12" fill="#ebffe5"/><path d="M36 35h3m36 0h4"/></g><circle cx="70" cy="55" r="17" fill="#ffcb6b"/><path d="M75 49c-11-7-15 6-5 6s1 13-6 5m6-15v20"/>'],
        ['historico','Jundiaí ao longo do tempo','Compare receitas e pagamentos desde 2003.',
         '<rect x="31" y="10" width="58" height="60" rx="9" fill="#fffcf4"/><path d="M43 56V45h9v11m7 0V35h9v21m7 0V24h8v32" fill="#bc94ec"/><path d="M40 37l15-13 6 3 10-10m-7 0h7v7" stroke="#c84c80"/>'],
        ['obras','Obras públicas','Acompanhe os contratos e os prazos de duas obras de saúde.',
         '<path d="M32 66h56M44 66V19h10v47m1-47 11-8 20 12H28l16-12 10 8M77 24v17m-4 0a5 5 0 1 0 8 0"/><rect x="63" y="51" width="24" height="15" rx="2" fill="#fbb566"/>']
    ];
    home.querySelector('.management-grid').innerHTML=topics.map(([id,title,desc,art])=>
        `<${id?'a href="#'+id+'"':'div'} class="management-card">
            <svg viewBox="0 0 96 88" aria-hidden="true" fill="none" stroke="#50204f" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
              ${art}<image href="${escapeHtml(face)}" width="48" height="40" x="3" y="42"/>
            </svg>
            <span><strong>${title}</strong><span>${desc}</span>${id?'':'<small>Em breve</small>'}</span>
            ${id?'<b aria-hidden="true">→</b>':''}</${id?'a':'div'}>`).join('');
    function display(route){
        const [hash,code]=route.split('/');
        const showPlans=['#planos','#planejamento'].includes(hash);
        const showTransfers=['#repasses','#emendas'].includes(hash);
        timeline.hidden=hash!=='#historico';
        if(!timeline.hidden)showHistory();
        works.hidden=hash!=='#obras';
        if(!works.hidden)showWorks();
        home.hidden=showPlans||showTransfers||!timeline.hidden||!works.hidden;
        back.hidden=!home.hidden;
        plans.hidden=!showPlans;
        transfers.hidden=!showTransfers;
        if(showPlans){
            plans.dispatchEvent(new CustomEvent('open-plans',{detail:{mode:hash==='#planejamento'?2:0,code}}));
        }
        if(showTransfers)transfers.querySelector(hash==='#emendas'?'[data-which="2"]':'[data-which="0"]').click();
    }
    function follow(){
        if(!['#gestao','#obras','#historico','#planos','#planejamento','#repasses','#emendas'].includes(location.hash.split('/')[0]))return;
        switchTab('gestao');
        display(location.hash);
        if(!location.hash.includes('/'))requestAnimationFrame(()=>scrollToTab('gestao'));
    }
    back.onclick=()=>{
        history.replaceState(null,'','#gestao');
        display('#gestao');
        scrollToTab('gestao');
    };
    document.querySelector('[data-tab="gestao"]').addEventListener('click',()=>display('#gestao'));
    window.addEventListener('hashchange',follow);
    display('#gestao');
    follow();
}
setupManagement();
function showDataChanges(){
    const guide=document.getElementById('quality-guide');
    if(!guide || typeof portalRuns==='undefined' || typeof recordRuns==='undefined')return;
    const names={paid:'Pagamentos',checked:'Despesas liquidadas',booked:'Valores empenhados',budget:'Orçamento',revenue:'Receitas'};
    const cash=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const events=[];
    for(const run of portalRuns){
        if(run.status!=='ok')continue;
        const lines=run.changes.filter(x=>names[x.mode] && Number.isSafeInteger(x.before) && Number.isSafeInteger(x.after)).map(x=>
            `<p><strong>${x.key.startsWith('PMJ')?'Prefeitura':'Câmara'} · ${escapeHtml(x.key.slice(-4))}</strong><br>${names[x.mode]}<br>Antes · ${cash(x.before)}<br>Depois · ${cash(x.after)}</p>`);
        if(lines.length)events.push([run.time,'Contas',lines.join('')]);
    }
    for(const run of recordRuns){
        if(!run.ok || !(run.added||run.updated||run.removed))continue;
        events.push([run.time,'Documentos',`<p>Novos registros · ${Number(run.added)||0}<br>Alterados · ${Number(run.updated)||0}<br>Saíram do catálogo · ${Number(run.removed)||0}</p>`]);
    }
    const log=document.createElement('details');
    log.id='data-changes';
    guide.after(log);
    log.innerHTML='<summary>O que mudou nos dados?</summary>';
    log.addEventListener('toggle',()=>{
        if(!log.open||log.childElementCount>1)return;
        const items=events.sort((a,b)=>Date.parse(b[0])-Date.parse(a[0])).map(([time,title,content])=>
            `<details><summary>${title} · ${new Date(time).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'})}</summary>${content}</details>`).join('');
        log.insertAdjacentHTML('beforeend',`<p>Aqui aparecem as mudanças nas contas da Prefeitura e da Câmara e no catálogo municipal. Guardamos até 90 conferências por rotina. As fontes podem atualizar valores ou mudar o que exibem.</p>${items||'<p>Nenhuma mudança registrada nesse período.</p>'}`);
    });
}
showDataChanges();
