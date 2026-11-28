// FormatFields (which of a value's fields fill Format, in order): extra
// source keys (rank), fewer fields (description only), values stored in RT
// (sortorder), RT's own cascade, the Query Builder, list styles, defaults and
// invalid settings. Needs RT_RESTART: rewrites the test config and restarts
// RT per configuration; puts setup.pl's default back at the end.
const H = require('./helper');
const { BASE, CF: F, TICKET, check, J, eq, rtCoreHistoryRace, configure, DEFAULT_CONFIG: DEMO } = H;
const CF = { Department: F.Department, Client: F.Client, ClientOrders: F.ClientOrders, Priority: F.PriorityLevel, Features: F.Features, Class: F.PriorityClass };

// Source data: Department and Client Orders carry a "rank" key.
const src = H.readSrc();
Object.assign(src, {
  'Department': [{ name: 'Engineering', description: 'R&D team', rank: 1 }, { name: 'Finance', rank: 2 }, { name: 'Sales', description: 'Field sales' }, { name: 'Legal' }],
  'Client': ['Acme', 'Globex', 'Initech'],
  'Client Orders': [{ name: 'A-1001', category: 'Acme' }, { name: 'G-2001', description: 'Globex one', rank: 5, category: 'Globex' }, { name: 'G-2002', description: 'Globex two', category: 'Globex' }, { name: 'I-3001', category: 'Initech' }],
});
H.writeSrc(src);
H.setValues(TICKET, { 'Client': ['Acme'], 'Client Orders': ['A-1001'] });

(async () => {
  const b = await H.launch();
  let page, errors;
  const login = async () => {
    page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); errors = [];
    page.on('pageerror', e => { if (!rtCoreHistoryRace(e)) errors.push(e.message); });
    await H.login(page);
  };
  const open = async path => { await page.goto(BASE + path, { referer: BASE + '/' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); };
  // [label, title] per option of the field's visible select
  // (sorted by value: TomSelect moves the selected option within the <select>)
  const opts = sel => page.locator(sel).first().evaluate(s => [...s.options].filter(o => o.value && o.value !== 'NULL')
    .sort((a, b) => a.value.localeCompare(b.value)).map(o => [o.textContent.trim(), o.getAttribute('title')]));
  const W = id => `select[name$="CustomField-${id}-Values"]`;
  const listLabels = id => page.evaluate(id => [...document.querySelectorAll(`input.form-check-input[name*="CustomField-${id}-Value"]`)].filter(i => i.value)
    .map(i => document.querySelector(`label[for="${CSS.escape(i.id)}"]`).textContent), id);
  // ------------------------------------------------------------ FormatFields
  configure(`Set(%CFValueDescriptions,
    '*' => {},
    'Department'     => { Format => '#%s %s (%s)', FormatFields => [ 'rank', 'Name', 'description' ] },
    'Priority Level' => { Format => '%s', FormatFields => [ 'description' ] },
    'Priority Class' => { ListStyle => 'inline', Format => '%s. %s: %s', FormatFields => [ 'sortorder', 'name', 'description' ] },
    'Features'       => { Format => '%s:%s', FormatFields => [ 'id', 'name' ] },
    'Client Orders'  => { Format => '%s [%s]', FormatFields => [ 'name', 'rank' ] },
);`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${TICKET}`);
  let o = await opts(W(CF.Department));
  check('1. extra source key (rank), reordered; a value with nothing but its name stays plain', eq(o, [
    ['#1 Engineering (R&D team)', 'R&D team'], ['#2 Finance ()', null], ['Legal', null], ['# Sales (Field sales)', 'Field sales']]), J(o));
  o = await opts(`select[name*="CustomField-${CF.Priority}-Value"]`);
  check('2. fewer fields: description only; no description -> the name', eq(o.map(x => x[0]).sort(), ['Can wait', 'Normal', 'Same day & "urgent"', "Tom's queue (internal)"]), J(o));
  check('3. RT-stored values: sortorder, in an inline list', eq(await listLabels(CF.Class), ['0. P1: Outage', '1. P2: Degraded', '2. P3: Question']), J(await listLabels(CF.Class)));
  check('4. muted list ignores Format/FormatFields (name + description)', (await listLabels(CF.Features))[0] === 'Gift wrap Plain brown paper', J(await listLabels(CF.Features)));

  // RT's own cascade: the child's list, filtered to the parent's value
  await page.locator(W(CF.Client)).first().locator('xpath=following-sibling::div[contains(@class,"ts-wrapper")][1]//div[contains(@class,"ts-control")]').click();
  await page.locator('.ts-dropdown:visible .option', { hasText: 'Globex' }).first().click(); await page.waitForTimeout(500);
  o = await opts(W(CF.ClientOrders));
  check('5. Cascade child (RT\'s own): FormatFields with the extra key', eq(o, [['G-2001 [5]', 'Globex one'], ['G-2002', 'Globex two']]), J(o));

  await open('/Search/Build.html?Query=' + encodeURIComponent("Queue = 'General'"));
  o = await opts('select[name="ValueOfCF.{Department}"]');
  check('6. Query Builder uses FormatFields', eq(o.map(x => x[0]), ['#1 Engineering (R&D team)', '#2 Finance ()', 'Legal', '# Sales (Field sales)']), J(o));
  check('7. no JS errors', errors.length === 0, J(errors));

  // ------------------------------------------------------------ defaults
  configure(`Set(%CFValueDescriptions, '*' => {});`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${TICKET}`);
  o = await opts(W(CF.Department));
  check('8. default: name and description, "%s (%s)"; other keys ignored', eq(o.map(x => x[0]), ['Engineering (R&D team)', 'Finance', 'Legal', 'Sales (Field sales)']), J(o));

  // ------------------------------------------------------------ invalid
  configure(`Set(%CFValueDescriptions,
    '*' => { Format => '%s / %s' },
    'Department'     => { FormatFields => [ 'rank', 'name', 'description' ] },
    'Priority Level' => { FormatFields => 'description' },
    'Priority Class' => { ListStyle => 'inline', FormatFields => [ 'description' ], Format => '%s' },
);`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${TICKET}`);
  o = await opts(W(CF.Department));
  check('9. 3 fields but the (inherited) Format takes 2: both back to the defaults', eq(o.map(x => x[0]), ['Engineering (R&D team)', 'Finance', 'Legal', 'Sales (Field sales)']), J(o));
  o = await opts(`select[name*="CustomField-${CF.Priority}-Value"]`);
  check('10. FormatFields not a list: default fields, \'*\' Format', o.some(x => x[0] === 'Low / Can wait'), J(o));
  check('11. one field, one-value Format: fine', eq(await listLabels(CF.Class), ['Outage', 'Degraded', 'Question']), J(await listLabels(CF.Class)));
  const warns = H.configWarnings();   // the same settings code, run in Perl
  check('12. warnings logged', [/'Department': Format '%s \/ %s' doesn't take exactly 3 values \(FormatFields: rank, name, description\)/, /'Priority Level': FormatFields should be a list/]
    .every(r => warns.some(w => r.test(w))), J(warns.slice(0, 4)));

  configure(DEMO);
  H.done();
  await b.close();
})().catch(e => { try { configure(DEMO); } catch (x) {} H.crash(e); });
