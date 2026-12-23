'use strict';
// DOC-001 / DEV-004 · Présentation transmise avec le devis, y compris à l’impression hors ligne.
// DOC-002 · Papier à en-tête réglé une fois par entreprise, repris par ses nouveaux devis.
const Letterhead=(()=>{
  const accents={forest:'Vert sapin',navy:'Bleu encre',clay:'Terre cuite'};
  const styles={classic:'Classique',band:'Bandeau de couleur',plain:'Sobre'};
  const shows={both:'Logo et nom',logo:'Logo seul',name:'Nom seul'};
  const legal={legal:'Forme juridique, SIRET, RCS et n° de TVA',cover:'Assurance décennale ou professionnelle',
    bank:'Coordonnées bancaires imprimées sur les factures'};
  const fields={trade:'Activité ou spécialité',contact:'Chargé d’affaires',phone:'Téléphone',
    email:'Adresse e-mail',address:'Adresse de contact'};
  const keys=['business','accent','logo',...Object.keys(fields)];
  // Absents des profils enregistrés avant DOC-002, qui restent lisibles tels quels.
  const extra=['color','style','show',...Object.keys(legal)];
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
  // Le titre coloré sur blanc et le texte blanc sur la couleur restent lisibles.
  // Une teinte trop claire est assombrie jusqu’au contraste 4,5 des règles WCAG.
  const parts=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
  const hex=c=>'#'+c.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
  function contrast(c) {
    const [r,g,b]=c.map(n=>n/255<=.04045?n/255/12.92:((n/255+.055)/1.055)**2.4);
    return 1.05/(.2126*r+.7152*g+.0722*b+.05);
  }
  function readable(value) {
    if(typeof value!=='string'||!/^#[0-9a-f]{6}$/.test(value))return '';
    let c=parts(value);
    while(contrast(c)<4.5)c=c.map(n=>Math.floor(n*.95));
    return hex(c);
  }
  // Teintes franches du logo, de la plus présente à la moins présente. Le
  // calcul reste sur l’appareil. Blanc, noir et gris ne proposent rien.
  function tones(pixels) {
    const bins=new Map();
    for(let i=0;i+3<pixels.length;i+=4){
      const c=[pixels[i],pixels[i+1],pixels[i+2]],max=Math.max(...c),d=max-Math.min(...c);
      if(pixels[i+3]<160||max<48||d<max*.28)continue;
      const [r,g,b]=c,h=max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
      const key=Math.round(h*3)%18,x=bins.get(key)||{n:0,sum:[0,0,0]};
      x.n++;
      x.sum=x.sum.map((v,j)=>v+c[j]);
      bins.set(key,x);
    }
    const list=[...bins.values()].sort((a,b)=>b.n-a.n),out=[];
    for(const x of list){
      if(x.n<list[0].n*.05||out.length===3)break;
      const tone=readable(hex(x.sum.map(v=>v/x.n)));
      const far=o=>parts(o).reduce((n,v,j)=>n+Math.abs(v-parts(tone)[j]),0)>90;
      if(out.every(far))out.push(tone);
    }
    return out;
  }
  async function palette(logo) {
    const img=new Image();
    img.src=logo;
    await img.decode();
    const canvas=document.createElement('canvas'),ratio=Math.min(1,120/img.naturalWidth);
    canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
    const g=canvas.getContext('2d');
    g.drawImage(img,0,0,canvas.width,canvas.height);
    return tones(g.getImageData(0,0,canvas.width,canvas.height).data);
  }
  const one=(set,v)=>typeof v==='string'&&Object.hasOwn(set,v);
  // Conditions générales de vente, facultatives, sur leurs propres pages à la fin du devis.
  const maxCgv=8000;
  const validCgv=v=>typeof v==='string'&&v.length<=maxCgv&&v===v.trim()&&!!v&&!/[\x00-\x09\x0b-\x1f\x7f]/.test(v);
  function valid(p,business) {
    if(!p||typeof p!=='object'||Array.isArray(p))return false;
    if(Object.hasOwn(p,'cgv')&&!validCgv(p.cgv))return false;
    const size=Object.keys(p).filter(k=>k!=='cgv').length,full=size===keys.length+extra.length;
    if(full&&!(extra.every(k=>Object.hasOwn(p,k))&&(p.color===''||readable(p.color)===p.color)&&
      one(styles,p.style)&&one(shows,p.show)&&Object.keys(legal).every(k=>text(p[k],220))))return false;
    return (full||size===keys.length)&&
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

  // Un nouveau devis reprend le papier déjà réglé pour la même entreprise.
  function company(business) {
    const name=business.trim();
    const from=name&&[doc,...docs].find(q=>q.letterhead?.business===name);
    return from?clone(from.letterhead):null;
  }
  const editable=(q)=>docs.filter(d=>d!==q&&!Sales.locked(d)&&d.business.trim()===q.business.trim());
  function spread(q,profile) {
    const others=editable(q);
    for(const d of others)d.letterhead=clone(profile);
    return others.length;
  }
  const choice=(id,label,set,current)=>'<label>'+label+'<select id="'+id+'">'+Object.entries(set).map(([v,title])=>
    '<option value="'+v+'" '+(v===current?'selected':'')+'>'+title+'</option>').join('')+'</select></label>';
  const long=(k,p,hint)=>'<label class="full">'+legal[k]+'<input id="f-lh-'+k+'" maxlength="220" value="'+
    esc(p[k]||'')+'" placeholder="'+esc(hint)+'"></label>';
  // Au premier réglage, reprendre l’identité déjà saisie dans l’onglet France.
  function known(q) {
    const f=q.france;
    if(!f)return {};
    return {address:(f.sellerAddress||'').slice(0,140),
      legal:[f.form==='ei'?'EI':f.form==='company'&&f.company,f.sellerId&&'SIREN '+f.sellerId,f.register,
        f.vat!=='franchise'&&f.sellerVat&&'TVA '+f.sellerVat].filter(Boolean).join(', ').slice(0,220),
      cover:f.insurance==='decennial'&&f.policy?('Garantie décennale : '+f.policy).slice(0,220):''};
  }
  function form(q) {
    const p=q.letterhead||known(q),n=editable(q).length;
    return '<div id="lhEditor"><div id="lhProof" aria-label="Aperçu de l’en-tête"></div>'+
      '<div class="lh-tools"><label>Logo de l’entreprise · PNG ou JPEG, 2 Mo maximum'+
      '<input type="file" id="lhFile" accept="image/png,image/jpeg"></label>'+
      '<button class="btn" type="button" id="lhRemove">Retirer le logo</button></div>'+
      '<div class="fields">'+choice('lhStyle','Style',styles,p.style||'classic')+
      choice('lhShow','Afficher',shows,p.show||'both')+
      choice('lhAccent','Couleur du document',{...accents,custom:'Autre couleur'},p.color?'custom':p.accent||'forest')+
      '<div class="lh-color"><label>Couleur libre<input type="color" id="lhColor" value="'+esc(p.color||'#1d4e9e')+'"></label>'+
      '<div id="lhTones" aria-live="polite"></div></div>'+
      Object.entries(fields).map(([k,label])=>field('lh-'+k,label,p[k]||'','text',k==='address')).join('')+
      long('legal',p,'Ex. SARL au capital de 10 000 €, SIRET 000 000 000 00000, RCS Troyes')+
      long('cover',p,'Ex. Garantie décennale, assureur, n° de contrat, zone couverte')+
      long('bank',p,'Ex. IBAN FR00 0000 0000 0000 0000 0000 000, BIC XXXXXXXX')+
      '<label class="full">Conditions générales de vente, imprimées à la fin du devis<textarea id="lhCgv" rows="4" maxlength="'+maxCgv+
      '" placeholder="Collez ici votre texte. Laissez vide si vous n’en avez pas.">'+esc(p.cgv||'')+'</textarea></label>'+
      '</div><p class="lh-hint">Forme juridique et assurance sont imprimées en bas de chaque page. Vos prochains devis reprendront ce papier. Le nom de l’entreprise vient de l’en-tête du devis.</p>'+
      (n?'<label class="lh-all"><input type="checkbox" id="lhAll" checked> Appliquer aussi aux '+n+' autre'+(n>1?'s':'')+
        ' devis modifiable'+(n>1?'s':'')+' de cette entreprise</label>':'')+
      '<p class="error" role="alert" id="lhError"></p></div>';
  }
  function edit(q) {
    const root=$('lhEditor'),input=$('lhFile'),remove=$('lhRemove'),feedback=$('lhError');
    const save=modal.querySelector('[data-act=templateSave]');
    let logo=q.letterhead?.logo||'';
    // Une couleur déjà choisie ne change jamais à l’ajout d’un logo.
    let chosen=!!q.letterhead,offered=[];
    const cgv=()=>$('lhCgv').value.replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ').trim();
    const read=()=>({
      business:q.business.trim(),accent:$('lhAccent').value==='custom'?'forest':$('lhAccent').value,logo,
      ...Object.fromEntries(Object.keys(fields).map(k=>[k,$('f-lh-'+k).value.trim()])),
      color:$('lhAccent').value==='custom'?readable($('lhColor').value.toLowerCase()):'',
      style:$('lhStyle').value,show:$('lhShow').value,
      ...Object.fromEntries(Object.keys(legal).map(k=>[k,$('f-lh-'+k).value.trim()])),
      ...(cgv()?{cgv:cgv()}:{}),
    });
    const update=()=>{
      const sample={...q,letterhead:read()};
      $('lhProof').className='lh-page '+documentAccent(sample);
      $('lhProof').innerHTML=documentHeading(sample);
      for(const k of ['--lh-tone','--lh-soft','--lh-line'])$('lhProof').style.removeProperty(k);
      for(const rule of documentTone(sample).slice(8,-1).split(';')){
        const [k,v]=rule.split(':');
        if(v)$('lhProof').style.setProperty(k,v);
      }
      $('lhShow').disabled=!logo;
      remove.hidden=!logo;
      $('lhTones').innerHTML=offered.length?'<span>Du logo</span>'+offered.map(c=>'<button type="button" data-tone="'+c+
        '" style="background:'+c+'" title="Utiliser cette couleur du logo" aria-label="Couleur du logo '+c+'" aria-pressed="'+
        (sample.letterhead.color===c)+'"></button>').join(''):'';
    };
    const paint=c=>{chosen=true;$('lhColor').value=c;$('lhAccent').value='custom';update();};
    async function suggest(auto) {
      const source=logo;
      let found=[];
      try{found=source?await palette(source):[];}catch{found=[];}
      if(!root.isConnected||source!==logo)return;
      offered=found;
      if(auto&&!chosen&&found.length)paint(found[0]);
      else update();
    }
    root.oninput=e=>{
      feedback.textContent='';
      if(e.target===$('lhAccent'))chosen=true;
      if(e.target===$('lhColor'))return paint($('lhColor').value);
      update();
    };
    $('lhTones').onclick=e=>{const c=e.target.dataset?.tone;if(c)paint(c);};
    remove.onclick=()=>{logo='';offered=[];feedback.textContent='';update();};
    input.onchange=async()=>{
      const file=input.files[0];input.value='';
      if(!file)return;
      input.disabled=remove.disabled=save.disabled=true;
      try{
        logo=await encode(file);
        if(root.isConnected){feedback.textContent='';update();await suggest(true);}
      }catch{feedback.textContent='Choisissez un logo PNG ou JPEG lisible de 2 Mo maximum.';}
      finally{input.disabled=remove.disabled=save.disabled=false;}
    };
    update();
    if(logo)suggest(false);
    return ()=>{
      SalesBook.check(q===doc&&root.isConnected&&!save.disabled,'Rouvrez la présentation de ce devis.');
      const profile=read();
      SalesBook.check(valid(profile,q.business),'Vérifiez les coordonnées et le format de l’adresse e-mail.');
      return logo||profile.accent!=='forest'||profile.color||profile.style!=='classic'||
        [...Object.keys(fields),...Object.keys(legal),'cgv'].some(k=>profile[k])?profile:null;
    };
  }

  // Repères 1.2 des lignes imprimées. Une option cite ainsi la ligne qu’elle remplace.
  function numbering(q) {
    const marks=new Map();
    let a=0;
    for(const g of q.groups){
      const rows=g.option?[]:g.rows.filter(r=>!r.hidden&&!r.option);
      if(!rows.length)continue;
      marks.set(g,String(++a));
      let b=0;
      for(const r of rows)if(!Tender.isNote(r))marks.set(r,a+'.'+ ++b);
    }
    return marks;
  }
  // Une remise nulle ou un taux unique répété sur chaque ligne n’aident pas le client.
  function layout(q) {
    const rows=q.groups.flatMap(g=>g.rows).filter(r=>!r.hidden&&!Tender.isNote(r)).flatMap(r=>[r,...(r.variants||[])]);
    const rates=new Set([...rows.map(r=>r.tax),...(q.deductions||[]).map(x=>x.rate)]);
    const disc=rows.some(r=>scaled(r.disc,2)>0n),tax=!France.exempt(q)&&rates.size>1;
    return {disc,tax,n:4+Number(disc)+Number(tax)};
  }
  function quoteRow(q,r,net,cols,{mark='',note='',type=''}={}) {
    if(Tender.isNote(r))return '<tr class="lh-note"><td colspan="'+cols.n+'">'+esc(r.name)+'</td></tr>';
    return '<tr class="'+type+'"><td><div class="lh-item"><span class="lh-num">'+mark+'</span><div>'+esc(r.name)+(typeof Texts==='undefined'?'':Texts.block(r))+note+
      '</div></div></td><td>'+esc(r.q)+' '+esc(r.unit)+'</td><td>'+monetary(scaled(r.price,2))+'</td>'+
      (cols.disc?'<td>'+esc(r.disc)+' %</td>':'')+(cols.tax?'<td>'+esc(France.vatLabel(q,r.tax))+'</td>':'')+
      '<td><b>'+(net<0n?'À compléter':monetary(net))+'</b></td></tr>';
  }
  // Mêmes assiettes que le moteur : une TVA arrondie une fois par taux.
  function bases(q,result) {
    const map=new Map(),add=(rate,n)=>map.set(rate,(map.get(rate)||0n)+n);
    q.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      if(!g.option&&!r.option)add(r.tax,result.priceRows[a][b]);
    }));
    for(const x of q.deductions||[])add(x.rate,-BigInt(x.amount));
    return map;
  }
  const vatOf=(ht,rate)=>(ht*scaled(rate,2)+5000n)/10000n;
  const gross=map=>[...map].reduce((n,[rate,ht])=>n+ht+vatOf(ht,rate),0n);
  const signed=n=>(n>0n?'+':'')+monetary(n);
  function difference(q,result,r,net,v,price) {
    if(net<0n||price<0n)return 'À compléter';
    const ht=signed(price-net)+' HT';
    if(France.exempt(q))return ht;
    const before=bases(q,result),after=new Map(before);
    after.set(r.tax,(after.get(r.tax)||0n)-net);
    after.set(v.tax,(after.get(v.tax)||0n)+price);
    // Une moins-value plus forte que le reste du taux n’a pas de TTC comparable.
    return [...after.values()].some(n=>n<0n)?ht:ht+', '+signed(gross(after)-gross(before))+' TTC';
  }
  // Case à cocher sur le papier. Un devis déjà accepté garde seulement l’écart.
  const pick=(agreed,label,delta='')=>agreed&&!delta?'':'<div class="lh-pick">'+
    (agreed?'':'<span class="lh-tick">'+label+'</span>')+(delta?'<strong class="lh-delta">Écart '+delta+'</strong>':'')+'</div>';
  function sections(q,result,cols,agreed) {
    const {priceRows}=result,marks=numbering(q);
    const several=q.groups.filter(g=>marks.has(g)).length>1;
    let retained='',optional='',variants='';
    const title=(name,{mark='',sum='',pageBreak=false}={})=>'<tr class="sub'+(pageBreak?' newQuotePage':'')+'">'+
      '<td colspan="'+(sum?cols.n-1:cols.n)+'"><div class="lh-item"><span class="lh-num">'+mark+'</span>'+
      '<div>'+esc(name)+'</div></div></td>'+(sum?'<td>'+sum+'</td>':'')+'</tr>';
    q.groups.forEach((g,a)=>{
      let lines='',extra='',sum=0n;
      const name=[...(g.path||[]),g.name].join(' › ');
      g.rows.forEach((r,b)=>{
        const net=priceRows[a][b],option=g.option||r.option;
        if(!option&&net>0n)sum+=net;
        if(r.hidden)return;
        if(option)extra+=quoteRow(q,r,net,cols,{type:'lh-option',note:' <span class="lh-muted">(option)</span>'+
          pick(agreed,'Je retiens cette option')});
        else lines+=quoteRow(q,r,net,cols,{mark:marks.get(r)});
        for(const v of r.variants||[]){
          const price=Variants.net(v);
          const note='<small>À la place de : '+(option?'option ':'')+esc(r.name)+(marks.has(r)?' (ligne '+marks.get(r)+')':'')+'</small>'+
            pick(agreed,'Je retiens ce choix',option?(net<0n||price<0n?'À compléter':signed(price-net)+' HT'):
              difference(q,result,r,net,v,price));
          variants+=quoteRow(q,v,price,cols,{type:'lh-variant',note});
        }
      });
      if(lines)retained+=title(name,{mark:marks.get(g),sum:several?monetary(sum):'',pageBreak:g.pageBreak&&!!retained})+lines;
      if(extra)optional+=(q.groups.length>1?title(name):'')+extra;
    });
    if(q.deductions?.length)retained+=title('Moins-values')+
      q.deductions.map(x=>'<tr class="lh-deduction"><td colspan="'+(cols.n-1)+'"><div class="lh-item"><span class="lh-num"></span><div>'+
        esc(x.reason)+(cols.tax?' <small>TVA '+esc(France.vatLabel(q,x.rate))+'</small>':'')+
        '</div></div></td><td><b>'+monetary(-BigInt(x.amount))+'</b></td></tr>').join('');
    const offers=(optional?'<tbody class="lh-extra">'+title('En option, hors total')+optional+'</tbody>':'')+
      (variants?'<tbody class="lh-choices">'+title('Autres choix possibles, hors total')+variants+'</tbody>':'');
    return '<tbody class="lh-base">'+retained+'</tbody>'+
      (offers&&'<tbody class="lh-gap"><tr><td colspan="'+cols.n+'"></td></tr></tbody>'+offers);
  }
  function taxes(q,result) {
    if(France.exempt(q))return '';
    return '<div class="lh-tax">'+[...bases(q,result)].filter(([,ht])=>ht).map(([rate,ht])=>
      '<div class="lh-tax-line"><span>TVA '+esc(rate)+' % sur '+monetary(ht)+' HT</span><b>'+monetary(vatOf(ht,rate))+'</b></div>').join('')+'</div>';
  }
  // Acomptes déjà encaissés sur ce devis ou sur la version qu’il remplace.
  function received(q,result) {
    const paid=typeof Versions==='undefined'?0n:Versions.received(q);
    if(!paid||!result.totals)return '';
    const line=(label,n,cls='')=>'<div class="pair '+cls+'"><span>'+label+'</span><b>'+monetary(n)+'</b></div>';
    return line('Acompte déjà versé',-paid)+line('Reste à payer',result.totals[0][2]-paid,'lh-left');
  }
  function accord(q) {
    const choices=q.groups.some(g=>g.rows.some(r=>!r.hidden&&(g.option||r.option||r.variants?.length)));
    return '<div class="lh-accord"><p>'+(choices?'Cochez les options que vous retenez, puis renvoyez':'Renvoyez')+
      ' ce devis daté et signé pour donner votre accord.</p><div class="lh-sign"><b>Bon pour accord</b>, date et signature</div></div>';
  }
  function sheet(q=doc,result=lastResult,agreed=Sales.supply().approvals.has(q.ref)) {
    const hidden=q.groups.some(g=>g.rows.some(r=>r.hidden));
    const cols=layout(q);
    return '<article class="page lh-page lh-quote '+documentAccent(q)+'"'+documentAttributes(q)+'>'+documentHeading(q,null,agreed)+
      '<div class="lh-table-wrap" tabindex="0" aria-label="Prestations du devis"><table class="lh-lines"><thead>'+
      documentRunningHead(q,null,cols.n)+'<tr><th>Désignation</th><th>Quantité</th><th>Prix unitaire HT</th>'+
      (cols.disc?'<th>Remise</th>':'')+(cols.tax?'<th>TVA</th>':'')+'<th>Total HT</th></tr></thead>'+
      sections(q,result,cols,agreed)+'</table></div>'+
      (hidden?'<p class="lh-muted">Certaines lignes sont masquées. Les totaux tiennent compte de tous les postes retenus.</p>':'')+
      '<div class="lh-summary"><div>'+taxes(q,result)+
      (typeof Texts==='undefined'?'':Texts.schedule(q,result))+
      (q.terms?'<p><b>Conditions de règlement</b><br>'+esc(q.terms)+'</p>':'')+
      (q.notes?'<section class="breaks">'+esc(q.notes)+'</section>':'')+
      '</div><div class="printTotals">'+result.html+received(q,result)+'</div></div>'+
      (q.image?'<img alt="Illustration du chantier" src="'+esc(q.image)+'">':'')+France.paper(q)+
      (agreed||q.direct?'':accord(q))+documentFoot(q)+
      (q.letterhead?.cgv&&!q.direct?'<section class="lh-cgv"><h3>Conditions générales de vente</h3><div>'+esc(q.letterhead.cgv)+'</div></section>':'')+
      '</article>';
  }
  // Chrome et Edge récents impriment le pied dans la marge de chaque page.
  if(typeof document!=='undefined'&&typeof CSSMarginRule!=='undefined')document.documentElement.classList.add('lh-margins');
  return {sheet,form,edit,valid,company,spread,readable,tones};
})();
