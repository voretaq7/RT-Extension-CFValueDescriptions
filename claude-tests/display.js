// Descriptions on the ticket view (DisplayStyle, DisplayFormat,
// DisplayFormatFields), independent of the edit labels: values stored in RT,
// external values looked up with ExternalValuesForNames (only the ticket's
// names, once per field), the same name in two categories, multi-value
// fields, a source without ExternalValuesForNames, DisplayStyle not set,
// inline edit, and %CFValueDescriptions not set at all.
// Needs RT_RESTART: rewrites the test config and restarts RT per
// configuration; puts setup.pl's default and the ticket's values back.
const H = require('./helper');
const { BASE, CF: F, TICKET: T, check, J, eq, rtCoreHistoryRace, configure, flag, mark, fetchesSince: fetches } = H;
const CF = { Department: F.Department, CostCenter: F.CostCenter, Client: F.Client, ClientOrders: F.ClientOrders, BigList: F.BigList,
             Priority: F.PriorityLevel, Ship: F.ShippingMethod, Features: F.Features };

const src = H.readSrc();
Object.assign(src, {
  'Department': [{ name: 'Engineering', description: 'R&D <core> team', rank: 1 }, { name: 'Finance', description: 'Accounts & payroll', rank: 2 }, { name: 'Sales', description: 'Field sales', rank: 3 }, { name: 'Legal' }],
  'Cost Center': [{ name: 'CC-100', description: 'Head office' }, { name: 'CC-200', description: 'Branches' }],
  'Client': ['Acme', 'Globex', 'Initech'],
  // X-1 exists for two clients, with different descriptions
  'Client Orders': [{ name: 'A-1001', description: 'Acme one', category: 'Acme' }, { name: 'X-1', description: 'Acme flavour of X-1', category: 'Acme' },
                    { name: 'G-2001', description: 'Globex one', category: 'Globex' }, { name: 'X-1', description: 'Globex flavour of X-1', category: 'Globex' }],
  'Big List': Array.from({ length: 12 }, (_, i) => ({ name: 'Item ' + String(i + 1).padStart(2, '0'), ...(i === 2 ? { description: 'Third item' } : {}) })),
});
H.writeSrc(src);

const VALUES = { 'Department': ['Engineering'], 'Cost Center': ['CC-100'], 'Client': ['Globex'], 'Client Orders': ['X-1'], 'Big List': ['Item 03', 'Item 07'],
                 'Priority Level': ['High (P1)'], 'Shipping Method': ['Express'], 'Features': ['Gift wrap', 'Insurance', 'Signature'] };
const ORIGINAL_VALUES = H.readValues(T, Object.keys(VALUES));
const setup = (block, { noForNames = false } = {}) => { flag('no-fornames', noForNames); H.setValues(T, VALUES); configure(block); };

const CONFIG = `Set(%CFValueDescriptions,
    '*' => {},
    # edit: "#1 Engineering"; ticket view: "Engineering - R&D team (rank 1)"
    'Department'      => { Format => '#%s %s', FormatFields => [ 'rank', 'name' ],
                           DisplayStyle => 'inline', DisplayFormat => '%s - %s (rank %s)', DisplayFormatFields => [ 'name', 'description', 'rank' ] },
    'Priority Level'  => { DisplayStyle => 'below' },
    'Shipping Method' => { ListStyle => 'below', DisplayStyle => 'inline' },
    'Features'        => { DisplayStyle => 'muted' },
    'Client Orders'   => { DisplayStyle => 'muted' },
    'Big List'        => { DisplayStyle => 'muted' },
);`;

(async () => {
  const b = await H.launch();
  let page, errors;
  const login = async (scale = 1) => {
    page = await (await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: scale })).newPage(); errors = [];
    page.on('pageerror', e => { if (!rtCoreHistoryRace(e)) errors.push(e.message); });
    await H.login(page);
  };
  const open = async path => { await page.goto(BASE + path, { referer: BASE + '/' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(700); };
  const view = `/Ticket/Display.html?id=${T}`;
  // Shown value(s) per field, from the (visible) view panels: [text, title, has a description span]
  const shown = id => page.evaluate(id => [...document.querySelectorAll(`.inline-edit-display #CF-${id}-ShowRow .current-value, .show-custom-fields-container #CF-${id}-ShowRow .current-value`)].slice(0, 1)
    .flatMap(v => { const items = v.querySelectorAll('li'); return [...(items.length ? items : [v])].map(e => {
      const s = e.querySelector('.cfvd-value'); return [e.innerText.trim().replace(/\s*\n\s*/g, ' / '), s ? s.getAttribute('title') : null, !!e.querySelector('.cfvd-description')]; }); }), id);

  // ------------------------------------------------------------ main config
  setup(CONFIG);
  await login();
  let m = mark(), lm = H.logMark();
  await open(view);
  const f = fetches(m);
  check('1. external, inline, own DisplayFormat/DisplayFormatFields (independent of the edit format)', eq(await shown(CF.Department), [['Engineering - R&D <core> team (rank 1)', 'R&D <core> team', false]]), J(await shown(CF.Department)));
  check('2. stored in RT, below; markup in a description is text', eq(await shown(CF.Priority), [['High (P1) / Same day & "urgent"', 'Same day & "urgent"', true]]), J(await shown(CF.Priority)));
  check('3. radio list field, inline with the default DisplayFormat', eq(await shown(CF.Ship), [['Express (Next business day, order by 2pm)', 'Next business day, order by 2pm', false]]), J(await shown(CF.Ship)));
  check('4. multi-value, muted; a value without description stays plain', eq(await shown(CF.Features), [['Gift wrap Plain brown paper', 'Plain brown paper', true], ['Insurance Up to $1,000', 'Up to $1,000', true], ['Signature', null, false]]), J(await shown(CF.Features)));
  check('5. same name in two categories: the parent field\'s (Client = Globex) wins', eq(await shown(CF.ClientOrders), [['X-1 Globex flavour of X-1', 'Globex flavour of X-1', true]]), J(await shown(CF.ClientOrders)));
  check('6. multi-value external field', eq((await shown(CF.BigList)).map(r => r[0]), ['Item 03 Third item', 'Item 07']), J(await shown(CF.BigList)));
  check('7. DisplayStyle not set: plain, as RT shows it', eq(await shown(CF.CostCenter), [['CC-100', null, false]]), J(await shown(CF.CostCenter)));
  check('8. external fields: ExternalValuesForNames with just the ticket\'s names',
    f.includes('Department names Engineering') && f.includes('Client Orders names X-1') && f.includes('Big List names Item 03, Item 07') && !f.some(x => /^Cost Center names/.test(x)), J(f));
  check('9. one lookup per field (not per value or panel)', ['Department', 'Client Orders', 'Big List'].every(n => f.filter(x => x.startsWith(n + ' names')).length === 1), J(f));

  // Edit labels are separate
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  const editDept = await page.locator(`select[name$="CustomField-${CF.Department}-Values"]`).first().evaluate(s => [...s.options].find(o => o.value === 'Engineering').textContent.trim());
  check('10. edit label still uses Format/FormatFields', editDept === '#1 Engineering', editDept);

  // Inline edit: save a new value, the panel re-renders with descriptions
  await open(view);
  const panel = page.locator(`.titlebox:has(#CF-${CF.Priority}-ShowRow)`).last();   // innermost
  await panel.locator('.inline-edit-toggle.edit').first().click(); await page.waitForTimeout(500);
  await panel.locator(`select[name*="CustomField-${CF.Priority}-Value"]`).first().evaluate(s => s.tomselect ? s.tomselect.setValue('Low') : (s.value = 'Low'));
  await panel.locator('form.inline-edit [type=submit]').first().click();
  await page.waitForTimeout(2500);
  check('11. after an inline edit the panel shows the new value with its description', eq(await shown(CF.Priority), [['Low / Can wait', 'Can wait', true]]), J(await shown(CF.Priority)));
  const problems = H.logProblems(lm);
  check('12. no JS errors' + (problems ? ', no warnings in RT\'s log' : ''), errors.length === 0 && (!problems || problems.length === 0), J([errors, problems]));

  // ------------------------------------------------------------ source without ExternalValuesForNames
  setup(CONFIG, { noForNames: true });
  await login();
  m = mark();
  await open(view);
  check('13. no ExternalValuesForNames: external fields show plain names, no lookup', eq(await shown(CF.ClientOrders), [['X-1', null, false]]) && !fetches(m).some(x => / names /.test(x)), J([await shown(CF.ClientOrders), fetches(m)]));
  check('14. ... values stored in RT still described', eq(await shown(CF.Priority), [['High (P1) / Same day & "urgent"', 'Same day & "urgent"', true]]));

  // ------------------------------------------------------------ not configured at all
  setup('# (%CFValueDescriptions not set)');
  await login();
  await open(view);
  check('15. %CFValueDescriptions not set: nothing changed on the view', (await page.locator('.cfvd-value, .cfvd-description').count()) === 0 && eq(await shown(CF.Department), [['Engineering', null, false]]));

  // ------------------------------------------------------------ screenshots (SCREENSHOTS set)
  if (process.env.SCREENSHOTS) {
    setup(CONFIG);
    await login(2);
    await open(view);
    const box = await page.evaluate(id => {
      const row = document.querySelector(`.inline-edit-display #CF-${id}-ShowRow`);
      const t = [...document.querySelectorAll('.titlebox')].filter(t => t.contains(row)).sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0];
      const r = t.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
    }, CF.Department);
    await H.screenshot(page, 'ticket-view-custom-fields', { clip: box, fullPage: true });
  }

  flag('no-fornames', false); configure(H.DEFAULT_CONFIG); H.setValues(T, ORIGINAL_VALUES);
  H.done();
  await b.close();
})().catch(e => { try { flag('no-fornames', false); configure(H.DEFAULT_CONFIG); H.setValues(T, ORIGINAL_VALUES); } catch (x) {} H.crash(e); });
