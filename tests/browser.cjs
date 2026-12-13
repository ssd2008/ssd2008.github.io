// Запускается с чистым, непостоянным профилем. Не использует браузерный профиль пользователя.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const url = new URL(process.argv[2] || 'http://127.0.0.1:8186/');
const engine = process.argv[3] || 'chromium';
const wasm = fs.readFileSync(path.join(__dirname, '../assets/planner.wasm'));
const key = 'semester-planner.schedule.v1';

async function check(context) {
  const page = await context.newPage();
  // Учебный пример относится к декабрю 2026 года. В Москве уже следующий день.
  await page.clock.setFixedTime(new Date('2026-12-12T22:30:00Z'));
  const issues = [];
  const requests = [];
  page.on('pageerror', e => issues.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') issues.push(m.text());
  });
  page.on('request', req => requests.push(new URL(req.url()).origin));
  const ids = () => page.locator('.event').evaluateAll(rows => rows.map(row => row.dataset.id));
  const click = selector => page.locator(selector).click();
  const time = (day, id) => page.locator(`[data-day="${day}"] [data-id="${id}"] .time`).innerText();
  const reset = async () => { await click('#reset'); await click('#confirm-action'); };

  assert.deepEqual(await context.cookies(), []);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === new URL('assets/planner.wasm', url).pathname);
  const home = await page.goto(url.href);
  assert.equal(home.status(), 200);
  const binary = await response;
  assert.equal(binary.status(), 200);
  assert.match(binary.headers()['content-type'], /^application\/wasm\b/);
  assert.ok((await binary.body()).equals(wasm), 'Получен другой WASM');
  await page.waitForSelector('#app');
  assert.equal(await page.innerText('#period'), '14–20 декабря 2026');
  assert.deepEqual(await ids(), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.equal(await page.locator('.day-group').count(), 7);
  console.log('✓ Чистый профиль, модуль совпадает побайтно, исходная неделя');

  const blocks = () => page.locator('.day-group').evaluateAll(days => days.map(day => day.dataset.day));
  const pickOnGrid = async (from, to) => {
    await click('#range');
    await click(`#calendar [data-date="${from}"]`);
    await click(`#calendar [data-date="${to}"]`);
  };
  const enterRange = async (from, to) => {
    await click('#range');
    await page.fill('#from', from);
    await page.fill('#to', to);
    await click('#apply-range');
  };
  const sample = ['2026-12-14', '2026-12-15', '2026-12-16'];
  await pickOnGrid(sample[0], sample[2]);
  assert.deepEqual(await blocks(), sample);
  assert.deepEqual(await ids(), ['1', '2', '3', '4', '5']);
  assert.equal(await page.innerText('#period'), '14–16 декабря 2026');
  assert.deepEqual(await page.locator('.day-head time').allInnerTexts(), [
    'Понедельник, 14 декабря', 'Вторник, 15 декабря', 'Среда, 16 декабря'
  ]);
  assert.ok(await page.locator('.day-group').evaluateAll(groups => groups.every(group => {
    const title = group.querySelector('.day-head').getBoundingClientRect();
    const events = group.querySelector('.entries').getBoundingClientRect();
    return title.bottom <= events.top + 1 && title.width >= events.width - 1;
  })));
  await click('#quick');
  assert.deepEqual(await ids(), ['2']);
  await click('#quick');
  await click('#next');
  assert.deepEqual(await blocks(), ['2026-12-17', '2026-12-18', '2026-12-19']);
  assert.deepEqual(await ids(), ['6', '7']);
  await click('#prev');
  assert.deepEqual(await blocks(), sample);
  await click('[data-id="2"] .move');
  await page.fill('#date', '2026-12-16');
  await page.fill('#time', '09:30');
  await click('#submit');
  await page.reload();
  await page.waitForSelector('.event');
  assert.deepEqual(await blocks(), sample);
  assert.equal(await time('2026-12-16', 2), '09:30');
  assert.deepEqual(await ids(), ['1', '3', '2', '4', '5']);
  await click('[data-day="2026-12-15"] .add-here');
  assert.equal(await page.inputValue('#date'), '2026-12-15');
  await page.fill('#title', 'Подготовка доклада');
  await click('#submit');
  assert.equal(await time('2026-12-15', 10), 'Весь день');
  await click('[data-id="10"] .move');
  await page.fill('#date', '2026-12-21');
  await click('#submit');
  assert.deepEqual(await blocks(), ['2026-12-21']);
  assert.deepEqual(await ids(), ['10', '9']);
  await reset();
  console.log('✓ 14–16 декабря, три блока, фильтрация, перенос внутри и за пределы периода');

  await enterRange('2026-12-16', '2026-12-14');
  assert.match(await page.innerText('#range-hint'), /раньше начала/);
  assert.equal(await page.innerText('#period'), '14–20 декабря 2026');
  await page.fill('#to', '2026-12-16');
  await click('#apply-range');
  assert.deepEqual(await blocks(), ['2026-12-16']);
  assert.deepEqual(await ids(), ['4', '5']);
  await enterRange('2026-12-31', '2027-01-02');
  assert.deepEqual(await blocks(), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.match(await page.innerText('#period'), /2026.*2027/);
  await enterRange('2028-02-28', '2028-03-01');
  assert.deepEqual(await blocks(), ['2028-02-28', '2028-02-29', '2028-03-01']);
  await enterRange('2026-12-01', '2027-01-31');
  await click('#more-days');
  await click('[data-day="2027-01-31"] .add-here');
  await page.fill('#title', 'Конец периода');
  await click('#submit');
  assert.equal(await time('2027-01-31', 10), 'Весь день');
  const long = await blocks();
  assert.equal(long.length, 62);
  assert.equal(new Set(long).size, 62);
  assert.equal(long.at(-1), '2027-01-31');
  await reset();
  console.log('✓ Ручной ввод, обратные даты, один день, стык лет, високосный февраль и длинный период');

  await click('#day');
  assert.deepEqual(await ids(), ['4', '5']);
  await click('#week');
  await click('#next');
  assert.deepEqual(await ids(), ['9']);
  await click('#prev');
  await click('#types [data-type="2"]');
  assert.deepEqual(await ids(), ['2', '6', '7']);
  await page.selectOption('#priority', '3');
  assert.deepEqual(await ids(), ['2', '7']);
  await click('#clear');
  await click('#quick');
  assert.deepEqual(await ids(), ['2', '7']);
  console.log('✓ День, неделя, переход, оба фильтра и быстрый фильтр #2 + #7');

  await click('[data-id="7"] .move');
  await page.fill('#date', '2026-12-19');
  await page.fill('#time', '16:45');
  await click('#submit');
  assert.equal(await time('2026-12-19', 7), '16:45');
  await page.reload();
  await page.waitForSelector('.event');
  assert.deepEqual(await ids(), ['2', '7']);
  assert.equal(await time('2026-12-19', 7), '16:45');
  assert.match(await page.evaluate(key => localStorage.getItem(key), key), /\n7 2026-12-19 16:45 2 3 /);
  const tab = await context.newPage();
  await tab.goto(url.href);
  assert.equal(await tab.innerText('[data-day="2026-12-19"] [data-id="7"] .time'), '16:45');
  await tab.close();
  console.log('✓ #7 после перезагрузки и в новой вкладке — 19 декабря, 16:45');

  await click('#quick');
  await click('#add');
  await page.fill('#title', '   ');
  await click('#submit');
  assert.match(await page.innerText('#form-error'), /название/);
  const name = 'Зачёт "C++" <u>тест</u> 🧩';
  await page.fill('#title', name);
  await page.fill('#place', 'ГК 321');
  await page.fill('#date', '2026-12-19');
  await page.fill('#time', '00:00');
  await page.selectOption('#type', '3');
  await page.selectOption('#level', '3');
  await click('#submit');
  assert.equal(await time('2026-12-19', 10), '00:00');
  assert.ok((await page.innerText('[data-id="10"] .name')).includes(name));
  assert.equal(await page.locator('.event u').count(), 0);
  await click('[data-id="10"] .event-name');
  await page.fill('#time', '');
  await click('#submit');
  assert.equal(await time('2026-12-19', 10), 'Весь день');
  await click('[data-id="10"] [data-action="menu"]');
  await click('#actions [data-action="delete"]');
  await click('#confirm-action');
  await page.reload();
  await page.waitForSelector('.event');
  assert.equal((await ids()).includes('10'), false);
  await reset();
  assert.equal(await time('2026-12-18', 7), '18:00');
  assert.deepEqual(await ids(), ['1', '2', '3', '4', '5', '6', '7', '8']);
  console.log('✓ Пустой заголовок, добавление, экранирование, правка, удаление и сброс');

  const saved = () => page.evaluate(key => localStorage.getItem(key), key);
  const before = await saved();
  const min = '2026-09-01';
  const max = '2036-12-13';
  await click('#add');
  await page.fill('#title', 'Сдать практикум');
  await page.selectOption('#type', '2');
  assert.equal(await page.getAttribute('#date', 'min'), min);
  assert.equal(await page.getAttribute('#date', 'max'), max);
  for (const date of ['1726-12-14', '2026-08-31', '2036-12-14']) {
    await page.fill('#date', date);
    await click('#submit');
    assert.ok(await page.isVisible('#editor'));
    assert.equal(await page.getAttribute('#date', 'aria-invalid'), 'true');
    assert.match(await page.innerText('#date-hint'), /01\.09\.2026.*13\.12\.2036/);
    assert.equal(await page.inputValue('#title'), 'Сдать практикум');
    assert.equal(await saved(), before);
  }
  await page.fill('#date', min);
  assert.equal(await page.getAttribute('#date', 'aria-invalid'), 'false');
  await click('#submit');
  assert.equal(await time(min, 10), 'Весь день');
  assert.equal(await page.locator('[data-add="2026-08-31"]').count(), 0);
  const created = await saved();
  await click('[data-id="10"] .move');
  await page.fill('#date', '2036-12-14');
  await click('#submit');
  assert.equal(await saved(), created);
  await page.fill('#date', max);
  await click('#submit');
  await page.reload();
  assert.equal(await time(max, 10), 'Весь день');
  await reset();
  // Старая запись не должна блокировать всё расписание.
  await page.evaluate(key => localStorage.setItem(key,
    localStorage.getItem(key).replace('7 2026-12-18', '7 1726-12-18')), key);
  await page.reload();
  await page.waitForSelector('#app');
  assert.equal(await page.isVisible('#warning'), false);
  await enterRange('1726-12-18', '1726-12-18');
  assert.deepEqual(await ids(), ['7']);
  await click('[data-id="7"] .move');
  await page.fill('#date', '2026-12-19');
  await click('#submit');
  assert.equal(await time('2026-12-19', 7), '18:00');
  await reset();
  console.log('✓ Даты добавления и переноса, обе границы, сохранность данных и исправление записи за 1726 год');

  const result = await page.evaluate(async () => {
    // Независимый экземпляр модуля без ограничений HTML-полей.
    const { default: createPlanner } = await import('/assets/planner.mjs');
    const cpp = await createPlanner();
    const example = cpp.FS.readFile('/example.plan');
    cpp.FS.writeFile('/schedule.plan', example);
    const update = (date, time) => cpp.updateEvent('7', 'Задание', '2', date, time, '3', '');
    const errors = [
      update('2026-02-29', '10:00'), update('2026-04-31', '11:00'),
      update('1726-12-14', '12:00'), update('2036-12-14', '10:30'),
      cpp.updateEvent('', 'Дедлайн', '2', '2026-08-31', '', '3', ''),
      cpp.updateEvent('', 'Пара', '1', '1726-09-01', '', '2', ''),
      update('2026-01-01', '24:00'), cpp.deleteEvent('123456'),
      cpp.getView('2026-12-16', true, '257', '3'),
      cpp.getRange('2026-12-16', '2026-12-14', '', ''),
      cpp.getRange('2026-02-29', '2026-03-01', '', ''),
      cpp.getRange('2026-12-14', '2026-12-16', '2', '259')
    ].map(result => result.error);
    const unchanged = cpp.FS.readFile('/schedule.plan').every((byte, i) => example[i] === byte);
    return {
      errors, unchanged, leap: update('2028-02-29', '23:59').date,
      yearEnd: cpp.getView('2027-01-01', true, '', '').first,
      first: cpp.getMonth('0001-01-01').previous, last: cpp.getMonth('9999-12-31').next
    };
  });
  assert.ok(result.errors.every(Boolean));
  assert.ok(result.unchanged);
  assert.equal(result.leap, '2028-02-29');
  assert.equal(result.yearEnd, '2026-12-28');
  assert.equal(result.first, '');
  assert.equal(result.last, '');
  console.log('✓ Прямые вызовы C++ проверяют даты, время, коды, ID и границы календаря');

  for (const width of [1440, 1280, 1024, 901, 820, 716, 680, 430, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `Горизонтальная прокрутка при ширине ${width}`);
  }
  await pickOnGrid(sample[0], sample[2]);
  assert.deepEqual(await blocks(), sample);
  assert.equal(await page.isVisible('#mobile-dialog'), false);
  await click('#range');
  await page.fill('#from', '2026-12-16');
  await page.fill('#to', '2026-12-18');
  await click('#types [data-type="2"]');
  await page.selectOption('#priority', '3');
  await click('#show-results');
  assert.equal(await page.innerText('#period'), '16–18 декабря 2026');
  assert.deepEqual(await ids(), ['7']);
  await reset();
  await enterRange('2026-12-14', '2026-12-20');
  assert.equal((await blocks()).length, 7);
  await reset();
  await click('#filters');
  await click('#types [data-type="2"]');
  await page.selectOption('#priority', '3');
  await click('#show-results');
  assert.deepEqual(await ids(), ['2', '7']);
  await click('[data-id="2"] [data-action="menu"]');
  await click('#actions [data-action="move"]');
  await page.fill('#date', '2026-12-22');
  await click('#submit');
  assert.equal(await time('2026-12-22', 2), '23:59');
  await reset();
  await click('#strip [data-date="2026-12-15"]');
  assert.deepEqual(await ids(), ['3']);
  await click('#add');
  await page.fill('#title', 'Неверный год');
  await page.fill('#date', '1726-12-15');
  await click('#submit');
  assert.ok(await page.isVisible('#date-hint.invalid'));
  assert.ok(await page.locator('#editor').evaluate(el => el.scrollWidth <= el.clientWidth));
  await click('#editor .secondary[data-close]');
  console.log('✓ Ширины 320–1440 px, мобильные фильтры, перенос в другую неделю и выбор дня');

  await page.evaluate(key => localStorage.setItem(key, 'сломанная копия'), key);
  await page.reload();
  await page.waitForSelector('#warning');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), 'сломанная копия');
  await reset();
  assert.equal(await page.locator('#warning').isVisible(), false);
  assert.equal(await time('2026-12-18', 7), '18:00');
  for (const [now, first, last] of [
    ['2027-08-31T20:59:59Z', '2026-09-01', '2037-08-31'],
    ['2027-08-31T21:00:00Z', '2027-09-01', '2037-09-01'],
    ['2028-02-29T09:00:00Z', '2027-09-01', '2038-02-28']
  ]) {
    await page.clock.setFixedTime(new Date(now));
    await click('#add');
    assert.equal(await page.getAttribute('#date', 'min'), first);
    assert.equal(await page.getAttribute('#date', 'max'), last);
    await click('#editor .secondary[data-close]');
  }
  console.log('✓ Смена учебного года в полночь по местному времени и 29 февраля');
  assert.deepEqual([...new Set(requests)], [url.origin]);
  assert.deepEqual(issues, []);
  console.log('✓ Восстановление после ошибки, все ресурсы локальные, ошибок консоли нет');
}

async function main() {
  const browser = engine === 'webkit' ? await webkit.launch() :
    await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
  try {
    const context = await browser.newContext({
      locale: 'ru-RU', timezoneId: 'Europe/Moscow', viewport: { width: 1280, height: 900 }
    });
    context.setDefaultTimeout(10000);
    console.log(url.origin, engine, browser.version());
    await check(context);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
