(() => {
    const entities = [
        ['cultura','Fundação Casa da Cultura e Esportes','Cultura e esporte','https://cultura.jundiai.sp.gov.br/transparencia/'],
        ['tvtec','Fundação Escola TVTEC','Formação e comunicação. O TCESP usa o nome TVE.','https://tvtecjundiai.com.br/transparencia/'],
        ['dae','DAE Jundiaí','Água e esgoto · Sociedade de economia mista','https://daejundiai.com.br/transparencia/'],
        ['japi','Fundação Serra do Japi','Preservação ambiental','https://serradojapi.jundiai.sp.gov.br/transparencia/'],
        ['fumas','FUMAS · Histórico','Fundação Municipal de Ação Social · Extinta em 01/01/2026','https://jundiai.sp.gov.br/habitacao-social/'],
        ['cijun','CIJUN','Companhia de Informática de Jundiaí','https://cijun.sp.gov.br/transparencia/'],
        ['fmj','Faculdade de Medicina de Jundiaí','Ensino e saúde','https://fmj.br/portal-da-transparencia/'],
        ['egp','Escola de Gestão Pública','Formação de servidores','https://egp.jundiai.sp.gov.br/transparencia/'],
        ['esef','Escola Superior de Educação Física','Ensino e esporte','https://esef.br/portal-da-transparencia/'],
        ['iprejun','IPREJUN','Previdência dos servidores municipais','https://iprejun.sp.gov.br/x/menu?p=29']
    ];
    const panel=document.createElement('section');
    panel.id='tab-entidades';
    panel.className='tab-panel';
    panel.dataset.tabPanel='entidades';
    panel.setAttribute('aria-label','Administração indireta');
    const tab=document.createElement('button');
    tab.type='button';
    tab.className='tab-button';
    tab.dataset.tab='entidades';
    tab.setAttribute('aria-controls',panel.id);
    tab.setAttribute('aria-pressed','false');
    tab.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V8l10-5v18M13 10h8v11H3M7 10h2m-2 4h2m-2 4h2m7-4h2m-2 4h2"/></svg> Entidades';
    document.querySelector('[data-tab="gestao"]').before(tab);
    document.getElementById('tab-prefeitura').after(panel);
    const box = document.createElement('div');
    box.className='indirect wrap';
    box.innerHTML=`
    <style>
    .indirect{border:1px solid var(--line);border-radius:24px;background:var(--paper);color:var(--ink);margin-bottom:28px;overflow:hidden}
    #tab-entidades{padding-bottom:28px}
    .indirect .im-intro{display:grid;gap:10px;padding-bottom:16px;border-bottom:1px solid var(--line)}
    .indirect .im-intro a{justify-self:start;font-size:.9rem}
    .indirect article[hidden]{display:none}
    #tab-entidades>h2{margin-bottom:18px}
    .indirect .im-menu{display:flex;flex-wrap:wrap;gap:6px;padding:6px;border-radius:20px;background:var(--soft)}
    .indirect .im-menu button,.indirect .im-more{font:inherit;font-size:.92rem;font-weight:800;border:none;background:none;color:var(--ink);flex:1;padding:11px 8px;border-radius:16px;cursor:pointer}
    .indirect .im-menu button[aria-pressed=true],.indirect .im-more{background:var(--ink);color:var(--cream)}
    .indirect .im-more{justify-self:start;padding-inline:20px}
    .indirect details{border-top:1px solid var(--line);padding:12px 0}
    .indirect summary{cursor:pointer;font-weight:750}
    .indirect summary p{font-size:.94rem;font-weight:500;margin-top:5px}
    .indirect details nav{margin-top:14px;font-size:.94rem}
    .indirect .im-plan{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 30px}
    .indirect .im-plan .im-row{display:flex;flex-direction:column;justify-content:end}
    .indirect .im-plan .im-row strong{text-align:left}
    .indirect input{background:var(--cream);padding:14px;border:1px solid var(--line);border-radius:14px;width:100%;font:inherit;color:var(--ink)}
    .indirect input::placeholder{color:var(--muted)}
    .indirect .im-results{overflow-wrap:anywhere;min-width:0}
    .indirect .im-results>div{display:grid;gap:4px;padding:14px 0;border-top:1px solid var(--line)}
    .indirect .im-row small{grid-column:1/-1}
    .indirect .im-content nav{overflow-wrap:anywhere}
    .indirect .im-period{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:800}
    .indirect #im-year{width:auto;font-weight:750;padding:9px 12px}
    .indirect .im-comparison,.indirect .im-warning{border-radius:16px;background:var(--soft);padding:14px;display:grid;gap:5px}
    .indirect .im-warning{background:var(--cream);border:1px solid var(--line);font-size:.92rem}
    .indirect .im-warning p::first-letter{text-transform:uppercase}
    .indirect .im-series details p{margin-top:10px;font-size:.92rem}
    @media(max-width:380px){.indirect .im-series .im-row{font-size:.88rem}}
    @media(max-width:1150px){#tabs-nav{grid-column:1/-1;justify-content:center}}
    @media(max-width:700px){
      #tabs-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;width:100%}
      #tabs-nav .tab-button{flex-direction:column;font-size:clamp(.62rem,2.93vw,.86rem);padding:10px 0;gap:5px}
      #tabs-nav .tab-button svg{width:20px;height:20px}
      .indirect .im-menu{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
      .indirect .im-menu button{font-size:.86rem;padding:10px 1px}
      .indirect .im-menu button:last-child:nth-child(odd){grid-column:1/-1}
      .indirect .im-plan{grid-template-columns:1fr}
    }
    .indirect section{padding:clamp(16px,3vw,32px);display:grid;gap:14px}
    .indirect select{font:inherit;background:var(--cream);border:1px solid var(--line);border-radius:14px;color:var(--ink);padding:12px;width:100%;min-width:0}
    .indirect h3{font:800 clamp(1.45rem,3vw,2rem)/1.1 var(--title);margin:0}
    .indirect p,.indirect small{color:var(--muted);line-height:1.5;margin:0}
    .indirect a{font-weight:750;color:var(--ink);text-decoration:underline;text-underline-offset:3px}
    .indirect nav{display:flex;gap:12px 24px;flex-wrap:wrap}
    .indirect article{display:grid;gap:12px;min-width:0}
    .indirect .im-row{display:grid;gap:7px;grid-template-columns:auto 1fr}
    .indirect .im-row strong{text-align:right;font-variant-numeric:tabular-nums}
    .indirect .im-track{grid-column:1/-1;background:var(--soft);border-radius:10px;height:12px;overflow:hidden}
    .indirect i{height:100%;display:block;background:#9451b9;border-radius:10px}
    .indirect .im-note{border-top:1px solid var(--line);padding-top:14px}
    </style>
    <section>
      <div class="im-intro">
        <h3>O que isso quer dizer?</h3>
        <p>Alguns serviços da cidade ficam a cargo de entidades ligadas à Prefeitura, mas com gestão e contas próprias. Juntas, elas formam a <strong>administração indireta</strong>.</p>
        <p>Por exemplo, a DAE cuida da água e do esgoto. Já a Fundação Serra do Japi ajuda a preservar a serra.</p>
        <p>Por isso, aqui você pode consultar as contas de cada entidade separadamente.</p>
        <a href="https://transparencia.jundiai.sp.gov.br/administracao-indireta/" target="_blank" rel="noopener noreferrer">Ver no Portal da Transparência ↗</a>
      </div>
      <label for="im-select"><strong>Qual entidade você quer acompanhar?</strong></label>
      <select id="im-select" autocomplete="off"><option value="">Escolha uma entidade</option></select>
      <article hidden></article>
      <small class="im-note">Fonte dos pagamentos · <a href="https://transparencia.tce.sp.gov.br/apis" target="_blank" rel="noopener">TCESP ↗</a>. Cada barra soma os registros “Valor Pago” do mês informado pelo Tribunal. A data de emissão pode ser anterior. Clique no mês para consultar o arquivo de Jundiaí.</small>
    </section>`;
    const select=box.querySelector('select');
    const fmt=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
    const link=(url,label)=>`<a target="_blank" rel="noopener noreferrer" href="${url}">${label} ↗</a>`;
    const {years}=indirectReport;
    let selectedYear=Math.max(...Object.keys(years));
    const monthNames=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    for(const [id,title] of entities) select.add(new Option(title,id));
    const note=box.querySelector('section > .im-note');
    function showDAE(article,url){
        const {date,contracts,bids,budget,annual,monthly,urls}=daeReport;
        const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
        const fileLinks=files=>files.map(([name,href])=>link(escape(href),escape(name))).join('');
        const money=value=>fmt.format(value/100);
        article.innerHTML=`<h3>DAE Jundiaí</h3>
          <p>Água e esgoto · Sociedade de economia mista</p>
          <nav class="im-menu" aria-label="Assuntos da DAE"></nav>
          <article class="im-content"></article>
          <small class="im-note">Consulta em ${date} · ${link(url,'Transparência da DAE')}</small>`;
        const menu=article.querySelector('.im-menu');
        const content=article.querySelector('.im-content');
        function plan(){
            const simple={
                7042:'Aumentar a disponibilidade de água',7036:'Ampliar e remanejar redes de esgoto',
                7005:'Construir um depósito de materiais',7034:'Ampliar e remanejar redes de água',
                7035:'Reduzir perdas físicas e comerciais',7030:'Manter e ampliar o armazenamento e o tratamento de água',
                7041:'Ampliar e adaptar o Mundo das Crianças',7037:'Sistema de abastecimento do Vetor Oeste'
            };
            const bars=budget.actions.map(([code,title,value])=>{
                const share=value/budget.total*100;
                return `<div class="im-row"><span>${escape(simple[code]||title)}</span>
                  <strong>${money(value)} · ${share.toLocaleString('pt-BR',{maximumFractionDigits:1})}%</strong>
                  <div class="im-track"><i style="width:${share}%"></i></div>
                  <small>Ação ${code}</small></div>`;
            }).join('');
            content.innerHTML=`<p>Investimentos previstos para 2026</p><h3>${money(budget.total)}</h3>
              <p>Este é o orçamento aprovado. Os pagamentos efetivos podem ser diferentes. Cada barra mostra a parcela reservada para uma ação.</p>
              <div class="im-plan">${bars}</div>
              <nav>${link(budget.pdf+'#page=294','Conferir na lei · pág. 294')}</nav>
              <details><summary>Orçamentos por ano</summary><nav>${Object.keys(budget.years).reverse().map(y=>link(budget.years[y],y)).join('')}</nav></details>`;
        }
        function documents(){
            content.innerHTML=`<h3>Balanços e balancetes</h3>
              <p>O balancete mostra os saldos das contas. Escolha um mês de 2026 para abrir o documento.</p>
              <nav>${fileLinks(monthly)}</nav>
              <p>O balanço anual apresenta os bens, as obrigações e o patrimônio da DAE. A demonstração de resultado mostra as receitas e despesas do período.</p>
              <div>${annual.map((r,i)=>`<details ${i===0?'open':''}><summary>${escape(r.name)}</summary><nav>${fileLinks(r.files)}${link(r.source,'Página do ano')}</nav></details>`).join('')}</div>
              <nav>${link(urls[3],'Balanços')}${link(urls[4],'Balancetes')}</nav>`;
        }
        function catalogue(isBid){
            const source=urls[isBid?1:0];
            const records=isBid?bids:contracts;
            const clean=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
            content.innerHTML=`<h3>${isBid?'Licitações e compras de 2026':'Contratos ativos'}</h3>
              <p>${isBid?'Inclui dispensas e inexigibilidades. Consulte o Compra Aberta para ver os editais em andamento.':'A lista da DAE inclui convênios e pode reunir vários contratos em um registro. Abra cada item para consultar os anexos.'}</p>
              <nav>${link(source,'Lista oficial')}${isBid?link('https://compraabertadae.jundiai.sp.gov.br/','Compra Aberta'):''}</nav>
              <input type="search" aria-label="Buscar registros" placeholder="Buscar por número ou assunto">
              <small role="status"></small><div class="im-results"></div>
              <button type="button" class="im-more">Mostrar mais</button>`;
            const input=content.querySelector('input');
            const more=content.querySelector('button');
            const results=content.querySelector('.im-results');
            let items=[];
            function append(){
                const start=results.children.length;
                for(const r of items.slice(start,start+8)){
                    const el=document.createElement('details');
                    const line=isBid?`Processo ${escape(r.process)} · ${escape(r.status)}`:'';
                    el.innerHTML=`<summary>${escape(r.name)}<p>${escape(r.text)}</p></summary>
                        <small>${line}</small>
                        ${r.files.length?'':'<p>Consulte a página de origem para verificar os anexos.</p>'}
                        <nav>${fileLinks(r.files)}${link(r.source||source,'Página de origem')}</nav>`;
                    results.append(el);
                }
                more.hidden=results.children.length>=items.length;
            }
            function filter(){
                const words=clean(input.value.trim()).split(/\s+/);
                items=records.filter(r=>{
                    const text=clean([r.name,r.text,r.process,r.status].join(' '));
                    return words.every(w=>text.includes(w));
                });
                content.querySelector('small').textContent=items.length?items.length+' de '+records.length+' registros':'Nenhum resultado. Tente outro termo.';
                results.replaceChildren();
                append();
            }
            input.oninput=filter;
            more.onclick=append;
            filter();
        }
        for(const [label,draw] of [['Investimentos',plan],['Contratos',()=>catalogue(false)],['Licitações',()=>catalogue(true)],['Balanços',documents]]){
            const button=document.createElement('button');
            button.type='button';
            button.textContent=label;
            button.onclick=()=>{
                for(const b of menu.children) b.setAttribute('aria-pressed',b===button);
                draw();
            };
            menu.append(button);
        }
        menu.firstElementChild.click();
    }
    function showOther(article,id){
        const data=entityReport[id];
        const history=id==='fumas';
        const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
        const cash=n=>fmt.format(n/100);
        const files=items=>items.map(([name,url])=>link(esc(url),esc(name))).join('');
        const month=n=>monthNames[n-1];
        const menu=history?['Pagamentos','Publicações','Serviços atuais']:['Resultado','Compras','Contratos','Balanços','Receitas e despesas'];
        article.innerHTML=`<h3>${history?'FUMAS · Histórico':'CIJUN'}</h3>
          <p>${history?'A Fundação Municipal de Ação Social foi extinta em 1º de janeiro de 2026. A Prefeitura assumiu seus serviços.':'Companhia de Informática de Jundiaí · Tecnologia para os serviços públicos'}</p>
          <nav class="im-menu" aria-label="Assuntos"></nav>
          <article class="im-content"></article>
          <small class="im-note">${history?link(data.law,'Lei 10.366/2025 · art. 20, pág. 19'):'Consulta em '+data.date+' · '+link('https://cijun.sp.gov.br/transparencia/','Transparência da CIJUN')}</small>`;
        const content=article.querySelector('.im-content');
        const toolbar=article.querySelector('.im-menu');
        function chart(label,amount,maximum,extra){
            const pct=maximum?Math.abs(amount)*100/maximum:0;
            return `<div class="im-row"><span>${label}</span><strong>${cash(amount)}</strong>
              <div class="im-track"><i style="width:${pct}%;${amount<0?'background:#c24c7e':''}"></i></div>
              ${extra?'<small>'+extra+'</small>':''}</div>`;
        }
        function payments(){
            const months=data.months;
            const peak=Math.max(...months.map(r=>Math.abs(r.value)));
            const total=months.reduce((n,row)=>n+row.value,0);
            const identified=months.reduce((n,row)=>n+row.identified,0);
            content.innerHTML=`<p>Pagamentos da FUMAS em 2025 · ${months.length} de 12 meses</p>
              <h3>${cash(total)}</h3>
              <p>${months.length===12?'Total dos pagamentos registrados no ano.':'Soma parcial dos meses disponíveis abaixo. Os meses ausentes não entram na conta.'}</p>
              <details><summary>Quanto foi registrado com CNPJ?</summary>
                <p>${cash(identified)} em registros com dígitos de CNPJ válidos. Os demais pagamentos somam ${cash(total-identified)} e incluem pessoas físicas.</p>
                <small>O grupo com CNPJ também inclui órgãos públicos. A conferência dos dígitos não verifica a situação cadastral.</small>
              </details>
              ${months.map(row=>chart(link(row.url,month(row.month)),row.value,peak,row.count+' lançamentos')).join('')}
              <small>As barras comparam os meses ao de maior valor. Cada mês abre o arquivo do TCESP para Jundiaí. Para reproduzir a soma, filtre o órgão “FUNDAÇÃO MUNICIPAL DE AÇÃO SOCIAL - FUMAS” e o evento “Valor Pago”.</small>
              <button type="button" class="im-more">Baixar resumo mensal em CSV</button>`;
            content.querySelector('button').onclick=()=>{
                const reais=cents=>(cents/100).toFixed(2).replace('.',',');
                const lines=['Ano;Mês;Lançamentos;Pago (R$);Com dígitos de CNPJ válidos (R$);Fonte TCESP;SHA-256'];
                for(const r of months) lines.push([2025,month(r.month),r.count,reais(r.value),reais(r.identified),r.url,r.sha256].join(';'));
                const a=document.createElement('a');
                a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
                a.download='fumas-pagamentos-2025.csv';
                a.click();
                setTimeout(()=>URL.revokeObjectURL(a.href),10000);
            };
        }
        function results(){
            const {net,result}=data.summary;
            const delta=net[1]>0?(net[0]-net[1])/net[1]:null;
            const change=delta===null||delta===0?'Receita líquida':(delta<0?'Queda de ':'Alta de ')+Math.abs(delta).toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:2});
            content.innerHTML=`<p>Receita líquida de 2025 em relação a 2024</p><h3>${change}</h3>
              <p>É a receita dos serviços depois das deduções.</p>
              ${net.map((n,i)=>chart(2025-i,n,Math.max(...net))).join('')}
              <h3>Resultado do ano</h3>
              <p>Depois de considerar receitas, custos, despesas e impostos, a empresa registrou ${result[0]<0?'prejuízo':'lucro'} em 2025.</p>
              ${result.map((n,i)=>chart((2025-i)+(n<0?' · Prejuízo':' · Lucro'),n,Math.max(...result.map(Math.abs)))).join('')}
              <small>As barras de resultado representam o tamanho do lucro ou do prejuízo. Cada gráfico tem sua própria escala.</small>
              <nav>${link(data.pdf,'Conferir demonstrações de 2025')}</nav>`;
        }
        function archive(){
            const groups=[];
            for(const doc of data.annual){
                if(/^Balanço \d{4}/.test(doc[0]))groups.push([]);
                if(groups.length)groups.at(-1).push(doc);
            }
            content.innerHTML=`<h3>Balancetes de 2026</h3><nav>${files(data.monthly)}</nav>
              <h3>Balanços anuais</h3><div>${groups.map((g,i)=>`<details ${i?'':'open'}><summary>${esc(g[0][0])}</summary><nav>${files(g)}</nav></details>`).join('')}</div>
              <nav>${link('https://cijun.sp.gov.br/transparencia/demonstracoes-financeiras/','Outros períodos')}</nav>`;
        }
        function browse(contracts=false){
            const categories={'rce-eletronico':'RCE eletrônico','rce-presencial':'RCE presencial'};
            const records=history?data.pages:data.bids.map(row=>({
                ...row,
                mode:categories[row.source.split('/').at(-2)]||'',
                files:contracts?row.files.filter(([s])=>/^(CTO\b|Contrato\b)/i.test(s)):row.files
            })).filter(row=>row.files.length);
            const processCount=new Set(records.map(r=>r.process)).size;
            content.innerHTML=`<h3>${history?'Imprensa Oficial · 2025':contracts?'Contratos e autorizações':'Compras e licitações'}</h3>
              <p>${history?'Páginas com referências à FUMAS em contratos, aditivos ou processos FMS. Uma página pode conter vários atos.':contracts?'Processos com anexos identificados pela CIJUN como CTO, CTO/AFS ou contrato. Um processo pode ter mais de um documento.':'Dispensas, inexigibilidades e licitações RCE. Um processo pode estar em mais de uma modalidade.'}</p>
              ${history?'':'<strong>'+processCount+' processos distintos no acervo</strong>'}
              ${history?'':link('https://cijun.sp.gov.br/transparencia/compras-e-licitacoes/','Compras da CIJUN')}
              <input type="search" aria-label="Buscar neste acervo" placeholder="${history?'Edição, processo ou contrato':'Assunto, processo ou anexo'}">
              <small role="status"></small><div class="im-results"></div>
              <button class="im-more" type="button">Mostrar mais</button>`;
            const input=content.querySelector('input'),out=content.querySelector('.im-results'),more=content.querySelector('button');
            const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
            let filtered=[];
            function append(){
                const n=out.children.length;
                for(const row of filtered.slice(n,n+8)){
                    const el=document.createElement(history?'div':'details');
                    el.innerHTML=history?`<small>${esc(row.date.split('-').reverse().join('/'))}</small>${link(esc(row.url),esc(row.name))}<p>${esc(row.text)}</p>`:
                        `<summary>${row.mode?esc(row.mode)+' · ':''}${esc(row.name)}<p>${esc(row.text)}</p></summary><nav>${files(row.files)}${link(esc(row.source),'Página de origem')}</nav>`;
                    out.append(el);
                }
                more.hidden=out.children.length>=filtered.length;
            }
            function filter(){
                const words=clean(input.value.trim()).split(/\s+/);
                filtered=records.filter(r=>{
                    const text=clean([r.name,r.text,r.date,r.mode,...(r.files||[]).map(f=>f[0])].join(' '));
                    return words.every(w=>text.includes(w));
                });
                content.querySelector('[role=status]').textContent=filtered.length+' de '+records.length+(history?' páginas':' registros');
                out.replaceChildren();
                append();
            }
            more.onclick=append;
            input.oninput=filter;
            filter();
        }
        function services(){
            content.innerHTML=`<h3>Quem cuida de cada serviço?</h3>
              <p>Habitação de interesse social e regularização fundiária</p>${link('https://jundiai.sp.gov.br/habitacao-social/','Secretaria de Habitação Social')}
              <p>Serviço funerário, velórios e cemitérios municipais</p>${link('https://jundiai.sp.gov.br/infraestrutura-e-servicos-publicos/','Infraestrutura e Serviços Públicos')}
              <p>Desde 2026, consulte essas despesas nas contas da Prefeitura. As secretarias também têm outras atribuições.</p>
              <button type="button" class="im-more">Ver contas da Prefeitura</button>`;
            content.querySelector('button').onclick=()=>document.querySelector('[data-tab="prefeitura"]').click();
        }
        function portals(){
            content.innerHTML=`<p>Selecione o período para abrir o painel oficial da CIJUN. Os valores permanecem na fonte original.</p>
              <h3>Contratos com clientes</h3><nav>${files(data.revenue)}</nav>
              <h3>Despesas</h3><nav>${files(data.expenses)}</nav>`;
        }
        const actions=history?[payments,browse,services]:[results,browse,()=>browse(true),archive,portals];
        menu.forEach((title,i)=>{
            const button=document.createElement('button');
            button.type='button';
            button.textContent=title;
            button.onclick=()=>{
                for(const b of toolbar.children)b.setAttribute('aria-pressed',b===button);
                actions[i]();
            };
            toolbar.append(button);
        });
        toolbar.firstElementChild.click();
    }
    function showPayments(article,id){
        const available=Object.keys(years).map(Number).sort((a,b)=>b-a);
        const currency=n=>fmt.format(n/100);
        const day=iso=>new Date(iso).toLocaleDateString('pt-BR');
        const label=rows=>{
            const names=rows.map(r=>monthNames[r.month-1].toLowerCase());
            if(rows.length===1)return names[0];
            if(rows.at(-1).month-rows[0].month===rows.length-1)return names[0]+' a '+names.at(-1);
            return names.map(s=>s.slice(0,3)).join(', ');
        };
        article.insertAdjacentHTML('beforeend',`<div class="im-period">
            <label for="im-year">Pagamentos</label>
            <select id="im-year" aria-label="Ano dos pagamentos"></select>
            </div><article class="im-series" aria-live="polite"></article>`);
        const yearSelect=article.querySelector('#im-year');
        available.forEach(y=>yearSelect.add(new Option(y,y)));
        yearSelect.value=selectedYear;
        const series=article.querySelector('.im-series');
        function draw(){
            const year=selectedYear;
            const rows=years[year];
            const previous=years[year-1]||[];
            const paid=rows.filter(r=>Number.isFinite(r.paid[id]));
            const missing=rows.filter(r=>!Number.isFinite(r.paid[id]));
            const common=paid.filter(r=>Number.isFinite(previous[r.month-1]?.paid[id]));
            const sum=items=>items.reduce((n,r)=>n+r.paid[id],0);
            const latest=rows.map(r=>r.fetched).filter(Boolean).sort().at(-1);
            const amount=sum(paid);
            const max=Math.max(1,...paid.map(r=>Math.abs(r.paid[id])));
            let comparison='';
            if(common.length){
                const before=sum(common.map(r=>previous[r.month-1]));
                const now=sum(common);
                const pct=before>0?Math.abs((now-before)/before).toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:2}):'';
                const change=now===before?'Mesmo valor':(now>before?'Aumento':'Queda')+(pct?' de '+pct:' de '+currency(Math.abs(now-before)));
                comparison=`<div class="im-comparison"><strong>${change} em relação a ${year-1}</strong>
                  <p>${currency(before)} em ${year-1}${common.length===paid.length?'':' e '+currency(now)+' em '+year}.</p>
                  <small>${label(common)} nos dois anos, sem ajuste pela inflação.</small></div>`;
            }else if(paid.length){
                comparison=`<small>Sem dados de ${year-1} para comparar os mesmos meses.</small>`;
            }
            const reasons=new Map();
            for(const r of missing){
                const reason=r.fetched?'Sem lançamentos de pagamento identificados para esta entidade':
                  r.status==='empty'?'Consulta ao TCESP sem lançamentos':
                  ['limited','failed'].includes(r.status)?'Consulta ao TCESP pendente após falha':'Aguardando consulta ao TCESP';
                if(!reasons.has(reason))reasons.set(reason,[]);
                reasons.get(reason).push(r);
            }
            const retained=rows.filter(r=>r.fetched&&r.status!=='ok');
            if(retained.length)reasons.set('Atualização pendente. Mantida a última consulta válida',retained);
            const notices=[...reasons].map(([reason,items])=>`<p><strong>${label(items)}</strong> · ${reason}.</p>`).join('');
            const bars=paid.map(r=>`<div class="im-row">
              ${link(r.url,monthNames[r.month-1])}<strong>${currency(r.paid[id])}</strong>
              <div class="im-track"><i style="width:${Math.abs(r.paid[id])*100/max}%"></i></div>
            </div>`).join('');
            series.innerHTML=`${paid.length?`<p>${paid.length===12?'Total anual':'Total parcial'} · ${label(paid)} de ${year}</p>
              <h3>${currency(amount)}</h3>`:'<p>Sem valores disponíveis para este ano.</p>'}
              ${latest?`<small>Última atualização em ${day(latest)}</small>`:''}
              ${comparison}
              ${notices?`<div class="im-warning">${notices}<small>Meses sem dados ficam fora da soma e da comparação.</small></div>`:''}
              ${bars}
              ${paid.length?`<details><summary>Conferir os lançamentos</summary>
              <p>No arquivo de Jundiaí, filtre pelo órgão e pelo evento “Valor Pago”. Os pagamentos estão agrupados pelo mês informado pelo Tribunal.</p>
              ${paid.map(r=>`<p>${link(r.url,monthNames[r.month-1])} · ${r.counts[id]} lançamentos · consulta em ${day(r.fetched)}</p>`).join('')}</details>`:''}`;
        }
        yearSelect.onchange=()=>{selectedYear=Number(yearSelect.value);draw();};
        draw();
    }
    function render(){
        const article=box.querySelector('article');
        const id=select.value;
        const entity=entities.find(([key])=>key===id);
        article.hidden=!entity;
        if(!entity){
            article.replaceChildren();
            note.hidden=true;
            return;
        }
        const special=['cijun','fumas','dae'].includes(id);
        note.hidden=special;
        if(['cijun','fumas'].includes(id)&&typeof entityReport!=='undefined'){
            showOther(article,id);
            return;
        }
        const [,name,about,url]=entity;
        if(id==='dae'&&typeof daeReport!=='undefined'){
            showDAE(article,url);
            return;
        }
        article.innerHTML=`<h3>${name}</h3><p>${about}</p>`;
        if(!special)showPayments(article,id);
        article.insertAdjacentHTML('beforeend',`<nav>${link(url,'Portal da entidade')}</nav>`);
    }
    function resetEntity(){
        select.value='';
        render();
    }
    select.onchange=render;
    tab.addEventListener('click',resetEntity);
    resetEntity();
    panel.innerHTML='<h2 class="wrap">Administração indireta</h2>';
    panel.append(box);
    function openEntity(){
        const target=location.hash.slice(1);
        if(target==='entidades'){
            resetEntity();
            switchTab('entidades');
        }
        else if(entities.some(([id])=>target==='entidades-'+id)){
            select.value=target.slice('entidades-'.length);
            render();
            switchTab('entidades');
            requestAnimationFrame(()=>scrollToTab('entidades'));
        }
    }
    window.addEventListener('hashchange',openEntity);
    openEntity();
})();
