# claude-tests

Browser tests (Playwright) for RT-Extension-CFValueDescriptions, run against
a live RT 6 with **only this extension** installed. They use a test data
source and their own fixture, not your data.

**Use a test RT, not production.** `setup.pl` installs a test data source,
writes a config file, and creates (or takes over, by name) custom fields on
the General queue, tickets, a saved search and a dashboard.

## Requirements

- RT 6.0 with RT-Extension-CFValueDescriptions installed (`make install`).
  Don't also set `%CFValueDescriptions` in `RT_SiteConfig.pm`: the suites
  write their own variations to the config file `setup.pl` creates.
- Node.js with Playwright: `npm install playwright` (here or globally, then
  `NODE_PATH=$(npm root -g)`), and a Chromium (`npx playwright install
  chromium`) or set `CHROME` to a Chrome/Chromium binary.
- Perl with RT's libraries (`setup.pl` and the tests call RT through `perl`
  as the user running them, which must be able to read RT's config and
  database, and write to `$RTPATH/var` and `$RTPATH/etc/RT_SiteConfig.d`).

## Running

```
export RTPATH=/opt/rt6 RT_URL=http://localhost:8080 RT_RESTART='systemctl restart rt'
bash claude-tests/run-all.sh
```

`run-all.sh` runs `setup.pl`, restarts RT, then every suite, one summary line
each. Most suites change `%CFValueDescriptions` and restart RT, so
`RT_RESTART` is required.

| Variable | Default | |
|---|---|---|
| `RTPATH` | `/opt/rt` | RT's install directory |
| `RT_URL` | `http://localhost:8080` | RT's address |
| `RT_USER`, `RT_PASSWORD` | `root`, `password` | a SuperUser login |
| `RT_RESTART` | (none) | a command that restarts RT (required) |
| `RT_LOG` | (none) | RT's log file; when set, `display.js` and `results.js` also check that pages log no warnings |
| `CHROME` | Playwright's Chromium | browser binary |
| `SCREENSHOTS` | (none) | a directory to save screenshots in |

## What `setup.pl` sets up

- A test data source, `RT::CustomFieldValues::CFValueDescriptionsTest`,
  copied to `$RTPATH/local/lib`. Its data is the JSON file
  `$RTPATH/var/cf-value-descriptions-tests/values.json`; it has
  `ExternalValuesForNames`, and logs every real fetch to `calls.log` in that
  directory, which the tests read. Switch files there: `fail` (the source
  dies) and `no-fornames` (it pretends not to have `ExternalValuesForNames`).
- `$RTPATH/etc/RT_SiteConfig.d/CFValueDescriptions-tests.pm`: `Plugin()`, the
  source, and a default `%CFValueDescriptions`.
- Custom fields on the General queue: from the test source, Department, Cost
  Center, Customer → Orders, Client → Client Orders, Big List; stored in RT,
  Priority Level (dropdown), Shipping Method, Features, Priority Class
  (radio/checkbox lists), Needs Approval and Quiet Flag (single checkboxes).
- A test ticket; five "CFValueDescriptions results" tickets, a saved search
  showing their fields, and a dashboard with it; `fixture.json` with the ids.

## Suites

| Suite | Checks |
|---|---|
| `labels.js` | dropdown labels: values stored in RT, escaping, RT's cascade with the same name in two categories, typing a description, saving |
| `lists.js` | radio/checkbox lists in each `ListStyle`, the single checkbox, saving, the config rules (not set, `'*'`, id over name, `Enabled => 0`, invalid settings) |
| `fields.js` | `FormatFields`: extra source keys, fewer fields, `sortorder`, RT's cascade, the Query Builder, defaults, mismatched settings |
| `display.js` | the ticket view: each `DisplayStyle`, its own format, `ExternalValuesForNames` with only the ticket's names, a source without it, inline edit |
| `results.js` | search results and a dashboard: tooltips, one lookup per column per page, TSV export unchanged |

Tests that need other extensions (e.g. RT-Extension-RefreshExternalCF's
lazy fields and its widgets) are kept outside this repository.
