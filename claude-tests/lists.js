// Per-field %CFValueDescriptions on radio/checkbox lists (ListStyle muted /
// below / inline), the single checkbox (the checked value's description as
// its label), dropdowns, and the config rules: not set, listed field without
// Format, '*' inheritance, id over name, Enabled => 0, invalid settings.
// Needs RT_RESTART: rewrites the test config and restarts RT for each
// configuration, and puts setup.pl's default back at the end.
// Fields (setup.pl): Shipping Method (List, radio), Features (List,
// checkboxes), Priority Class (List, radio), Needs Approval (Checkbox), Quiet
// Flag (Checkbox, checked value has no description), Priority Level (dropdown).
const H = require('./helper');
const { BASE, CF: F, TICKET: T, check, J, eq, configure, DEFAULT_CONFIG: DEMO } = H;
const CF = { Ship: F.ShippingMethod, Features: F.Features, Class: F.PriorityClass, Approval: F.NeedsApproval, Quiet: F.QuietFlag, Priority: F.PriorityLevel };
const ticketCF = names => H.readValues(T, names);
H.setValues(T, { 'Shipping Method': [], 'Features': [], 'Priority Class': [], 'Needs Approval': [] });

(async () => {
  const b = await H.launch();
  let page, errors;
  async function login() {
    page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
    errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await H.login(page);
  }
  async function open(path) {
    await page.goto(BASE + path, { referer: BASE + '/' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
  }
  // Per list value: [value, label text, description span text, span is block, data-description, title]
  const list = id => page.evaluate(id => [...document.querySelectorAll(`input.form-check-input[name$="CustomField-${id}-Value"], input.form-check-input[name$="CustomField-${id}-Values"]`)]
    .filter(i => i.type !== 'hidden').map(i => {
      const l = document.querySelector(`label[for="${CSS.escape(i.id)}"]`), s = l && l.querySelector('.cfvd-description');
      return [i.value, l ? l.textContent : null, s ? s.textContent : null, s ? s.classList.contains('d-block') : null, i.dataset.description ?? null, l && l.getAttribute('title')];
    }), id);
  const box = id => page.evaluate(id => { const i = document.querySelector(`input[id$="CustomField-${id}-Values-Display"]`); const l = i && document.querySelector(`label[for="${CSS.escape(i.id)}"]`);
    return l ? [l.textContent, l.getAttribute('title'), l.children.length] : null; }, id);
  const options = id => page.evaluate(id => [...document.querySelectorAll(`select[name*="CustomField-${id}-Value"] option`)].filter(o => o.value).map(o => o.textContent.trim()), id);

  // ---------------------------------------------------------------- demo config
  configure(DEMO);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  check('1. below: description on its own line under the name', eq(await list(CF.Ship), [
    ['', '(no value)', null, null, null, null],
    ['Ground', 'Ground3-5 business days', '3-5 business days', true, '3-5 business days', '3-5 business days'],
    ['Express', 'ExpressNext business day, order by 2pm', 'Next business day, order by 2pm', true, 'Next business day, order by 2pm', 'Next business day, order by 2pm'],
    ['Pickup', 'Pickup', null, null, null, null],
    ['Freight', 'FreightPallets <over 150 lb> & oversize', 'Pallets <over 150 lb> & oversize', true, 'Pallets <over 150 lb> & oversize', 'Pallets <over 150 lb> & oversize'],
  ]), J(await list(CF.Ship)));
  check('2. markup in a description is text, not HTML', (await page.locator('over').count()) === 0);
  check('3. muted (default via \'*\'): same line, checkbox list', eq(await list(CF.Features), [
    ['Gift wrap', 'Gift wrap Plain brown paper', 'Plain brown paper', false, 'Plain brown paper', 'Plain brown paper'],
    ['Insurance', 'Insurance Up to $1,000', 'Up to $1,000', false, 'Up to $1,000', 'Up to $1,000'],
    ['Signature', 'Signature', null, null, null, null],
  ]), J(await list(CF.Features)));
  check('4. inline: plain text with the field\'s Format', eq((await list(CF.Class)).map(r => r.slice(0, 3)), [
    ['', '(no value)', null], ['P1', 'P1: Outage', null], ['P2', 'P2: Degraded', null], ['P3', 'P3: Question', null],
  ]), J(await list(CF.Class)));
  check('5. single checkbox: label is the checked value\'s description', eq(await box(CF.Approval), ['Requires manager approval', 'Requires manager approval', 0]), J(await box(CF.Approval)));
  check('6. single checkbox, checked value without description: label stays empty', eq(await box(CF.Quiet), ['', null, 0]), J(await box(CF.Quiet)));
  check('7. dropdown via \'*\': default Format "%s (%s)"', eq(await options(CF.Priority), ['Low (Can wait)', 'Normal', 'High (P1) (Same day & "urgent")', 'R&D <review> (Tom\'s queue (internal))']), J(await options(CF.Priority)));

  // Save: the names are stored, not the labels.
  await page.check(`input[name$="CustomField-${CF.Ship}-Value"][value="Express"]`);
  await page.check(`input[name$="CustomField-${CF.Features}-Values"][value="Gift wrap"]`);
  await page.check(`input[name$="CustomField-${CF.Features}-Values"][value="Insurance"]`);
  await page.check(`input[name$="CustomField-${CF.Class}-Value"][value="P2"]`);
  await page.check(`input[id$="CustomField-${CF.Approval}-Values-Display"]`);
  await page.locator('[name=SubmitTicket]:visible').last().click(); await page.waitForTimeout(2500);
  const saved = ticketCF(['Shipping Method', 'Features', 'Priority Class', 'Needs Approval']);
  const sortKeys = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
  check('8. saving stores the names', eq(sortKeys(saved), sortKeys({ 'Shipping Method': ['Express'], 'Features': ['Gift wrap', 'Insurance'], 'Priority Class': ['P2'], 'Needs Approval': ['Yes'] })), J(saved));
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  const ticked = await page.evaluate(ids => ids.map(id => [...document.querySelectorAll(`input[name*="CustomField-${id}-Value"]:checked, input[id$="CustomField-${id}-Values-Display"]:checked`)].map(i => i.value)), [CF.Ship, CF.Features, CF.Class, CF.Approval]);
  check('9. reloaded form shows the saved choices, still described', eq(ticked, [['Express'], ['Gift wrap', 'Insurance'], ['P2'], ['on']]) && (await list(CF.Ship))[2][2] === 'Next business day, order by 2pm', J(ticked));

  await open(`/Ticket/Create.html?Queue=${H.fixture.queue}`);
  check('10. Create page: lists and checkbox described', (await list(CF.Ship))[1][2] === '3-5 business days' && (await list(CF.Class))[1][1] === 'P1: Outage' && (await box(CF.Approval))[0] === 'Requires manager approval');

  // Bulk update draws CF widgets directly (/Elements/BulkCustomFields, no
  // callback), so it isn't covered -- a documented limit. Check it's untouched.
  await open('/Search/Bulk.html?Query=' + encodeURIComponent(`id = ${T}`));
  const ind = await page.evaluate(id => { const i = document.querySelector(`input[id$="CustomField-${id}-Values-Display"]`); return i && i.indeterminate; }, CF.Approval);
  check('11. Bulk update (not covered): left as RT draws it', ind === true && eq(await box(CF.Approval), ['', null, 0]) && (await list(CF.Features))[0][1] === 'Gift wrap', J([ind, await box(CF.Approval)]));

  await open(`/Ticket/Display.html?id=${T}`);
  const shown = await page.evaluate(() => document.body.innerText);
  check('12. Display page shows plain stored names (no descriptions)', /Express/.test(shown) && !/Next business day/.test(shown) && !/Requires manager approval/.test(shown));
  check('13. no JS errors (demo config)', errors.length === 0, J(errors));

  // ---------------------------------------------------------------- not set
  configure('# (not set)');
  await login();
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  const none = [await list(CF.Ship), await list(CF.Features)].flat().every(r => r[2] === null && r[4] === null && r[1] === (r[0] || '(no value)'));
  check('14. %CFValueDescriptions not set: lists unchanged', none);
  check('15. ... single checkbox label empty', eq(await box(CF.Approval), ['', null, 0]));
  check('16. ... dropdown labels are the plain names', eq(await options(CF.Priority), ['Low', 'Normal', 'High (P1)', 'R&D <review>']), J(await options(CF.Priority)));

  // ---------------------------------------------------------------- only listed fields, no '*'
  configure(`Set(%CFValueDescriptions, 'features' => {}, 'Priority Level' => {}, 'Needs Approval' => {});`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  check('17. listed without Format: dropdown uses "%s (%s)"', (await options(CF.Priority))[0] === 'Low (Can wait)', J(await options(CF.Priority)));
  check('18. listed without ListStyle: muted (name match is case-insensitive)', (await list(CF.Features))[0][1] === 'Gift wrap Plain brown paper');
  check('19. listed checkbox described', (await box(CF.Approval))[0] === 'Requires manager approval');
  check('20. fields not listed (no \'*\') are left alone', (await list(CF.Ship)).every(r => r[2] === null) && (await list(CF.Class))[1][1] === 'P1');

  // ---------------------------------------------------------------- '*' inheritance, id over name, Enabled => 0
  configure(`Set(%CFValueDescriptions,
    '*' => { Format => '%s - %s', ListStyle => 'below' },
    'Priority Level' => {},
    'Features' => { ListStyle => 'muted' },
    ${CF.Features} => { ListStyle => 'inline' },
    'Shipping Method' => { Enabled => 0 },
);`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  check('21. listed field inherits \'*\' Format', (await options(CF.Priority))[0] === 'Low - Can wait', J(await options(CF.Priority)));
  check('22. id entry wins over name entry (inline, with \'*\' Format)', (await list(CF.Features))[0][1] === 'Gift wrap - Plain brown paper', J(await list(CF.Features)));
  check('23. Enabled => 0 turns a field off under \'*\'', (await list(CF.Ship)).every(r => r[2] === null && r[4] === null));
  check('24. unlisted field gets \'*\' ListStyle (below)', (await list(CF.Class))[1][3] === true);

  // ---------------------------------------------------------------- invalid settings
  configure(`Set(%CFValueDescriptions,
    'Features' => { ListStyle => 'fancy', Bogus => 1 },
    'Priority Level' => { Format => '%s' },
    'Needs Approval' => 'yes',
);`);
  await login();
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  check('25. unknown ListStyle: default muted', (await list(CF.Features))[0][1] === 'Gift wrap Plain brown paper');
  check('26. Format with one %s: default "%s (%s)"', (await options(CF.Priority))[0] === 'Low (Can wait)');
  check('27. non-hash entry: defaults', (await box(CF.Approval))[0] === 'Requires manager approval');
  await open(`/Ticket/ModifyAll.html?id=${T}`);
  // The warnings, from the same settings code run in Perl (one process).
  const warns = H.configWarnings();
  const want = [/'Features': unknown setting 'Bogus'/, /'Features': unknown ListStyle 'fancy'/, /'Priority Level': Format '%s'/, /'Needs Approval': should be a hash/];
  check('28. each problem logged as a warning', want.every(r => warns.some(w => r.test(w) && /\[warning\]/.test(w))), J(warns));
  check('29. ... once per process', want.every(r => warns.filter(w => r.test(w)).length === 1), `${warns.length} lines`);

  // ---------------------------------------------------------------- back to setup.pl's default
  configure(DEMO);
  H.done();
  await b.close();
})().catch(e => { try { configure(DEMO); } catch (x) {} H.crash(e); });
