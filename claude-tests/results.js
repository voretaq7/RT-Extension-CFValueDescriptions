// Search results and dashboards: a custom field column shows the plain name
// with the ticket view's text as its tooltip (fields with DisplayStyle set).
// The tooltips, the same name in two categories per row, values the source
// no longer has, multi-value cells, fields without DisplayStyle, the cost (at
// most one lookup per column per page), the TSV export (byte for byte as
// without descriptions), a dashboard widget, RT's tooltip on hover.
// Uses setup.pl's results tickets, saved search and dashboard. Needs
// RT_RESTART; puts setup.pl's default config back at the end.
const H = require('./helper');
const { BASE, fixture: setup, check, J, eq, rtCoreHistoryRace, configure, mark, fetchesSince: fetches } = H;

const src = H.readSrc();
Object.assign(src, {
  'Department': [{ name: 'Engineering', description: 'R&D <core> team', rank: 1 }, { name: 'Finance', description: 'Accounts & payroll', rank: 2 }, { name: 'Sales', description: 'Field sales', rank: 3 }, { name: 'Legal' }],
  'Client': ['Acme', 'Globex', 'Initech'],
  'Client Orders': [{ name: 'A-1001', description: 'Acme one', category: 'Acme' }, { name: 'X-1', description: 'Acme flavour of X-1', category: 'Acme' },
                    { name: 'G-2001', description: 'Globex one', category: 'Globex' }, { name: 'X-1', description: 'Globex flavour of X-1', category: 'Globex' }],
});
H.writeSrc(src);

const CONFIG = `Set(%CFValueDescriptions,
    '*' => {},
    'Department'     => { Format => '#%s %s', FormatFields => [ 'rank', 'name' ],
                          DisplayStyle => 'inline', DisplayFormat => '%s - %s (rank %s)', DisplayFormatFields => [ 'name', 'description', 'rank' ] },
    'Priority Level' => { DisplayStyle => 'below' },
    'Features'       => { DisplayStyle => 'muted' },
    'Client Orders'  => { DisplayStyle => 'muted' },
);`;
const RESULTS = '/Search/Results.html?' + new URLSearchParams({ Query: setup.query, Format: setup.format, OrderBy: 'id', Order: 'ASC' });
const TSV = '/Search/Results.tsv?' + new URLSearchParams({ Query: setup.query, Format: setup.format, OrderBy: 'id', Order: 'ASC' });

(async () => {
  const b = await H.launch();
  let page, errors;
  const login = async (scale = 1) => {
    page = await (await b.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: scale })).newPage(); errors = [];
    page.on('pageerror', e => { if (!rtCoreHistoryRace(e)) errors.push(e.message); });
    await H.login(page);
  };
  const open = async path => { await page.goto(BASE + path, { referer: BASE + '/' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(800); };
  // Per row: { column title: [[text, tooltip], ...] } for the CF columns
  const table = (root = 'body') => page.evaluate(root => {
    const t = document.querySelector(`${root} table.collection-as-table`); if (!t) return null;
    const heads = [...t.querySelectorAll('thead th')].map(th => th.innerText.trim());
    return [...t.querySelectorAll('tbody tr')].filter(tr => tr.querySelector('td')).map(tr => Object.fromEntries([...tr.querySelectorAll(':scope > td')].map((td, i) => {
      const val = td.querySelector('.current-value') || td;
      const items = val.querySelectorAll('li').length ? [...val.querySelectorAll('li')] : [val];
      return [heads[i], items.map(e => { const d = e.querySelector('data.cfvd-value');
        return [e.innerText.trim(), d ? (d.getAttribute('data-bs-original-title') || d.getAttribute('title')) : null]; })];
    })));
  }, root);

  // ------------------------------------------------------------ results page
  configure(CONFIG);
  await login();
  let m = mark(), lm = H.logMark();
  await open(RESULTS);
  const rows = await table();
  const col = (r, c) => rows[r][c];
  check('1. Department (inline, own DisplayFormat): name in the cell, view text as tooltip', eq(col(0, 'Department'), [['Engineering', 'Engineering - R&D <core> team (rank 1)']]) && eq(col(3, 'Department'), [['Legal', null]]), J(rows.map(r => r.Department)));
  check('2. same name in two categories: each row\'s own parent (Client) picks', eq(col(0, 'Client Orders'), [['X-1', 'X-1 (Acme flavour of X-1)']]) && eq(col(1, 'Client Orders'), [['X-1', 'X-1 (Globex flavour of X-1)']]), J(rows.map(r => r['Client Orders'])));
  check('3. a value the source no longer has: plain, no tooltip', eq(col(4, 'Client Orders'), [['Gone-9', null]]), J(col(4, 'Client Orders')));
  check('4. stored in RT (below): "name (description)" tooltip; no description, no tooltip', eq(col(0, 'Priority Level'), [['High (P1)', 'High (P1) (Same day & "urgent")']]) && eq(col(2, 'Priority Level'), [['Normal', null]]), J(rows.map(r => r['Priority Level'])));
  check('5. multi-value cell: a tooltip per value', eq(col(0, 'Features'), [['Gift wrap', 'Gift wrap (Plain brown paper)'], ['Insurance', 'Insurance (Up to $1,000)']]), J(col(0, 'Features')));
  check('6. fields without DisplayStyle: unchanged', rows.every(r => [...(r['Client'] || []), ...(r['Cost Center'] || [])].every(x => x[1] === null)), J(rows.map(r => [r.Client, r['Cost Center']])));
  const f = fetches(m);
  const forNames = f.filter(x => / names /.test(x));
  check('7. cost: at most one ExternalValuesForNames call per column per page, with the page\'s names', eq(forNames.sort(), ['Client Orders names A-1001, G-2001, Gone-9, X-1', 'Department names Engineering, Finance, Legal, Sales']), J(f));
  const problems = H.logProblems(lm);
  check('8. no JS errors' + (problems ? ', no warnings in RT\'s log' : ''), errors.length === 0 && (!problems || problems.length === 0), J([errors, problems]));

  // Hover a value: RT's tooltip
  await login(2);
  await open(RESULTS);
  const tip = page.locator('table.collection-as-table data.cfvd-value', { hasText: 'X-1' }).nth(1);
  await tip.hover(); await page.waitForTimeout(600);
  const shownTip = await page.locator('.tooltip.show .tooltip-inner').first().innerText().catch(() => null);
  check('9. hovering shows RT\'s tooltip with the text', shownTip === 'X-1 (Globex flavour of X-1)', shownTip);
  const tbl = await page.locator('table.collection-as-table').first().boundingBox();
  await H.screenshot(page, 'search-results-tooltip', { clip: { x: tbl.x - 10, y: tbl.y - 60, width: tbl.width + 20, height: tbl.height + 80 } });

  // ------------------------------------------------------------ TSV export
  const tsvWith = await (await page.request.get(BASE + TSV, { headers: { Referer: BASE + '/' } })).text();
  check('10. TSV has plain names only', /\tEngineering\t/.test(tsvWith) && !/cfvd|<data|R&D <core>|title=/.test(tsvWith), tsvWith.split('\n').slice(0, 3).join(' | '));

  // ------------------------------------------------------------ dashboard
  await page.setViewportSize({ width: 1500, height: 900 });
  await open(`/Dashboards/${setup.dashboard}/${encodeURIComponent('CFValueDescriptions results')}`);
  await page.waitForSelector('table.collection-as-table', { timeout: 20000 });
  await page.waitForTimeout(800);
  const drows = await table();
  check('11. dashboard (saved search widget): same tooltips', drows && eq(drows[0]['Department'], [['Engineering', 'Engineering - R&D <core> team (rank 1)']]) && eq(drows[1]['Client Orders'], [['X-1', 'X-1 (Globex flavour of X-1)']]), J(drows && drows.slice(0, 2)));
  const dtip = page.locator('table.collection-as-table data.cfvd-value', { hasText: 'Engineering' }).first();
  await dtip.hover(); await page.waitForTimeout(600);
  const widget = await page.locator('.titlebox:has(table.collection-as-table)').last().boundingBox();
  await H.screenshot(page, 'dashboard-tooltip', { clip: { x: widget.x - 10, y: widget.y - 10, width: widget.width + 20, height: widget.height + 20 } });

  // ------------------------------------------------------------ without the extension's settings: TSV identical
  configure('# (not set)');
  await login();
  const tsvWithout = await (await page.request.get(BASE + TSV, { headers: { Referer: BASE + '/' } })).text();
  check('12. TSV byte for byte as without descriptions', tsvWith === tsvWithout, tsvWith.length + ' vs ' + tsvWithout.length);
  await open(RESULTS);
  check('13. %CFValueDescriptions not set: results unchanged (no tooltips)', (await page.locator('data.cfvd-value').count()) === 0);

  configure(H.DEFAULT_CONFIG);
  H.done();
  await b.close();
})().catch(e => { try { configure(H.DEFAULT_CONFIG); } catch (x) {} H.crash(e); });
