# RT-Extension-CFValueDescriptions

Shows each value's **description** next to its name wherever a *Select*
custom field is edited, for the fields you configure:

| Render type | What changes | Example |
|---|---|---|
| Select box, Dropdown (and the Query Builder) | The option label, `sprintf(Format, FormatFields...)`: by default name and description, or any of the value's fields | `ACME-01 (Acme Corp, primary account)` |
| List (radio buttons or checkboxes) | The description after each name, per `ListStyle`: muted on the same line, muted on its own line below, or plain text like the dropdowns | Express<br><small>Next business day, order by 2pm</small> |
| Checkbox (single yes/no) | The checked value's description becomes the checkbox's label | ☐ Requires manager approval |
| **Ticket view** (any render type; opt-in per field with `DisplayStyle`) | Each value set on the ticket, with its description: muted, below, or `sprintf(DisplayFormat, DisplayFormatFields...)`, set separately from the edit labels | Express (Next business day) |
| **Search results, dashboards** (fields with `DisplayStyle`) | The cell shows the name as RT does; hovering shows the ticket view's text as a tooltip. Exports keep the plain name. | X-1 ⟶ *X-1 (Globex flavour of X-1)* |

What is saved, searched and displayed is unchanged: the option or input
value stays the name. Works for normal and
`RT::CustomFieldValues::External` sources. Targets RT 6.0.x (built against
6.0.4). **No core template is overridden.**

## Why an extension instead of an override

In RT 6 the option label comes from the `options` method of
`/Elements/EditCustomFieldSelect`, which prints `<% $name %>` with no
callback around it. The only hook in that method,
`MassageCustomFieldValues`, hands you the values collection, but `Name` is
used for both the option's value and its label, so changing it would change
what gets saved.

So this extension:

1. Hooks `EditComponentName` in `/Elements/EditCustomField` and, for
   eligible CFs, swaps the stock `EditCustomFieldSelect` for
   `/Elements/EditCustomFieldSelectDescribed`.
2. That wrapper renders the **core component unchanged** inside a filter
   component, `/Elements/AddCFValueDescriptions`, which rewrites only the
   labels: the `<option>` text for dropdowns, the `<label>` of each radio
   button or checkbox for lists, and the empty `<label>` of a single
   checkbox (plus `title` / `data-description`).

Core upgrades to `EditCustomFieldSelect` are picked up automatically; the
filter depends only on the `<option value="…">…</option>`,
`<input value="…"> <label>…</label>` and
`<input data-checked-value="…"> <label></label>` markup.

## Behavior

- The option **value** stays the Name, so saving, searching and display are
  unchanged. Only the label in the edit dropdown changes.
- TomSelect searches the label, so typing part of a description finds the value.
- `title` gives a hover tooltip; `data-description` is copied by TomSelect
  into its option data (available to custom JS/CSS if you want it).
- Cascading fields: RT's hidden `…-Complete` select is rewritten too, so
  the filtered list keeps descriptions. Values with the same name in
  different categories keep their own descriptions (options are paired with
  values in order, falling back to a lookup by name).
- **Never causes a fetch** on the edit side. It reads only the value list RT
  already loaded to draw that field in the same request
  (`CachedCustomFieldValues`, kept in `$m->notes` as `CF-<id>-Values`). If
  that list isn't there, the markup is left untouched rather than loading
  it. (The ticket view, when turned on, never loads a whole list either; see
  *Ticket view* below.)
- Values without a description are left as-is, as are the radio list's
  "(no value)" choice and a single checkbox whose checked value has no
  description (its label stays empty).
- Lists: the description is in a `<span class="cfvd-description text-muted
  small">` (with `d-block` for `below`), so it can be restyled with CSS. It
  is text, never HTML: `<`, `&` etc. in a description are shown as typed.
- **Query Builder** (ticket, transaction and asset searches): the
  custom-field value dropdowns are labelled the same way. The query gets
  the plain name (`'CF.{Orders}' = 'A-1'`). Every configured Select CF is
  labelled here with its `Format`, including list and checkbox fields,
  since the search page always shows them as a dropdown.

## Install

```
RTPATH=/opt/rt6 perl Makefile.PL   # RTPATH defaults to /opt/rt
make install                       # DESTDIR=/stage supported
```

Then in `RT_SiteConfig.pm`:

```perl
Plugin('RT::Extension::CFValueDescriptions');
Set( %CFValueDescriptions, '*' => {} );   # every Select CF, default look
```

## Configuration: `%CFValueDescriptions`

One entry per custom field, keyed by **name** (not case-sensitive) or
**id**. **If `%CFValueDescriptions` isn't set, nothing is changed.**

```perl
Set( %CFValueDescriptions,
    # Optional: every Select CF not listed below, and defaults for those that are.
    '*'               => { Format => '%s (%s)', ListStyle => 'muted' },

    'Department'      => { Format => '%s — %s' },                     # dropdown
    'Account'         => { Format => '#%s %s (%s)',                   # more fields: "#1 ACME-01 (Acme Corp)"
                           FormatFields => [ 'rank', 'name', 'description' ] },
    'Site Code'       => { Format => '%s', FormatFields => [ 'description' ] },   # fewer: description only
    'Shipping Method' => { ListStyle => 'below', DisplayStyle => 'inline' },   # radio list; also on the ticket view
    'Priority Level'  => { DisplayStyle => 'below' },                          # ticket view: description under the name
    'Department'      => { DisplayStyle => 'inline', DisplayFormat => '%s - %s (rank %s)',   # ticket view, own fields
                           DisplayFormatFields => [ 'name', 'description', 'rank' ] },
    'Priority Class'  => { ListStyle => 'inline', Format => '%s: %s' },
    'Needs Approval'  => {},                                          # single checkbox
    42                => { ListStyle => 'inline' },   # by id: wins over a name entry
    'Internal Code'   => { Enabled => 0 },            # off, though '*' covers it
);
```

| Key | Applies to | Values | Default |
|---|---|---|---|
| `Format` | Dropdowns, the Query Builder, and lists with `ListStyle => 'inline'` | `sprintf` format, filled with the `FormatFields` in order. Use single quotes. | `'%s (%s)'` |
| `FormatFields` | Wherever `Format` applies | The value's fields that fill `Format`, in order (see below) | `['name', 'description']` |
| `ListStyle` | Radio-button and checkbox lists | `muted`: name, then the description in small muted text on the same line<br>`below`: the same, on its own line under the name<br>`inline`: plain text, using `Format` and `FormatFields` (`muted` and `below` always show name and description) | `muted` |
| `Enabled` | Any | `0` turns the field off | `1` |
| `DisplayStyle` | Ticket view | `muted`, `below`, `inline` (as for `ListStyle`, using `DisplayFormat`), or `0`: plain name | `0` |
| `DisplayFormat` | Ticket view, `DisplayStyle => 'inline'` | `sprintf` format, filled with `DisplayFormatFields` | `'%s (%s)'` |
| `DisplayFormatFields` | Ticket view, `DisplayStyle => 'inline'` | The value's fields that fill `DisplayFormat` | `['name', 'description']` |

- A key an entry leaves out comes from `'*'`, then from the default. So a
  listed field with no `Format` (and none in `'*'`) uses `'%s (%s)'` with
  name and description.
- **`FormatFields`** names any field of the value (not case-sensitive):
  - external sources: any key of the hashes `ExternalValues` returns (e.g.
    `rank`), and for RefreshExternalCF's one-category lists, of the hashes
    `ExternalValuesForCategory` returns;
  - values stored in RT: `name`, `description`, `sortorder`, `category`, `id`.

  A field the value doesn't have counts as empty (`'#%s %s'` with no rank
  gives `"# ACME-01"`). When every listed field other than `name` is empty
  the label is just the name, so values with nothing to add aren't
  changed. `Format` must take exactly as many values as `FormatFields`
  lists: set them together. If they don't match (e.g. three fields and an
  inherited `'%s (%s)'`), a warning is logged and both go back to the
  defaults. Hover text (`title`) is always the description.
- Without `'*'`, only the listed fields are changed.
- A single checkbox needs only to be listed (`{}`); `Format`,
  `FormatFields` and `ListStyle` don't apply to it.
- A setting that isn't understood (unknown key or `ListStyle`, a `Format`
  that doesn't take exactly as many values as `FormatFields` lists, a
  `FormatFields` that isn't a list of names, an entry that isn't a hash) is logged once per server process as a warning, and the default is
  used.

## Ticket view

With `DisplayStyle` set for a field, the ticket view (and other record pages
RT draws with `/Elements/ShowCustomFields`, such as assets and the inline
edit panels after saving) shows each value with its description. It uses
the `ShowComponentName` callback; RT has no display component of its own
for Select fields (a site's own `/Elements/ShowCustomFieldSelect` wins).
The view settings are independent of the edit ones: `DisplayStyle` /
`DisplayFormat` / `DisplayFormatFields` vs `ListStyle` / `Format` /
`FormatFields`, with their own defaults. A value with nothing to add is
shown as the plain name. Values are wrapped in
`<data class="cfvd-value" value="NAME" title="DESCRIPTION">` (a `<span>`
would be greyed by RT's theme in multi-value lists).

The ticket stores only names, so the description has to be looked up,
**once per field and record, never by loading an external source's whole
list**:

| Where the values live | Lookup |
|---|---|
| Stored in RT | One query for the record's names |
| External, full list already loaded in that request | That list |
| External, source has `ExternalValuesForNames` | One call with the record's names for that field |
| External, neither | None: plain names |

```perl
# In your RT::CustomFieldValues::External source class (optional):
# only the values with these names, same format as ExternalValues.
sub ExternalValuesForNames {
    my ( $self, $names ) = @_;    # arrayref of names, untrusted input
    return [ map { { name => $_->{id}, description => $_->{title}, rank => $_->{rank},
                     category => $_->{customer} } } lookup_by_ids(@$names) ];
}
```

Return any keys `DisplayFormatFields` names. Names the source doesn't
know are simply left out (shown plain). If two values share a name in
different categories, the one whose `category` is set on the record's
parent field (the field this one is "based on") wins. If the call dies or
doesn't return an array reference, a warning is logged and the names are
shown plain.

On the ticket view the panels are drawn before their inline-edit forms, so
for a field that isn't lazy the full list usually isn't loaded yet and
`ExternalValuesForNames` is called too (one small call); the edit form
then loads the list as before. With RefreshExternalCF's lazy fields, it's
the only call: opening the editor later does the usual lazy load (no
`RefreshExternalValues`, so your source's cache is used).

### Search results and dashboards

For the same fields (`DisplayStyle` set), a custom field column in search
results, saved-search widgets on dashboards and RT's other ticket/asset
lists shows the name exactly as RT does, with the ticket view's text as
an RT tooltip on hover (`<data … data-bs-toggle="tooltip">`):
the `DisplayFormat` label for `DisplayStyle => 'inline'`, `"name (description)"`
for `muted` and `below`. A value with nothing to add has no tooltip.
Sorting, filtering and **exports are unchanged**: the spreadsheet (TSV)
download gets the plain names, byte for byte as without the extension
(only cells of the HTML results table are touched).

How it hooks in: RT's column map `Once` callback wraps the `CustomField`
column's `render` (also used by `CF` and `CustomFieldView`), and the
`EachRow` callback of `/Elements/CollectionList` batches the lookups.

**Cost per results page** (default 50 rows): before the first row, one
query reads every value of each tooltip column on the page's records,
then each column's names are looked up once, as on the ticket view: one
query for values stored in RT; for an external source the list RT already
loaded in that request (the hidden inline editors usually load it), else
**one** `ExternalValuesForNames` call with the page's distinct names. Never
the whole list for a lazy field. When two values share a name in
different categories, each row's own parent field picks (one extra small
query for that row). If the batch can't run, cells look up their names
themselves, still at most once per name per request. Each dashboard widget
is its own table, so the same bound applies per widget.

## Compatibility with RT-Extension-RefreshExternalCF

This module is compatible with RT-Extension-RefreshExternalCF 6.0.0 or later.

RefreshExternalCF takes over this extension's dropdown wrapper for the
fields it handles and wraps its own widgets in this extension's filter.

**All labelling stays here**: RefreshExternalCF only draws plain names,
and without this extension it shows exactly what stock RT shows.


| RefreshExternalCF field state | Labels |
|---|---|
| Normal, and lazy fields once fully loaded (incl. after refreshes) | This filter, as everywhere else |
| Lazy, one category (`ExternalValuesForCategory`) | This filter, given the values that call returned (its `Values` argument, below), since the field's full list isn't loaded |
| Query Builder (any state, after loading) | This filter; values in RefreshExternalCF's "Not in …" group (stored, no longer in the source) aren't in the list and show the name only |
| Lazy placeholder | **Plain names** until the field loads: RT stores only the name on the ticket, and finding the description would mean the fetch lazy loading avoids |

Include `description` in the hashes your `ExternalValuesForCategory`
returns for one-category lists to be described, and any other keys
`FormatFields` names.

### The filter

```
<&| /Elements/AddCFValueDescriptions, CustomField => $cf,
    RenderType => 'Dropdown',   # optional; default: the field's own
    Values     => \@values,     # optional; see below
&>
  ... markup with <option>s, or a radio/checkbox list, or a single checkbox ...
</&>
```

By default it labels from the field's value list RT already loaded in the
request, and leaves the markup alone if there is none. `Values` gives it
the values the markup was drawn from instead: an arrayref of hashes as an
external source returns them (`{ name, description, ... }`) or of
`RT::CustomFieldValue` objects. It never fetches values itself.

## Limits

- Bulk update (`/Search/Bulk.html`) draws its CF widgets directly
  (`/Elements/BulkCustomFields`, which has no callback), so its fields keep
  the plain names.
- Ticket view: only RT's custom field panels (`/Elements/ShowCustomFields`)
  and, as tooltips, results tables. The ticket history ("Department
  Engineering added") shows the plain name.
- RT's simple asset search form (`/Asset/Search/`) and the user admin
  search draw their CF dropdowns directly and are not covered (the asset
  Query Builder is).
- Dropdown labels are plain text: they can't be styled as a second line
  without custom TomSelect rendering in JS. (List labels can: see
  `ListStyle`.)

# AI

This extension was coded with assistance from Claude & manually reviewed.

## Tests

`claude-tests/` has Playwright tests that run against a live RT 6 with only
this extension installed, using their own fixture and test data source
(`setup.pl`): dropdown labels, lists and checkboxes, the configuration
rules, `FormatFields`, the ticket view and search results. See
`claude-tests/README.md` for how to run them.
