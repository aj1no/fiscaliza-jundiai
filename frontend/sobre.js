(() => {
    const dialog = document.getElementById('project');
    const el = id => dialog.querySelector('#about-'+id);
    const buttons = dialog.querySelectorAll('[data-about]');
    const tabs = {intro:el('intro'),sources:el('sources-panel'),method:el('method')};
    function select(key) {
        buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.about===key)));
        for(const [name,panel] of Object.entries(tabs)) panel.hidden = key!==name;
        dialog.querySelector('.about-body').scrollTop=0;
    }
    buttons.forEach(b=>b.onclick=()=>select(b.dataset.about));
    document.addEventListener('click',event=>{
        if (!event.target.closest('#historico .price-method')) return;
        document.getElementById('about').click();
        select('method');
        const section = el('ipca');
        section.open = true;
        section.querySelector('summary').focus({preventScroll:true});
        section.scrollIntoView({block:'start'});
    });
    dialog.addEventListener('close',()=>select('intro'));
})();
