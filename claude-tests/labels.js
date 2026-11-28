// Dropdown labels: values stored in RT (escaping), a field without
// descriptions, RT's own cascade with the same name in two categories,
// typing part of a description, and saving the plain name. Uses the default
// %CFValueDescriptions from setup.pl ('*' => {}).
const H = require('./helper');
const { BASE, CF: F, TICKET, check, eq, J, rtCoreHistoryRace } = H;
const CF = { CostCenter: F.CostCenter, Customer: F.Customer, Orders: F.Orders, Priority: F.PriorityLevel };

const d = (name, description, category) => Object.assign({ name }, description ? { description } : {}, category ? { category } : {});
const src = H.readSrc();
Object.assign(src, {
  'Cost Center': ['CC-100', 'CC-200'],
  'Customer': ['Acme', 'Globex'],
  // "X-1" exists for both customers, with different descriptions
  'Orders': [d('A-1', 'Acme first', 'Acme'), d('X-1', 'Acme flavour of X-1', 'Acme'), d('G-1', null, 'Globex'), d('X-1', 'Globex flavour of X-1', 'Globex')],
});
H.writeSrc(src);
H.clearCaches();
const ticketCF = names => H.readValues(TICKET, names);

(async () => {
  const b = await H.launch();
  const page = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
  const errors = [];
  page.on('pageerror', e => { if (!rtCoreHistoryRace(e)) errors.push(e.message); });
  page.on('console', x => { if (x.type() === 'error' && !/404|Failed to load resource|Response Status Error/.test(x.text())) errors.push(x.text()); });
  await H.login(page);

  const sel = id => `select[name$="CustomField-${id}-Values"]`;
  const options = id => page.locator(sel(id)).first().evaluate(s => [...s.options].filter(o => o.value).map(o => ({ value: o.value, text: o.textContent.trim(), title: o.getAttribute('title') })));
  const pickByLabel = async (id, text) => {
    const control = page.locator(sel(id)).first().locator('xpath=following-sibling::div[contains(@class,"ts-wrapper")][1]//div[contains(@class,"ts-control")]');
    await control.click(); await page.locator('.ts-dropdown:visible .option', { hasText: text }).first().click(); await page.waitForTimeout(250);
  };
  await page.goto(BASE + `/Ticket/ModifyAll.html?id=${TICKET}`, { referer: BASE + '/' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);

  // --- internal values, escaping -------------------------------------------
  const pr = await options(CF.Priority);
  check('1. Internal (RT-stored) field: all four values', pr.length === 4, J(pr));
  check('1. Values are the exact names, including & < > ( ) " \' characters',
    eq(pr.map(o => o.value), ['Low', 'Normal', 'High (P1)', 'R&D <review>']), J(pr.map(o => o.value)));
  check('1. Labels: "name (description)", plain when no description, special characters intact',
    eq(pr.map(o => o.text), ['Low (Can wait)', 'Normal', 'High (P1) (Same day & "urgent")', 'R&D <review> (Tom\'s queue (internal))']), J(pr.map(o => o.text)));
  check('1. title / data-description carry the description', pr[3].title === "Tom's queue (internal)" && pr[1].title === null, J(pr.map(o => o.title)));
  const markup = await page.locator(sel(CF.Priority)).first().evaluate(s => s.innerHTML);
  check('1. No raw markup injected (the < in a name/description stays text)', !/<review>|<core>/.test(markup.replace(/&lt;review&gt;/g, '')), '');

  // --- no descriptions: untouched ---------------------------------------------
  const cc = await options(CF.CostCenter);
  check('2. Field without descriptions: labels are just the names', eq(cc.map(o => o.text), cc.map(o => o.value)) && cc.every(o => o.title === null), J(cc));

  // --- RT's own cascade, same name in two categories -----------------------------
  await pickByLabel(CF.Customer, 'Acme');
  let ord = await options(CF.Orders);
  check('3. Cascade (Customer=Acme): Acme orders described, X-1 has the Acme description',
    eq(ord.map(o => o.text).sort(), ['A-1 (Acme first)', 'X-1 (Acme flavour of X-1)']), J(ord));
  await pickByLabel(CF.Customer, 'Globex');
  ord = await options(CF.Orders);
  check('3. Cascade (Customer=Globex): X-1 now carries the Globex description; G-1 plain',
    eq(ord.map(o => o.text).sort(), ['G-1', 'X-1 (Globex flavour of X-1)']), J(ord));
  const complete = await page.locator(`select[name$="CustomField-${CF.Orders}-Values-Complete"]`).first().evaluate(s => [...s.options].filter(o => o.value).map(o => o.textContent.trim()));
  check('3. RT\'s hidden full list (-Complete) is described too', complete.includes('X-1 (Acme flavour of X-1)') && complete.includes('X-1 (Globex flavour of X-1)'), J(complete));

  // --- search by description, then save -------------------------------------
  const control = page.locator(sel(CF.Priority)).first().locator('xpath=following-sibling::div[contains(@class,"ts-wrapper")][1]//div[contains(@class,"ts-control")]');
  await control.click(); await page.waitForTimeout(200);
  const dropdownHasSearch = await page.locator('.ts-dropdown:visible .dropdown-input').count();
  if (dropdownHasSearch) { await page.keyboard.type('queue'); await page.waitForTimeout(300); }
  const found = await page.locator('.ts-dropdown:visible .option').allTextContents();
  await H.screenshot(page, 'labels-internal-dropdown', { clip: await control.boundingBox().then(x => ({ x: x.x - 6, y: x.y - 30, width: x.width + 12, height: 200 })) });
  check('4. Dropdown shows described labels' + (dropdownHasSearch ? ' and typing part of a description finds the value' : ''),
    dropdownHasSearch ? eq(found, ['R&D <review> (Tom\'s queue (internal))']) : found.includes('R&D <review> (Tom\'s queue (internal))'), J(found));
  await page.locator('.ts-dropdown:visible .option', { hasText: "Tom's queue" }).first().click(); await page.waitForTimeout(250);
  await pickByLabel(CF.Orders, 'Globex flavour');
  await page.locator('[name=SubmitTicket]:visible').last().click(); await page.waitForTimeout(2500);
  const saved = ticketCF(['Priority Level', 'Customer', 'Orders']);
  check('5. Saved values are the plain names', eq(saved['Priority Level'], ['R&D <review>']) && eq(saved['Customer'], ['Globex']) && eq(saved['Orders'], ['X-1']), J(saved));

  await page.goto(BASE + `/Ticket/ModifyAll.html?id=${TICKET}`, { referer: BASE + '/' }); await page.waitForLoadState('networkidle');
  const reselected = await page.locator(sel(CF.Priority)).first().evaluate(s => [...s.options].filter(o => o.selected).map(o => o.textContent.trim()));
  check('5. Reloaded form shows the saved value selected, described', eq(reselected, ['R&D <review> (Tom\'s queue (internal))']), J(reselected));

  check('No JS errors', errors.length === 0, errors.join(' | '));
  H.done();
  await b.close();
})().catch(H.crash);
