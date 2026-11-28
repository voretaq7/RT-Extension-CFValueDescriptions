// Shared setup for RT-Extension-CFValueDescriptions' claude-tests.
//
// Environment (all optional except RT_RESTART for the suites that change
// the configuration):
//   RT_URL        RT's address                   default http://localhost:8080
//   RTPATH        RT's install directory         default /opt/rt
//   RT_USER / RT_PASSWORD                        default root / password
//   CHROME        browser executable for Playwright (default: Playwright's own Chromium)
//   RT_RESTART    shell command that restarts RT
//   RT_LOG        RT's log file: when set, the suites also check that pages log no warnings
//   SCREENSHOTS   directory for screenshots      default: none taken
//
// The fixture (fields, tickets, test source, saved search, dashboard) comes
// from setup.pl; run it, and restart RT, before the tests.
const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = (process.env.RT_URL || 'http://localhost:8080').replace(/\/+$/, '');
const RTPATH = (process.env.RTPATH || '/opt/rt').replace(/\/+$/, '');
const DIR = `${RTPATH}/var/cf-value-descriptions-tests`;
if (!fs.existsSync(`${DIR}/fixture.json`)) {
  console.log(`CRASH no fixture in ${DIR}: run  RTPATH=${RTPATH} perl ${path.join(__dirname, 'setup.pl')}  and restart RT first`);
  process.exit(1);
}
const fixture = JSON.parse(fs.readFileSync(`${DIR}/fixture.json`, 'utf8'));
// Custom field ids by name without spaces: CF.Department, CF.PriorityLevel, ...
const CF = Object.fromEntries(Object.entries(fixture.cf).map(([name, id]) => [name.replace(/\s+/g, ''), id]));
const TICKET = fixture.ticket;

// ---- checks -------------------------------------------------------------
let fails = 0;
const check = (label, cond, detail) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail !== undefined ? '  ' + detail : ''}`); if (!cond) fails++; };
const J = JSON.stringify;
const eq = (a, b) => J(a) === J(b);
const done = () => { console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exitCode = fails ? 1 : 0; };
const crash = e => { console.log('CRASH', (e && e.message || String(e)).split('\n').slice(0, 8).join('\n')); process.exit(1); };
const rtCoreHistoryRace = e => /Cannot read properties of null \(reading 'querySelectorAll'\)/.test(e.message) && !/squished|\.js:/.test(e.stack || '');

// ---- test source -------------------------------------------------------------
const readSrc = () => JSON.parse(fs.readFileSync(`${DIR}/values.json`, 'utf8'));
const writeSrc = data => fs.writeFileSync(`${DIR}/values.json`, JSON.stringify(data, null, 1));
const clearCaches = () => fs.readdirSync(DIR).filter(f => /^cache-cf-/.test(f)).forEach(f => fs.unlinkSync(`${DIR}/${f}`));
// Switches: 'fail' (the source dies), 'no-fornames' (no ExternalValuesForNames).
const flag = (name, on) => { const f = `${DIR}/${name}`; if (on) fs.writeFileSync(f, ''); else if (fs.existsSync(f)) fs.unlinkSync(f); };
const CALLS = `${DIR}/calls.log`;
const mark = () => fs.existsSync(CALLS) ? fs.statSync(CALLS).size : 0;
// "Department" (whole list), "Department names Engineering, Finance" (ExternalValuesForNames)
const fetchesSince = m => (fs.existsSync(CALLS) ? fs.readFileSync(CALLS, 'utf8').slice(m).split('\n') : [])
  .filter(l => /^fetched /.test(l)).map(l => l.replace(/.*values for CF /, '').replace(/ from the source.*/, ''));

// ---- RT's log (optional) ---------------------------------------------------------
const logMark = () => process.env.RT_LOG && fs.existsSync(process.env.RT_LOG) ? fs.statSync(process.env.RT_LOG).size : null;
// Warnings and errors logged since logMark(); null when RT_LOG isn't set.
const logProblems = (from, re = /CFValueDescriptions|Mason|ColumnMap|ShowCustomField/) => from === null ? null
  : fs.readFileSync(process.env.RT_LOG, 'utf8').slice(from).split('\n').filter(l => /\[(warning|error|critical)\]/.test(l) && re.test(l));

// ---- RT from Perl ----------------------------------------------------------
const perl = (code, env = {}) => execSync(`perl -e 'use lib "${RTPATH}/local/lib","${RTPATH}/lib"; use RT; RT::LoadConfig(); RT::Init(); ${code}' 2>/dev/null`,
  { env: Object.assign({}, process.env, env) }).toString();
// Set a ticket's values for these fields (replacing what's there).
const setValues = (ticket, vals) => perl(`my $t=RT::Ticket->new(RT->SystemUser); $t->Load(${ticket}); my %w = %{ JSON::decode_json($ENV{CFVD_VALUES}) };
  for my $f (keys %w) { my $c=$t->CustomFieldValues($f); while (my $v=$c->Next) { $t->DeleteCustomFieldValue(Field=>$f, Value=>$v->Content) }
    $t->AddCustomFieldValue(Field=>$f, Value=>$_) for @{ $w{$f} } }`, { CFVD_VALUES: JSON.stringify(vals) });
const readValues = (ticket, names) => JSON.parse(perl(`my $t=RT::Ticket->new(RT->SystemUser); $t->Load(${ticket}); print JSON::encode_json({ map { my $n=$_; ($n => [ sort map { $_->Content } @{ $t->CustomFieldValues($n)->ItemsArrayRef } ]) } (${names.map(n => `"${n}"`).join(',')}) });`));
// The extension's warnings about %CFValueDescriptions, from looking up every
// test field's settings in Perl (the same code RT runs).
const configWarnings = () => {
  const ids = Object.values(fixture.cf).join(',');
  const r = spawnSync('perl', ['-e', `use lib "${RTPATH}/local/lib","${RTPATH}/lib"; use RT; RT::LoadConfig();
    RT->Config->Set(LogToSTDERR => 'warning'); RT->Config->Set(LogToFile => undef); RT->Config->Set(LogToSyslog => undef);
    RT::Init(); for my $id (${ids}) { my $cf = RT::CustomField->new(RT->SystemUser); $cf->Load($id); RT::Extension::CFValueDescriptions->Settings($cf) }`]);
  return r.stderr.toString().split('\n').filter(l => /CFValueDescriptions:/.test(l));
};

// ---- configuration ---------------------------------------------------------------
// Rewrite the test config file with this %CFValueDescriptions block (or '' for
// none) and restart RT.
const configure = block => {
  fs.writeFileSync(fixture.config, `# Written by RT-Extension-CFValueDescriptions claude-tests (test RT only).\n` +
    `Plugin('RT::Extension::CFValueDescriptions');\nSet(@CustomFieldValuesSources, '${fixture.source}');\n${block}\n1;\n`);
  clearCaches();
  restart();
};
const DEFAULT_CONFIG = fixture.default_config;
const restart = () => {
  if (!process.env.RT_RESTART) throw new Error('set RT_RESTART to a command that restarts RT');
  execSync(process.env.RT_RESTART, { stdio: 'inherit' });
};

// ---- browser ----------------------------------------------------------------
const launch = () => chromium.launch(Object.assign({ args: ['--no-sandbox'] }, process.env.CHROME ? { executablePath: process.env.CHROME } : {}));
const login = async page => {
  await page.goto(BASE + '/'); await page.fill('input[name=user]', process.env.RT_USER || 'root'); await page.fill('input[name=pass]', process.env.RT_PASSWORD || 'password');
  await page.click('button[type=submit], input[type=submit]'); await page.waitForLoadState('networkidle');
};
const SHOTS = process.env.SCREENSHOTS || '';
const screenshot = async (page, name, opts) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot(Object.assign({ path: path.join(SHOTS, name + '.png') }, opts || {}));
};

module.exports = { BASE, RTPATH, DIR, fixture, CF, TICKET, check, J, eq, done, crash, rtCoreHistoryRace,
  readSrc, writeSrc, clearCaches, flag, mark, fetchesSince, logMark, logProblems,
  perl, setValues, readValues, configWarnings, configure, DEFAULT_CONFIG, restart, launch, login, screenshot };
