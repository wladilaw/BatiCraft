'use strict';
// DOC-001 / DEV-004 · Présentation transmise avec le devis, y compris à l’impression hors ligne.
const Letterhead=(()=>{
  const accents={forest:'Vert sapin',navy:'Bleu encre',clay:'Terre cuite'};
  const fields={trade:'Activité ou spécialité',address:'Adresse de contact',phone:'Téléphone',
    email:'Adresse e-mail',contact:'Chargé d’affaires'};
  const keys=['business','accent','logo',...Object.keys(fields)];
  const text=(v,n=140)=>typeof v==='string'&&v.length<=n&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
  // Seul le résultat PNG redimensionné de l’éditeur est enregistré. Ne jamais
  // importer une URL de fichier, du HTML ou un logo vectoriel actif.
  const png='data:image/png;base64,';
  function validLogo(src) {
    if(src==='')return true;
    if(typeof src!=='string'||src.length>450000||!src.startsWith(png))return false;
    const bytes=src.slice(png.length);
    if(bytes.length%4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(bytes))return false;
    try{
      const data=atob(bytes);
      if(!data.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')||
        !data.endsWith('\x00\x00\x00\x00IEND\xaeB\x60\x82'))return false;
      const n=i=>((data.charCodeAt(i)*256+data.charCodeAt(i+1))*256+data.charCodeAt(i+2))*256+data.charCodeAt(i+3);
      if(!n(16)||n(16)>480||!n(20)||n(20)>160)return false;
      let image=false;
      for(let i=8;i+12<=data.length;){
        const type=data.slice(i+4,i+8),size=n(i);
        if(type==='IDAT'&&size)image=true;
        if(type==='IEND')return image&&!size&&i+12===data.length;
        if((type==='IHDR'&&i!==8)||type==='acTL'||type==='fcTL'||type==='fdAT')return false;
        i+=size+12;
      }
    }catch{ return false; }
    return false;
  }
  function valid(p,business) {
    return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&
      keys.every(k=>Object.hasOwn(p,k))&&text(p.business)&&typeof business==='string'&&p.business===business.trim()&&
      typeof p.accent==='string'&&Object.hasOwn(accents,p.accent)&&validLogo(p.logo)&&
      Object.keys(fields).every(k=>text(p[k]))&&(!p.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email));
  }
  async function encode(file) {
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>2000000)throw Error();
    const url=await new Promise((ok,fail)=>{
      const reader=new FileReader();
      reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(file);
    });
    const img=new Image();
    img.src=url;
    await img.decode();
    const width=img.naturalWidth,height=img.naturalHeight;
    if(!width||!height||width*height>20000000)throw Error();
    const ratio=Math.min(480/width,160/height,1);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*ratio));
    canvas.height=Math.max(1,Math.round(height*ratio));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/png');
    if(!validLogo(data))throw Error();
    return data;
  }

  function form(q) {
    const p=q.letterhead||{};
    return '<div id="lhEditor"><div id="lhProof" aria-label="Aperçu de l’en-tête"></div>'+
      '<div class="lh-tools"><label>Logo de l’entreprise · PNG ou JPEG, 2 Mo maximum'+
      '<input type="file" id="lhFile" accept="image/png,image/jpeg"></label>'+
      '<button class="btn" type="button" id="lhRemove">Retirer le logo</button></div>'+
      '<div class="fields"><label>Couleur du document<select id="lhAccent">'+
      Object.entries(accents).map(([v,title])=>'<option value="'+v+'" '+(v===p.accent?'selected':'')+'>'+title+'</option>').join('')+
      '</select></label>'+Object.entries(fields).map(([k,label])=>field('lh-'+k,label,p[k]||'','text',k==='address')).join('')+
      '</div><p class="lh-hint">Ces coordonnées apparaissent sur le devis et ses factures. Le nom de l’entreprise vient de l’en-tête du devis. Les mentions France restent imprimées.</p>'+
      '<p class="error" role="alert" id="lhError"></p></div>';
  }
  function edit(q) {
    const root=$('lhEditor'),input=$('lhFile'),remove=$('lhRemove'),feedback=$('lhError');
    const save=modal.querySelector('[data-act=templateSave]');
    let logo=q.letterhead?.logo||'';
    const read=()=>({
      business:q.business.trim(),accent:$('lhAccent').value,logo,
      ...Object.fromEntries(Object.keys(fields).map(k=>[k,$('f-lh-'+k).value.trim()])),
    });
    const update=()=>{
      const sample={...q,letterhead:read()};
      $('lhProof').className='lh-page '+documentAccent(sample);
      $('lhProof').innerHTML=documentHeading(sample);
      remove.hidden=!logo;
    };
    root.oninput=()=>{feedback.textContent='';update();};
    remove.onclick=()=>{logo='';feedback.textContent='';update();};
    input.onchange=async()=>{
      const file=input.files[0];input.value='';
      if(!file)return;
      input.disabled=remove.disabled=save.disabled=true;
      try{
        logo=await encode(file);
        if(root.isConnected){feedback.textContent='';update();}
      }catch{feedback.textContent='Choisissez un logo PNG ou JPEG lisible de 2 Mo maximum.';}
      finally{input.disabled=remove.disabled=save.disabled=false;}
    };
    update();
    return ()=>{
      SalesBook.check(q===doc&&root.isConnected&&!save.disabled,'Rouvrez la présentation de ce devis.');
      const profile=read();
      SalesBook.check(valid(profile,q.business),'Vérifiez les coordonnées et le format de l’adresse e-mail.');
      return logo||profile.accent!=='forest'||Object.keys(fields).some(k=>profile[k])?profile:null;
    };
  }

  const itemName=(r,detail='')=>'<b>'+esc(r.name)+'</b>'+
    (r.ref?'<small>'+esc(r.ref)+'</small>':'')+detail;
  function quoteRow(q,r,net,detail='',type='') {
    const optional=type==='lh-option'?' <span class="lh-optional">(option)</span>':'';
    if(Tender.isNote(r))return '<tr class="lh-note"><td colspan="7">'+esc(r.name)+optional+'</td></tr>';
    const value=net<0n?'À compléter':monetary(net);
    return '<tr class="'+type+'"><td>'+itemName(r,detail)+optional+'</td><td>'+esc(r.q)+'</td>'+
      '<td>'+esc(r.unit)+'</td><td>'+monetary(scaled(r.price,2))+'</td><td>'+esc(r.disc)+' %</td>'+
      '<td>'+esc(France.vatLabel(q,r.tax))+'</td><td><b>'+value+'</b></td></tr>';
  }
  function sections(q,result) {
    const {priceRows}=result;
    let retained='',optional='',variants='';
    const title=(name,pageBreak=false)=>'<tr class="sub'+(pageBreak?' newQuotePage':'')+'">'+
      '<td colspan="7">'+esc(name)+'</td></tr>';
    q.groups.forEach((g,a)=>{
      let lines='',extra='';
      const name=[...(g.path||[]),g.name].join(' › ');
      g.rows.forEach((r,b)=>{
        if(r.hidden)return;
        const net=priceRows[a][b];
        const option=g.option||r.option;
        if(option)extra+=quoteRow(q,r,net,'','lh-option');
        else lines+=quoteRow(q,r,net);
        for(const v of r.variants||[]){
          const price=Variants.net(v),diff=price-net;
          const delta=price<0n?'À compléter':(diff>0n?'+':'')+monetary(diff)+' HT';
          const note='<small>'+esc(name)+' · Remplace '+(option?'l’option ':'')+esc(r.name)+'</small>'+
            '<strong class="lh-delta">Écart '+delta+'</strong>';
          variants+=quoteRow(q,v,price,note,'lh-variant');
        }
      });
      if(lines)retained+=title(name,g.pageBreak&&!!retained)+lines;
      if(extra)optional+=title(name,g.pageBreak&&!lines&&!!(retained||optional))+extra;
    });
    if(q.deductions?.length)retained+=title('Moins-values sur le devis')+
      q.deductions.map(x=>'<tr class="lh-deduction"><td colspan="5">'+esc(x.reason)+
        '</td><td>'+esc(France.vatLabel(q,x.rate))+'</td><td><b>'+monetary(-BigInt(x.amount))+'</b></td></tr>').join('');
    return '<tbody class="lh-base">'+retained+'</tbody>'+
      (optional?'<tbody class="lh-extra">'+title('Options complémentaires · Hors total')+optional+'</tbody>':'')+
      (variants?'<tbody class="lh-choices">'+title('Variantes de remplacement · Hors total')+variants+'</tbody>':'');
  }
  function taxes(q,result) {
    if(France.exempt(q))return '';
    const bases=new Map();
    const add=(rate,amount)=>bases.set(rate,(bases.get(rate)||0n)+amount);
    q.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      if(!g.option&&!r.option)add(r.tax,result.priceRows[a][b]);
    }));
    for(const x of q.deductions||[])add(x.rate,-BigInt(x.amount));
    return '<div class="lh-tax"><div class="lh-key">TVA sur les prestations retenues</div>'+
      [...bases].map(([rate,ht])=>'<div class="lh-tax-line"><span>'+esc(rate)+' %</span><span>sur '+
        monetary(ht)+' HT</span><b>'+monetary((ht*scaled(rate,2)+5000n)/10000n)+'</b></div>').join('')+'</div>';
  }
  function sheet(q=doc,result=lastResult,agreed=Sales.supply().approvals.has(q.ref)) {
    const hidden=q.groups.some(g=>g.rows.some(r=>r.hidden));
    return '<article class="page lh-page lh-quote '+documentAccent(q)+'">'+documentHeading(q,null,agreed)+
      '<div class="lh-table-wrap" tabindex="0" aria-label="Prestations et options du devis"><table class="lh-lines"><colgroup><col><col><col><col><col><col><col></colgroup><thead>'+
      documentRunningHead(q,null,7)+
      '<tr><th>Désignation</th><th>Qté</th><th>Unité</th><th>PU HT</th><th>Rem.</th><th>TVA</th><th>Total HT</th></tr></thead>'+
      sections(q,result)+'</table></div>'+
      (hidden?'<p class="lh-muted">Certaines lignes sont masquées. Les totaux tiennent compte de tous les postes retenus.</p>':'')+
      '<div class="lh-summary"><div>'+taxes(q,result)+
      (q.terms?'<p><b>Règlement</b> · '+esc(q.terms)+'</p>':'')+
      (q.validity?'<p><b>Validité</b> · '+esc(q.validity)+'</p>':'')+
      '</div><div class="printTotals">'+result.html+'</div></div>'+
      '<section class="breaks">'+esc(q.notes)+'</section>'+
      (q.image?'<img alt="Illustration du chantier" src="'+esc(q.image)+'">':'')+France.paper(q)+
      '<footer>'+esc(q.business)+' · Devis '+esc(q.ref)+' · BatiCraft · Simulation de devis · Document de travail</footer></article>';
  }
  return {sheet,form,edit,valid};
})();
