import { state, start, view, rangeView, calendarPage, month, eventDates, save, remove, reset, rememberView, warning } from './planner.js?v=3';

const $ = id => document.getElementById(id);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#${name}"/></svg>`;
const types = ['Все типы', 'Пары', 'Дедлайны', 'Экзамены', 'Личные задачи'];
const typeNames = ['', 'Пара', 'Дедлайн', 'Экзамен', 'Личная задача'];
const symbols = ['layout-grid', 'graduation-cap', 'flag', 'book-open-check', 'circle-check-big'];
const levels = ['Все приоритеты', 'Низкий', 'Обычный', 'Высокий'];
const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'UTC' });
const shortDays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const titles = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split(' ');
const dayNumber = date => Number(date.slice(8));
const year = date => date.slice(0, 4);
const monthName = (date, names = months) => names[Number(date.slice(5, 7)) - 1];
const dayLabel = date => `${dayNumber(date)} ${monthName(date)} ${year(date)}`;
const filtered = () => Boolean(state.type || state.priority);
const important = () => state.type === '2' && state.priority === '3';
const isMobile = matchMedia('(max-width: 900px)');
let schedule;
let dates;
let grid;
let editing;
let menuButton;
let toastTimer;
let picking = '';
let moreDays = '';
let visiblePages = 1;
let groups;

// В HTML попадают только экранированные названия и места. ID и даты выдаёт C++.
function escapeText(text) {
  const span = document.createElement('span');
  span.textContent = text;
  return span.innerHTML;
}

function periodLabel() {
  const { first, last } = schedule;
  if (first === last) return dayLabel(first);
  if (year(first) !== year(last)) return dayLabel(first) + ' – ' + dayLabel(last);
  if (monthName(first) !== monthName(last)) {
    return `${dayNumber(first)} ${monthName(first)} – ${dayLabel(last)}`;
  }
  return dayNumber(first) + '–' + dayLabel(last);
}

function countLabel(n) {
  const form = new Intl.PluralRules('ru').select(n);
  const word = { one: 'событие', few: 'события', many: 'событий' };
  return n + ' ' + word[form];
}

function announce(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3200);
}

function renderMonth(date) {
  grid = month(date);
  $('month').textContent = monthName(grid.first, titles) + ' ' + year(grid.first);
  $('month-prev').disabled = !grid.previous;
  $('month-next').disabled = !grid.next;
  const from = picking ? $('from').value : schedule.first;
  const to = picking ? $('to').value : schedule.last;
  const range = Boolean(picking || state.from);
  $('calendar').innerHTML = grid.dates.map(d => {
    if (!d) return '<span></span>';
    const adjacent = d.slice(0, 7) !== grid.first.slice(0, 7);
    const selected = range ? d === from || d === to : d === state.date;
    const inside = from && to && d >= from && d <= to;
    const classes = ['date-cell', adjacent && 'muted', inside && 'in-week',
      d === from && 'range-start', d === to && 'range-end'].filter(Boolean).join(' ');
    return `<button class="${classes}" data-date="${d}" aria-pressed="${selected}" aria-label="${dayLabel(d)}">
      <span>${dayNumber(d)}</span></button>`;
  }).join('');
}

function markMode() {
  const range = Boolean(state.from || picking);
  $('range').setAttribute('aria-pressed', range);
  $('week').setAttribute('aria-pressed', !range && state.week);
  $('day').setAttribute('aria-pressed', !range && !state.week);
  $('range-options').hidden = !picking;
  $('from').classList.toggle('picking', picking === 'from');
  $('to').classList.toggle('picking', picking === 'to');
}

function resetSelection() {
  picking = '';
  $('from').value = schedule.first;
  $('to').value = schedule.last;
  $('range-hint').textContent = '';
  $('show-results').textContent = 'Показать ' + countLabel(schedule.items.length);
  markMode();
  renderMonth(state.date);
}

function pickBoundary(field) {
  picking = field;
  markMode();
  $('range-hint').classList.remove('invalid');
  $('range-hint').textContent = field === 'from'
    ? 'Выберите начало на календаре или введите даты.'
    : 'Выберите последний день включительно.';
  $('show-results').textContent = 'Применить даты и фильтры';
}

function applySelection() {
  const from = $('from').value;
  const to = $('to').value;
  let period;
  try {
    if (!from || !to) throw new Error('Укажите обе даты периода.');
    period = rangeView(from, to);
  } catch (error) {
    $('range-hint').classList.add('invalid');
    $('range-hint').textContent = error.message;
    return;
  }
  if ($('mobile-dialog').open) $('mobile-dialog').close();
  navigate({ date: period.first, week: false, from: period.first, to: period.last });
}

function selectDate(date) {
  if (!picking && !state.from) return openDay(date);
  if (picking !== 'to' || !$('from').value) {
    $('from').value = date;
    $('to').value = '';
    pickBoundary('to');
    renderMonth(date);
  } else {
    $('to').value = date;
    renderMonth(grid.first);
    applySelection();
  }
}

function stepPeriod(direction) {
  const date = schedule[direction];
  if (!date) return;
  if (state.from) {
    navigate({ date, from: date, to: schedule[direction + 'End'] });
  } else {
    navigate({ date });
  }
}

function connectRange() {
  $('range').onclick = () => {
    if (isMobile.matches && !$('mobile-dialog').open) $('mobile-dialog').showModal();
    pickBoundary('from');
    renderMonth(schedule.first);
    if (isMobile.matches) $('mobile-dialog').scrollTop = 0;
    else $('from').focus({ preventScroll: true });
  };
  for (const key of ['from', 'to']) {
    const field = $(key);
    field.onfocus = () => pickBoundary(key);
    field.oninput = () => pickBoundary(key);
    field.onchange = () => {
      if (field.value && field.validity.valid) renderMonth(field.value);
    };
  }
  $('range-form').onsubmit = event => {
    event.preventDefault();
    applySelection();
  };
  $('cancel-range').onclick = resetSelection;
  $('show-results').onclick = () => {
    if (picking) applySelection();
    else $('mobile-dialog').close();
  };
  $('mobile-dialog').onclose = () => {
    if (picking) resetSelection();
  };
}

function renderFilters() {
  $('quick').setAttribute('aria-pressed', important());
  $('clear').hidden = !filtered();
  $('priority').value = state.priority;
  $('filters').classList.toggle('active', filtered());
  $('types').innerHTML = types.map((label, i) => `
    <button class="type-option kind-${i}" data-type="${i || ''}" aria-pressed="${i === Number(state.type)}">
      ${icon(symbols[i])}${label}<span class="grow"></span><span>${schedule.counts[i]}</span>
    </button>`).join('');
  $('applied').hidden = !filtered();
  $('applied').innerHTML = [
    ['type', types[Number(state.type)]], ['priority', levels[Number(state.priority)] + ' приоритет']
  ].map(([key, label]) => state[key]
    ? `<button class="chip" data-remove="${key}" aria-label="Снять фильтр «${label}»">${label}${icon('x')}</button>`
    : '').join('');
}

function eventRow(item) {
  const { id, title, place, type, time, priority } = item;
  return `<article class="event kind-${type}" data-id="${id}">
    <div class="time ${time ? '' : 'anytime'}">${time || 'Весь день'}</div>
    <div class="tile">${icon(symbols[type])}</div>
    <button class="event-name" data-action="edit" title="Изменить событие #${id}">
      <span class="name">${escapeText(title)}&nbsp;<span class="identifier">#${id}</span></span>
      <span class="meta"><span class="category">${typeNames[type]}</span>
        ${place ? `<span class="location">${icon('map-pin')}<span>${escapeText(place)}</span></span>` : ''}
      </span>
    </button>
    <span class="level level-${priority}" title="${levels[priority]} приоритет" aria-label="${levels[priority]} приоритет">
      <span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>${levels[priority]}</span>
    </span>
    <div class="event-actions">
      <button class="tool move" data-action="move" title="Перенести" aria-label="Перенести событие #${id}">${icon('calendar-arrow-right')}</button>
      <button class="tool" data-action="menu" title="Другие действия" aria-label="Действия с событием #${id}" aria-expanded="false" aria-controls="actions">${icon('ellipsis')}</button>
    </div>
  </article>`;
}

function canSchedule(date) {
  return date >= dates.min && date <= dates.max;
}

function dayBlock(date) {
  const rows = groups.get(date) || [];
  const available = canSchedule(date);
  const name = weekday.format(new Date(date + 'T00:00:00Z'));
  const dateText = year(schedule.first) === year(schedule.last)
    ? `${dayNumber(date)} ${monthName(date)}` : dayLabel(date);
  const current = !state.from && date === state.date;
  return `<section class="day-group panel ${current ? 'chosen' : ''}" data-day="${date}">
    <div class="day-head">
      <h3><button class="day-label" data-date="${date}" aria-label="Открыть день, ${dayLabel(date)}">
        <time datetime="${date}">${name[0].toUpperCase() + name.slice(1)}, ${dateText}</time>
      </button></h3>
      ${available ? `<button class="tool add-here" data-add="${date}" title="Добавить событие" aria-label="Добавить событие, ${dayLabel(date)}">${icon('plus')}</button>` : ''}
    </div>
    <div class="entries">${rows.length ? rows.map(eventRow).join('') :
      `<div class="day-empty">Нет событий${available ? `<button class="link" data-add="${date}">Добавить событие</button>` : ''}</div>`}
    </div></section>`;
}

function appendDays(from) {
  const page = calendarPage(from, schedule.last);
  $('schedule').insertAdjacentHTML('beforeend', page.dates.map(dayBlock).join(''));
  moreDays = page.more;
  $('more-days').hidden = !moreDays;
}

function renderAgenda() {
  const { items } = schedule;
  $('strip').hidden = Boolean(state.from);
  $('strip').innerHTML = (schedule.days || []).map((date, i) => date
    ? `<button data-date="${date}" aria-pressed="${state.date === date}" aria-label="${dayLabel(date)}">
         ${shortDays[i]}<strong>${dayNumber(date)}</strong></button>`
    : '<span></span>').join('');
  $('more-days').hidden = true;
  if (!items.length && filtered()) {
    $('schedule').innerHTML = `<div class="empty panel">${icon('list-filter')}<h3>Подходящих событий нет</h3>
      <p>Смените период или уберите один из фильтров.</p><button id="show-all" class="secondary">Снять фильтры</button></div>`;
    return;
  }
  // Даты, порядок и фильтрацию задаёт C++. Здесь собираются только блоки на экране.
  groups = new Map();
  for (const item of items) {
    if (!groups.has(item.date)) groups.set(item.date, []);
    groups.get(item.date).push(item);
  }
  $('schedule').replaceChildren();
  if (filtered()) {
    $('schedule').innerHTML = Array.from(groups.keys(), dayBlock).join('');
  } else {
    appendDays(schedule.first);
    for (let page = 1; page < visiblePages && moreDays; ++page) appendDays(moreDays);
  }
}

function render(keepDates = false) {
  closeMenu();
  schedule = view();
  dates = eventDates();
  $('count').textContent = countLabel(schedule.items.length);
  $('period').textContent = periodLabel();
  $('prev').disabled = !schedule.previous;
  $('next').disabled = !schedule.next;
  $('warning').textContent = warning;
  $('warning').hidden = !warning;
  $('status').innerHTML = warning
    ? icon('triangle-alert') + 'Ограничения записи'
    : icon('circle-check') + 'Сохранено в браузере';
  if (!keepDates || !picking) resetSelection();
  renderFilters();
  renderAgenda();
  rememberView();
}

function navigate(patch) {
  Object.assign(state, patch);
  const filterChange = 'priority' in patch || 'type' in patch;
  if (!filterChange) visiblePages = 1;
  render(filterChange);
}

function openDay(date) {
  if ($('mobile-dialog').open) $('mobile-dialog').close();
  navigate({ date, week: false, from: '', to: '' });
}

function dateHint() {
  const field = $('date');
  const invalid = !field.validity.valid;
  field.setAttribute('aria-invalid', invalid);
  $('date-hint').classList.toggle('invalid', invalid);
  const from = dates.min.split('-').reverse().join('.');
  const to = dates.max.split('-').reverse().join('.');
  $('date-hint').textContent = (invalid ? 'Выберите дату с ' : 'С ') + from + ' по ' + to + ' включительно';
}

function showEditor(item, move = false, date = state.date) {
  editing = item;
  dates = eventDates();
  $('editor-title').textContent = move ? 'Перенести событие' : item ? 'Изменить событие' : 'Добавить событие';
  $('move-title').hidden = !move;
  $('move-title').textContent = move ? `#${item.id} · ${item.title}` : '';
  document.querySelectorAll('.details').forEach(field => { field.hidden = move; });
  $('title').value = item?.title ?? '';
  $('date').min = dates.min;
  $('date').max = dates.max;
  $('date').value = item?.date ?? (canSchedule(date) ? date : dates.date);
  dateHint();
  $('time').value = item?.time ?? '';
  $('type').value = item?.type ?? (state.type || '1');
  $('level').value = item?.priority ?? (state.priority || '2');
  $('place').value = item?.place ?? '';
  $('form-error').hidden = true;
  $('editor-delete').hidden = !item || move;
  $('submit').textContent = move ? 'Перенести' : item ? 'Сохранить' : 'Добавить';
  $('editor').showModal();
  $(move ? 'date' : 'title').focus();
}

function submitEvent(event) {
  event.preventDefault();
  try {
    const item = save(editing?.id ?? '', new FormData(event.currentTarget));
    const moved = editing && (editing.date !== item.date || editing.time !== item.time);
    $('editor').close();
    state.date = item.date;
    if (state.from && (item.date < state.from || item.date > state.to)) {
      // После переноса за пределы периода сразу показываем новый день.
      state.from = state.to = '';
    }
    // Оставляем выбранные фильтры, если изменённое событие по-прежнему видно.
    if (filtered() && !view().items.some(entry => entry.id === item.id)) {
      state.type = state.priority = '';
    }
    render();
    const row = document.querySelector(`[data-id="${item.id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
    else if (state.from) openDay(item.date);
    announce(`Событие #${item.id} ${moved ? 'перенесено' : editing ? 'изменено' : 'добавлено'}`);
  } catch (error) {
    if (!$('date').validity.valid) {
      $('form-error').hidden = true;
      dateHint();
      $('date').focus();
      return;
    }
    $('form-error').textContent = error.message;
    $('form-error').hidden = false;
  }
}

function confirmAction(item) {
  $('confirm-title').textContent = item ? 'Удалить событие?' : 'Сбросить демо?';
  $('confirm-text').textContent = item
    ? `Событие «${item.title}» (#${item.id}) будет удалено из расписания.`
    : 'Все ваши изменения в этом браузере будут удалены. Откроется исходная неделя 14–20 декабря 2026 года.';
  $('confirm-action').textContent = item ? 'Удалить' : 'Сбросить';
  $('confirm-action').onclick = () => {
    try {
      if (item) remove(item.id);
      else {
        reset();
        visiblePages = 1;
      }
      $('confirm').close();
      $('editor').close();
      render();
      announce(item ? `Событие #${item.id} удалено` : 'Исходное расписание восстановлено');
    } catch (error) {
      $('confirm-text').textContent = error.message;
    }
  };
  $('confirm').showModal();
}

function closeMenu() {
  if (menuButton) menuButton.setAttribute('aria-expanded', 'false');
  menuButton = undefined;
  $('actions').hidden = true;
}

function toggleMenu(button) {
  const same = menuButton === button;
  closeMenu();
  if (same) return;
  menuButton = button;
  button.setAttribute('aria-expanded', 'true');
  const popup = $('actions');
  const rect = button.getBoundingClientRect();
  popup.hidden = false;
  popup.style.left = Math.max(8, rect.right - popup.offsetWidth) + 'px';
  const below = rect.bottom + 5;
  popup.style.top = (below + popup.offsetHeight < innerHeight
    ? below : rect.top - popup.offsetHeight - 5) + 'px';
  popup.querySelector('button').focus({ preventScroll: true });
}

function handleAction(button) {
  const action = button.dataset.action;
  if (action === 'menu') return toggleMenu(button);
  const article = (button.closest('.event') || menuButton.closest('.event'));
  const item = schedule.items.find(entry => entry.id === article.dataset.id);
  closeMenu();
  if (action === 'delete') confirmAction(item);
  else showEditor(item, action === 'move');
}

function moveFilters() {
  if (!isMobile.matches) $('mobile-dialog').close();
  $(isMobile.matches ? 'mobile-side-slot' : 'side-slot').append($('side'));
}

function connect() {
  connectRange();
  $('prev').onclick = () => stepPeriod('previous');
  $('next').onclick = () => stepPeriod('next');
  $('today').onclick = () => navigate({ date: eventDates().date, from: '', to: '' });
  $('month-prev').onclick = () => renderMonth(grid.previous);
  $('month-next').onclick = () => renderMonth(grid.next);
  $('week').onclick = () => navigate({ week: true, from: '', to: '' });
  $('day').onclick = () => openDay(state.date);
  $('more-days').onclick = () => {
    visiblePages++;
    appendDays(moreDays);
  };
  $('filters').onclick = () => $('mobile-dialog').showModal();
  $('quick').onclick = () => navigate(important() ? { type: '', priority: '' } : { type: '2', priority: '3' });
  $('priority').onchange = event => navigate({ priority: event.target.value });
  $('clear').onclick = () => navigate({ type: '', priority: '' });
  $('reset').onclick = () => confirmAction();
  $('reset').disabled = false;
  $('add').onclick = () => showEditor();
  $('event-form').onsubmit = submitEvent;
  $('date').oninput = dateHint;
  $('editor-delete').onclick = () => confirmAction(editing);
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.dataset.action) return handleAction(button);
    closeMenu();
    if (!button) return;
    const data = button.dataset;
    if (data.date) {
      if (button.closest('#calendar')) selectDate(data.date);
      else openDay(data.date);
    }
    if (data.add) showEditor(null, false, data.add);
    if ('type' in data) navigate({ type: data.type });
    if (data.remove) navigate({ [data.remove]: '' });
    if (button.id === 'show-all') $('clear').click();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && picking && !document.querySelector('dialog[open]')) resetSelection();
    if (event.key === 'Escape' && menuButton) {
      menuButton.focus();
      closeMenu();
    }
  });
  addEventListener('resize', closeMenu);
  addEventListener('scroll', closeMenu);
  isMobile.addEventListener('change', moveFilters);
  moveFilters();
}

document.querySelectorAll('button[data-close]').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});
$('about').onclick = () => $('info').showModal();
$('engine-state').textContent = 'Загрузка WebAssembly…';

try {
  await start();
  connect();
  render();
  $('boot').hidden = true;
  $('app').hidden = false;
  $('engine-state').innerHTML = icon('circle-check') + 'WebAssembly загружен';
} catch (error) {
  console.error(error);
  $('status').textContent = 'Сбой загрузки';
  $('engine-state').textContent = 'WebAssembly недоступен';
  $('boot').innerHTML = '<h2>Планировщик не загрузился</h2><p>Проверьте подключение и поддержку WebAssembly в браузере.</p><button class="primary" id="retry">Повторить</button>';
  $('retry').onclick = () => location.reload();
}
