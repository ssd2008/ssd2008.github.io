// C++ читает и пишет этот файл в виртуальной файловой системе Emscripten.
const file = '/schedule.plan';
const key = 'semester-planner.schedule.v1';
const viewKey = 'semester-planner.view.v1';
const initial = { date: '2026-12-16', week: true, from: '', to: '', type: '', priority: '' };

let core;
let example;
let saved;
let storage;
export const state = { ...initial };
export let warning = '';

function checked(result) {
  if (result.error) throw new Error(result.error);
  return result;
}

export function rangeView(from, to) {
  return checked(core.getRange(from, to, state.type, state.priority));
}

export function calendarPage(from, to) {
  return checked(core.getDays(from, to));
}

export function view() {
  if (state.from) return rangeView(state.from, state.to);
  return checked(core.getView(state.date, state.week, state.type, state.priority));
}

export function eventDates() {
  return checked(core.getToday());
}

export function month(date) {
  return checked(core.getMonth(date));
}

export function rememberView() {
  // Выбранный день и фильтры относятся только к текущей вкладке.
  try {
    sessionStorage.setItem(viewKey, JSON.stringify(state));
  } catch {
    // На сохранение самого расписания это не влияет.
  }
}

export async function start() {
  const { default: createPlanner } = await import('./assets/planner.mjs?v=3');
  core = await createPlanner({
    locateFile: name => new URL(`./assets/${name}?v=3`, import.meta.url).href
  });
  example = core.FS.readFile('/example.plan', { encoding: 'utf8' });
  try {
    saved = localStorage.getItem(key);
    storage = localStorage;
  } catch {
    warning = 'Хранилище браузера недоступно. Изменения останутся только до обновления страницы.';
  }
  core.FS.writeFile(file, saved ?? example);
  try {
    view();
  } catch (error) {
    if (saved == null) throw error;
    // Не затираем непригодную для чтения копию без явного сброса.
    core.FS.writeFile(file, example);
    warning = 'Не удалось прочитать сохранённые данные. Открыт пример. Для записи изменений сбросьте демо.';
    return;
  }
  try {
    const previous = JSON.parse(sessionStorage.getItem(viewKey));
    if (previous && typeof previous.week === 'boolean' &&
        ['date', 'type', 'priority'].every(k => typeof previous[k] === 'string')) {
      const { date, week, type, priority } = previous;
      Object.assign(state, { date, week, type, priority });
      if (typeof previous.from === 'string' && previous.from &&
          typeof previous.to === 'string' && previous.to) {
        const period = rangeView(previous.from, previous.to);
        state.from = period.first;
        state.to = period.last;
        state.week = false;
        state.date = period.first;
      } else {
        state.date = view().date;
      }
    }
  } catch {
    Object.assign(state, initial);
  }
}

function change(operation, resetting = false) {
  if (warning && storage && !resetting) throw new Error(warning);
  if (storage && storage.getItem(key) !== saved) {
    throw new Error('В другой вкладке изменили расписание. Обновите страницу перед записью.');
  }
  const before = core.FS.readFile(file);
  try {
    const result = operation();
    if (storage) {
      const text = core.FS.readFile(file, { encoding: 'utf8' });
      try {
        storage.setItem(key, text);
      } catch {
        throw new Error('Не удалось сохранить изменения. Проверьте свободное место в браузере.');
      }
      saved = text;
    }
    return result;
  } catch (error) {
    core.FS.writeFile(file, before);
    throw error;
  }
}

export function save(id, form) {
  return change(() => checked(core.updateEvent(
    id, form.get('title').trim(), form.get('type'), form.get('date'),
    form.get('time'), form.get('priority'), form.get('place').trim()
  )));
}

export function remove(id) {
  change(() => checked(core.deleteEvent(id)));
}

export function reset() {
  change(() => core.FS.writeFile(file, example), true);
  Object.assign(state, initial);
  if (storage) warning = '';
  rememberView();
}
