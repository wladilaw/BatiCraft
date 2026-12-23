'use strict';
// CHA-002, CHA-008, MOB-001. Un créneau pointé remplace la prévision.
// Les dates sont civiles. Le calcul à minuit UTC évite les décalages de changement d'heure.
const Planning = (() => {
  const { check, isDate } = SalesBook;
  const fields = ['id', 'ref', 'person', 'task', 'date', 'time', 'minutes', 'rate', 'done'];
  const personKey = (s) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('fr');
  const label = (v, max) =>
    typeof v === 'string' &&
    v === v.trim() &&
    v.length > 0 &&
    v.length <= max &&
    !/[\x00-\x1f\x7f]/.test(v);
  const start = (s) => Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));
  const end = (s) => start(s) + s.minutes;
  const byTime = (a, b) => a.date.localeCompare(b.date) || start(a) - start(b);
  const clock = (m) =>
    String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const hours = (m) =>
    Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '');
  const cost = (s) => wasm.labour_cost(s.minutes, BigInt(s.rate));
  const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().split('T')[0];
  const week = (date) => {
    check(isDate(date), 'Sélectionnez une date valide.');
    const first = -((new Date(date).getUTCDay() + 6) % 7);
    return Array.from({ length: 7 }, (_, i) => shift(date, first + i));
  };
  const display = (date, opts = {}) =>
    new Date(date).toLocaleDateString('fr-FR', { ...opts, timeZone: 'UTC' });
  const short = (date) => display(date, { day: 'numeric', month: 'short' });
  const long = (date) => display(date, { weekday: 'long', day: 'numeric', month: 'long' });

  function validate(slots, sites) {
    check(
      Array.isArray(slots) && slots.length <= 50000,
      'Le planning doit contenir au maximum 50 000 interventions.',
    );
    const refs = new Map(sites.map((s) => [s.ref, s.status]));
    const ids = new Set(),
      last = new Map();
    for (const s of slots) {
      check(
        s &&
          typeof s === 'object' &&
          !Array.isArray(s) &&
          Object.keys(s).length === fields.length &&
          fields.every((k) => Object.hasOwn(s, k)),
        'Intervention incomplète ou champ de planning inconnu.',
      );
      check(
        typeof s.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s.id) && !ids.has(s.id),
        'Identifiant d’intervention invalide ou dupliqué.',
      );
      ids.add(s.id);
      check(refs.has(s.ref), 'Sélectionnez un chantier existant.');
      check(label(s.person, 80), 'Saisissez un nom de salarié de 1 à 80 caractères.');
      check(label(s.task, 140), 'Décrivez les travaux en 140 caractères maximum.');
      check(isDate(s.date), 'Choisissez une date valide.');
      check(
        typeof s.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.time),
        'Indiquez une heure de début entre 00 h 00 et 23 h 59.',
      );
      check(
        Number.isInteger(s.minutes) && s.minutes > 0 && end(s) <= 1440,
        'Saisissez une durée en minutes entières. Divisez l’intervention si elle dépasse minuit.',
      );
      check(typeof s.done === 'boolean', 'Vérifiez le pointage de l’intervention.');
      check(
        s.done || refs.get(s.ref) !== 'done',
        'Un chantier terminé ne peut contenir d’intervention à pointer.',
      );
      check(
        typeof s.rate === 'string' &&
          /^(?:0|[1-9]\d{0,15})$/.test(s.rate) &&
          BigInt(s.rate) <= 9007199254740991n,
        'Indiquez le coût horaire en euros avec deux décimales au maximum.',
      );
    }
    for (const s of [...slots].sort(byTime)) {
      const key = personKey(s.person),
        prev = last.get(key);
      if (prev && prev.date === s.date && end(prev) > start(s)) {
        throw Error(
          `Conflit pour ${s.person} le ${s.date.split('-').reverse().join('/')}. Les interventions de ${prev.time} à ${clock(end(prev))} et de ${s.time} à ${clock(end(s))} se chevauchent. Modifiez l’horaire ou le salarié.`,
        );
      }
      last.set(key, s);
    }
  }

  // La semaine peut chevaucher deux mois. Le mois est celui de la date choisie.
  function totals(slots, date) {
    const days = new Set(week(date)),
      month = date.slice(0, 7);
    const zero = () => ({ minutes: 0, done: 0, cost: 0n, count: 0 });
    const result = { week: zero(), month: zero() };
    function add(row, s) {
      row.minutes += s.minutes;
      row.count++;
      if (s.done) {
        row.done += s.minutes;
        row.cost += cost(s);
      }
    }
    for (const s of slots) {
      if (days.has(s.date)) add(result.week, s);
      if (s.date.startsWith(month)) add(result.month, s);
    }
    return result;
  }

  function replace(ops, slot, id = '') {
    const { sites, slots } = ops;
    const active = (ref) => sites.some((s) => s.ref === ref && s.status === 'active');
    if (id)
      check(
        active(slots.find((s) => s.id === id)?.ref),
        'Rouvrez le chantier pour modifier cette intervention.',
      );
    if (slot && id) check(slot.id === id, 'Conservez le numéro de l’intervention.');
    if (slot) check(active(slot.ref), 'Sélectionnez un chantier en cours.');
    const next = slots.filter((s) => s.id !== id);
    if (slot) next.push(slot);
    validate(next, sites);
    return { sites, slots: next };
  }

  let anchor,
    group = 'person',
    filter = '',
    editId = '';
  const groupKey = (s, by) => (by === 'person' ? personKey(s.person) : s.ref);
  const visible = (slots, by, key) => (key ? slots.filter((s) => groupKey(s, by) === key) : slots);
  const siteName = (ref) => docs.find((q) => q.ref === ref)?.title || ref;
  const keyAttr = (ref) => 'data-key="' + esc(ref) + '"';
  const option = (value, title, selected) =>
    '<option value="' +
    esc(value) +
    '"' +
    (selected === value ? ' selected' : '') +
    '>' +
    esc(title) +
    '</option>';

  function render(ref = '') {
    anchor = day();
    group = ref ? 'site' : 'person';
    filter = ref;
    draw();
  }

  function draw(focus = '') {
    const { sites, slots } = Sales.ops();
    const active = sites.filter((s) => s.status === 'active');
    const days = week(anchor),
      current = day();
    const dayNames = new Map(days.map((date) => [date, long(date)]));
    const people = new Map(slots.map((s) => [personKey(s.person), s.person]));
    const names =
      group === 'person'
        ? people
        : new Map(sites.map((s) => [s.ref, siteName(s.ref) + ' · ' + s.ref]));
    if (!names.has(filter)) filter = '';
    const shown = visible(slots, group, filter),
      sums = totals(shown, anchor);
    const rows = new Map();
    for (const s of shown.filter((s) => days.includes(s.date)).sort(byTime)) {
      const key = groupKey(s, group);
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(s);
    }
    const closed = new Set(sites.filter((s) => s.status === 'done').map((s) => s.ref));
    const label = group === 'person' ? 'Salarié' : 'Chantier';
    const canAdd = active.length && !(group === 'site' && closed.has(filter));
    const period =
      short(days[0]) +
      ' – ' +
      display(days[6], { day: 'numeric', month: 'short', year: 'numeric' });
    const sorted = [...names].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    const card = (s) => {
      const frozen = closed.has(s.ref);
      const other = group === 'person' ? siteName(s.ref) : s.person;
      const title = frozen ? 'Ouvrir le chantier terminé' : 'Modifier ou pointer l’intervention';
      const accessible = [
        s.task,
        dayNames.get(s.date),
        s.time + ' – ' + clock(end(s)),
        s.person,
        siteName(s.ref),
        s.done ? 'Pointé' : 'Prévu',
        title,
      ].join(', ');
      const body = `<strong>${s.time} – ${clock(end(s))}</strong><b>${esc(s.task)}</b><span>${esc(other)}</span><small>${s.done ? 'Pointé' : 'Prévu'} · ${hours(s.minutes)}</small>`;
      return `<button class="planCard ${s.done ? 'isDone' : ''}" data-act="${frozen ? 'siteOpen' : 'planEdit'}" ${keyAttr(frozen ? s.ref : s.id)}
        draggable="${!frozen}" title="${title}" aria-label="${esc(accessible)}">${body}</button>`;
    };
    const cells = (key, list) =>
      days
        .map((date) => {
          const matches = list.filter((s) => s.date === date);
          const attrs = `data-date="${date}" data-row="${esc(key)}"`;
          const add =
            (group === 'person' || !closed.has(key)) && isDate(date) && active.length
              ? btn(
                  'planCell',
                  '',
                  'plus',
                  'planAdd',
                  attrs +
                    ' aria-label="Ajouter une intervention pour ' +
                    esc(names.get(key)) +
                    ' le ' +
                    dayNames.get(date) +
                    '"',
                )
              : '';
          return `<td class="${date === current ? 'isToday' : ''} ${matches.length ? '' : 'isEmpty'}" ${attrs}><span class="planMobileDay">${dayNames.get(date)}</span>${matches.map(card).join('')}${add}</td>`;
        })
        .join('');
    const lines = sorted
      .filter(([key]) => rows.has(key))
      .map(([key, title]) => {
        const list = rows.get(key),
          weekTotal = totals(list, anchor).week;
        const name =
          group === 'person' ? esc(title) : btn('siteOpen', title, '', 'planLink', keyAttr(key));
        return `<tr><th scope="row">${name}<small>Pointé · ${hours(weekTotal.done)} sur ${hours(weekTotal.minutes)}</small></th>${cells(key, list)}</tr>`;
      })
      .join('');
    const summary = (name, x) =>
      `<div class="planSummary"><strong>${esc(name)}</strong><span>Charge <b>${hours(x.minutes)}</b></span><span>Pointé <b>${hours(x.done)}</b></span><span>Coût pointé <b>${priceText(x.cost)}</b></span></div>`;
    Sales.openArea('planning', 'Planning');
    $('sales').innerHTML = `<div class="planWrap">
      <div class="planTop">
        <h2>${period}</h2>
        ${btn('planPrev', '', 'right', 'planStep', 'aria-label="Semaine précédente"')}
        ${btn('planToday', 'Aujourd’hui', '', 'planStep')}
        ${btn('planNext', '', 'right', 'planStep', 'aria-label="Semaine suivante"')}
        ${canAdd ? btn('planNew', 'Nouvelle intervention', 'plus', 'planPrimary') : btn('siteNew', 'Créer un chantier', 'plus', 'planPrimary')}
      </div>
      <div class="planSheet">
        <div class="planTools">
          <label>Date de référence<input id="planWeek" type="date" min="1000-01-01" max="9999-12-31" value="${anchor}"></label>
          <label>Regrouper par<select id="planGroup">${option('person', 'Salarié', group)}${option('site', 'Chantier', group)}</select></label>
          <label>${label}<select id="planFilter">${option('', group === 'person' ? 'Tous les salariés' : 'Tous les chantiers', filter)}${sorted.map(([key, n]) => option(key, n, filter)).join('')}</select></label>
        </div>
        <div class="planSums" role="status">${summary('Semaine', sums.week)}${summary(display(anchor, { month: 'long', year: 'numeric' }), sums.month)}</div>
        ${
          lines
            ? `<table class="planGrid" aria-label="Interventions par ${label.toLowerCase()} du ${period}">
          <thead><tr><th scope="col">${label}</th>${days.map((date) => `<th scope="col" class="${date === current ? 'isToday' : ''}">${display(date, { weekday: 'short' })} ${Number(date.split('-').at(-1))}</th>`).join('')}</tr></thead>
          <tbody>${lines}</tbody></table>`
            : `<div class="planEmpty">${icon('calendar')}<b>Aucune intervention cette semaine</b>
          <p>${!sites.length ? 'Créez un chantier depuis un devis pour commencer.' : canAdd ? 'Ajoutez une intervention ou sélectionnez une autre semaine.' : 'Ouvrez un chantier en cours ou modifiez les filtres.'}</p>
          ${filter ? btn('planClear', 'Effacer le filtre', '', 'planLink') : ''}</div>`
        }
      </div>
      ${lines && canAdd ? '<p class="planHelp">Ouvrez une intervention pour la modifier ou pointer les heures. <span>Vous pouvez aussi la glisser vers une autre case.</span></p>' : ''}
    </div>`;
    $('planWeek').onchange = (e) => {
      if (!isDate(e.target.value)) {
        e.target.value = anchor;
        tell('Choisissez une date entre 1000 et 9999.');
        return;
      }
      anchor = e.target.value;
      draw('planWeek');
    };
    $('planFilter').onchange = (e) => {
      filter = e.target.value;
      draw('planFilter');
    };
    $('planGroup').onchange = (e) => {
      group = e.target.value;
      filter = '';
      draw('planGroup');
    };
    const grid = $('sales').querySelector('.planGrid');
    if (grid) activateDrops(grid, people);
    if (focus) ($(focus) || $('sales').querySelector('[data-act="' + focus + '"]'))?.focus();
  }

  function activateDrops(grid, people) {
    let moving;
    grid.ondragstart = (e) => {
      moving = e.target.closest('[data-act="planEdit"]')?.dataset.key;
      if (moving) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', moving);
      }
    };
    function clear() {
      grid.querySelector('.planOver')?.classList.remove('planOver');
    }
    grid.ondragover = (e) => {
      const cell = e.target.closest('td');
      if (!cell || !moving || !isDate(cell.dataset.date)) return;
      e.preventDefault();
      clear();
      cell.classList.add('planOver');
    };
    grid.ondragend = () => {
      clear();
      moving = '';
    };
    grid.ondrop = (e) => {
      e.preventDefault();
      clear();
      const cell = e.target.closest('td');
      if (!cell || !moving) return;
      const { date, row } = cell.dataset;
      const slot = Sales.ops().slots.find((s) => s.id === moving);
      moving = '';
      if (!slot || !isDate(date) || (date === slot.date && row === groupKey(slot, group))) return;
      const next = group === 'person' ? { person: people.get(row) } : { ref: row };
      editor({ ...slot, ...next, date }, 'Confirmer le déplacement');
    };
  }
  function editor(slot, title = '') {
    const { sites, slots } = Sales.ops();
    const available = sites.filter((s) => s.status === 'active');
    if (!available.length || (slot.ref && !available.some((s) => s.ref === slot.ref))) {
      return tell('Ouvrez un chantier en cours pour planifier une intervention.');
    }
    const names = [...new Map(slots.map((s) => [personKey(s.person), s.person])).values()];
    editId = slot.id || '';
    const chosen = slot.ref || available[0].ref;
    const rate =
      slot.rate == null
        ? ''
        : BigInt(slot.rate) / 100n + ',' + String(BigInt(slot.rate) % 100n).padStart(2, '0');
    show(
      title || (editId ? 'Modifier l’intervention' : 'Nouvelle intervention'),
      `
      <div class="planFields">
        <label class="full">Chantier<select id="planRef" required>${available.map((s) => option(s.ref, siteName(s.ref) + ' · ' + s.ref, chosen)).join('')}</select></label>
        <label>Salarié<input id="planPerson" value="${esc(slot.person || '')}" list="planPeople" required maxlength="80"></label>
        <datalist id="planPeople">${names.map((n) => option(n, n)).join('')}</datalist>
        <label>Travaux<input id="planTask" value="${esc(slot.task || '')}" required maxlength="140"></label>
        <label>Date<input id="planDate" type="date" min="1000-01-01" max="9999-12-31" required value="${esc(slot.date)}"></label>
        <label>Début<input id="planTime" type="time" value="${slot.time || '08:00'}" required></label>
        <label>Durée en minutes<input id="planMinutes" type="number" min="1" max="1440" step="1" required value="${slot.minutes || 420}"></label>
        <label>Coût horaire en €<input inputmode="decimal" id="planRate" required value="${rate}" maxlength="17"></label>
        <label class="full planCheck"><input id="planDone" type="checkbox" ${slot.done ? 'checked' : ''}>Pointer ces heures comme réalisées</label>
        <p id="planReview" class="full" role="status"></p>
        <p id="planError" class="full error" role="alert"></p>
        ${editId ? `<div class="full planExtras">${btn('planCopy', 'Dupliquer au lendemain', 'copy', 'planLink')}${btn('planDelete', 'Supprimer', 'trash', 'danger')}</div>` : ''}
      </div>`,
      'planSave',
      'Enregistrer',
    );
    modal.className = 'planDialog';
    const review = () => {
      const s = draft();
      const when =
        s.time && Number.isInteger(s.minutes) && s.minutes > 0 && end(s) <= 1440
          ? `${hours(s.minutes)} · Fin à ${clock(end(s))}`
          : 'Vérifiez les horaires';
      const amount =
        s.rate !== '-1' && Number.isInteger(s.minutes) && s.minutes > 0 && s.minutes <= 1440
          ? ' · ' + priceText(cost(s))
          : '';
      $('planReview').textContent =
        when +
        amount +
        (s.done
          ? ' · Le coût sera imputé au chantier.'
          : ' · Seules les heures pointées comptent dans les coûts réels.');
    };
    modal.querySelector('.planFields').oninput = review;
    review();
    $(editId ? 'planDate' : 'planPerson').focus();
  }

  function draft() {
    return {
      id: editId,
      ref: $('planRef').value,
      person: $('planPerson').value.trim(),
      task: $('planTask').value.trim(),
      date: $('planDate').value,
      time: $('planTime').value,
      minutes: $('planMinutes').valueAsNumber,
      rate: String(scaled($('planRate').value, 2)),
      done: $('planDone').checked,
    };
  }
  function nextId(slots) {
    const used = new Set(slots.map((s) => s.id));
    let n = 1;
    while (used.has('PL-' + n)) n++;
    return 'PL-' + n;
  }
  function apply(slot) {
    const ops = Sales.ops();
    if (slot && !slot.id) slot.id = nextId(ops.slots);
    const next = replace(ops, slot, editId);
    check(
      !slot?.done || slot.date <= day(),
      'Pointage futur impossible. Décochez les heures réalisées ou choisissez une date passée ou du jour.',
    );
    Sales.saveOps(next);
    if (!$('planWeek')) {
      group = 'person';
      filter = '';
      anchor = day();
    }
    if (slot) {
      anchor = slot.date;
      if (filter) filter = groupKey(slot, group);
    }
    closePanel();
    draw();
    const target =
      slot && $('sales').querySelector('[data-act="planEdit"][data-key="' + slot.id + '"]');
    (target || $('planWeek')).focus();
    tell(
      !slot
        ? 'Intervention supprimée.'
        : slot.done
          ? 'Heures pointées sur le chantier.'
          : 'Intervention enregistrée.',
    );
  }

  function handle(k, el) {
    if (!k?.startsWith('plan')) return false;
    const data = el?.dataset || {},
      key = data.key || '';
    try {
      switch (k) {
        case 'planning':
          render(key);
          break;
        case 'planPrev':
        case 'planNext':
        case 'planToday': {
          const d = k === 'planToday' ? day() : shift(anchor, k === 'planPrev' ? -7 : 7);
          check(isDate(d), 'Vous avez atteint la limite du calendrier.');
          anchor = d;
          draw(k);
          break;
        }
        case 'planClear':
          filter = '';
          draw('planFilter');
          break;
        case 'planEdit': {
          const slot = Sales.ops().slots.find((s) => s.id === key);
          check(slot, 'Choisissez une intervention existante.');
          editor(slot);
          break;
        }
        case 'planCell':
        case 'planNew': {
          const inView = Boolean($('planWeek'));
          const row = inView ? data.row || filter : '';
          const ref = key || (group === 'site' ? row : '');
          const person =
            group === 'person' && row
              ? Sales.ops().slots.find((s) => personKey(s.person) === row)?.person
              : '';
          const date = data.date || (inView ? anchor : day());
          editor({ ref, person, date });
          break;
        }
        case 'planCopy': {
          const s = draft();
          validate([s], Sales.ops().sites);
          const date = shift(s.date, 1);
          check(isDate(date), 'Le lendemain dépasse la limite du calendrier.');
          editor({ ...s, id: '', date, done: false }, 'Dupliquer l’intervention');
          break;
        }
        case 'planSave':
          apply(draft());
          break;
        case 'planDelete': {
          const s = Sales.ops().slots.find((s) => s.id === editId);
          show(
            'Supprimer l’intervention ?',
            `<p>${esc(s.person)} · ${dateText(s.date)} · ${s.time}</p><p>${esc(s.task)}</p>
           ${s.done ? '<p>La suppression retirera ' + hours(s.minutes) + ' et ' + priceText(cost(s)) + ' du chantier.</p>' : ''}<p id="planError" role="alert" class="error"></p>`,
            'planConfirm',
            'Supprimer',
          );
          modal.className = 'planDialog';
          break;
        }
        case 'planConfirm':
          apply(null);
          break;
        default:
          return false;
      }
    } catch (error) {
      if ($('planError')) $('planError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { validate, render, handle, week, totals, visible, replace, cost };
})();
