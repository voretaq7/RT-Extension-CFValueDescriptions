package RT::Extension::CFValueDescriptions;

use strict;
use warnings;
use Scalar::Util ();

our $VERSION = '6.0.0';

=head1 NAME

RT::Extension::CFValueDescriptions - Show each value's description next
to its name when editing Select custom fields, still saving the name

=head1 DESCRIPTION

For the I<Select> custom fields you list in C<%CFValueDescriptions>, each
value's description is shown next to its name wherever the field is
edited:

=over

=item * Dropdowns ("Select box", "Dropdown") and the Query Builder: the
option's label becomes C<name (description)> (per-field C<Format>).

=item * Radio-button and checkbox lists ("List"): the description after
the name in muted text, on the same line or below it, or as plain text
like the dropdowns (per-field C<ListStyle>).

=item * A single checkbox ("Checkbox"): the description of the checked
value becomes the checkbox's label.

=back

What is saved, searched and displayed is unchanged: the option or input
I<value> stays the name. Works for values stored in RT and for
L<RT::CustomFieldValues::External> sources.

No core template is overridden: the stock F</Elements/EditCustomFieldSelect>
is rendered unchanged inside a filter component that rewrites only the
labels (and adds C<title> / C<data-description>).

The filter B<never causes values to be fetched>. It only reads the value
list RT already loaded to draw that same field in the same request
(C<CachedCustomFieldValues>); if that list isn't there, it leaves the
markup untouched.

=head1 INSTALLATION

    RTPATH=/opt/rt6 perl Makefile.PL     # RTPATH defaults to /opt/rt
    make
    make install

Then in F<RT_SiteConfig.pm>:

    Plugin('RT::Extension::CFValueDescriptions');
    Set( %CFValueDescriptions, '*' => {} );   # or list fields; see below

Clear the Mason cache (C<rm -rf /opt/rt6/var/mason_data/obj>) and restart
the web server.

=head1 CONFIGURATION

=head2 C<%CFValueDescriptions>

Which custom fields get descriptions, and how each one shows them. Keyed by
custom field name (not case-sensitive) or id; an id entry wins over a name
entry. The optional C<'*'> entry covers every Select field not listed and
supplies defaults for the listed ones. B<If C<%CFValueDescriptions> isn't
set, nothing is changed.>

    Set( %CFValueDescriptions,
        '*'               => { Format => '%s (%s)', ListStyle => 'muted' },
        'Department'      => { Format => '%s - %s' },
        'Account'         => { Format => '#%s %s (%s)', FormatFields => [ 'rank', 'name', 'description' ] },
        'Site Code'       => { Format => '%s', FormatFields => [ 'description' ] },
        'Shipping Method' => { ListStyle => 'below' },
        'Priority Class'  => { ListStyle => 'inline', Format => '%s: %s' },
        'Needs Approval'  => {},
        42                => { ListStyle => 'inline' },
        'Internal Code'   => { Enabled => 0 },
        'Department'      => { DisplayStyle => 'inline', DisplayFormat => '%s - %s (rank %s)',
                               DisplayFormatFields => [ 'name', 'description', 'rank' ] },
        'Priority Level'  => { DisplayStyle => 'below' },
    );

Each entry is a hash with any of these keys. A key the entry leaves out
comes from C<'*'>, then from the default.

=over

=item C<Format>

Dropdowns ("Select box", "Dropdown", and every Select field in the Query
Builder) and lists with C<< ListStyle => 'inline' >>: the label,
C<sprintf(Format, FormatFields...)>. Default C<'%s (%s)'>, the format RT's
own autocomplete fields use. It must take exactly as many values as
C<FormatFields> lists. Write it in single quotes, so Perl leaves the C<%>
and C<$> alone.

=item C<FormatFields>

The value's fields that fill C<Format>, in order. Default
C<['name', 'description']>. Any field of the value can be used (names are
not case-sensitive): for an L<RT::CustomFieldValues::External> source,
any key of the hashes C<ExternalValues> returns (e.g. C<rank>); for values
stored in RT, C<name>, C<description>, C<sortorder>, C<category> and
C<id>. A field the value doesn't have counts as empty.

A value keeps its plain name as the label when every listed field other
than C<name> is empty, so values with nothing to add aren't changed.

=item C<ListStyle>

Radio-button and checkbox lists ("List" render type):

=over

=item C<muted> (default)

The name, then the description in small muted text on the same line.

=item C<below>

The same, with the description on its own line under the name.

=item C<inline>

Plain text, C<sprintf(Format, FormatFields...)>, like the dropdowns.

=back

C<muted> and C<below> always show the name and the description;
C<Format> and C<FormatFields> apply to C<inline>.

=item C<Enabled>

C<0> turns the field off (e.g. one that C<'*'> would otherwise cover).
Default C<1>.

=item C<DisplayStyle>

The ticket view (and other record pages drawn with RT's
F</Elements/ShowCustomFields>, e.g. assets): how each value set on the
record is shown. C<muted> (the name, then the description in small muted
text), C<below> (the description on its own line) or C<inline> (plain
text, C<sprintf(DisplayFormat, DisplayFormatFields...)>). Default C<0>:
the plain name, as RT shows it. Independent of the edit settings.

=item C<DisplayStyle> in search results

For the same fields, a custom field column in search results, dashboard
widgets and RT's other ticket/asset lists shows the plain name with the
ticket view's text (L</DisplayText>) as an RT tooltip. Exports (TSV) keep
the plain names. Lookups are batched: at most one per column per page
(see the README).

=item C<DisplayFormat>, C<DisplayFormatFields>

Like C<Format> and C<FormatFields>, for C<< DisplayStyle => 'inline' >>.
Defaults C<'%s (%s)'> and C<['name', 'description']>, whatever the edit
C<Format> is.

=back

On the view, values stored in RT are looked up by name (one query per
field). For an external source the field's whole list is B<never> loaded:
the list is used if RT already loaded it in that request, else the
source's C<ExternalValuesForNames> (below) is called with the record's
names, else the names are shown plain. If two values share a name (in
different categories), the one in the category set on the record's parent
field wins.

    # In your RT::CustomFieldValues::External source class: only the values
    # with these names, same format as ExternalValues.
    sub ExternalValuesForNames {
        my ( $self, $names ) = @_;    # arrayref of names, untrusted
        return [ map { { name => $_->{id}, description => $_->{title}, rank => $_->{rank} } }
                 lookup_by_ids(@$names) ];
    }

A single checkbox ("Checkbox" render type, a yes/no field) shows the
description of its I<checked> value (the field's second value) as the
checkbox's label; C<Format>, C<FormatFields> and C<ListStyle> don't apply
to it. With no description on that value the label stays empty, as RT
draws it.

A setting that isn't understood (an unknown key or C<ListStyle>, a
C<FormatFields> that isn't a list of field names, or a C<Format> that
doesn't take exactly as many values as C<FormatFields> lists) is logged
once as a warning. An unknown key is ignored; otherwise the default is
used (for a C<Format> that doesn't fit, both C<Format> and C<FormatFields>
go back to the defaults, so the label stays readable).

=head1 METHODS

=head2 Settings CUSTOMFIELD

The field's settings, C<< { Format, FormatFields, ListStyle, Enabled } >>,
with the C<'*'> entry and the defaults filled in; undef if the field isn't
covered (no entry of its own and no C<'*'>, or C<%CFValueDescriptions>
isn't set).

=cut

my %DEFAULTS = (
    Format              => '%s (%s)',
    FormatFields        => [ 'name', 'description' ],
    ListStyle           => 'muted',
    Enabled             => 1,
    DisplayStyle        => 0,
    DisplayFormat       => '%s (%s)',
    DisplayFormatFields => [ 'name', 'description' ],
);
my %STYLES   = map { $_ => 1 } qw(muted below inline);
my %warned;

sub _Warn {
    my ( $key, $msg ) = @_;
    return if $warned{"$key\0$msg"}++;
    RT->Logger->warning("CFValueDescriptions: \%CFValueDescriptions entry '$key': $msg");
}

# Does FORMAT take exactly N values?
sub _FormatFits {
    my ( $format, $n ) = @_;
    return 0 unless defined $format && !ref $format;
    return eval {
        local $SIG{__WARN__} = sub { die @_ };
        my $out = sprintf( $format, map {"v$_"} 1 .. $n );
        1;
    } ? 1 : 0;
}

# One entry, checked: only the keys that are valid, as given. Format is
# checked against the field count later, once '*' is merged in.
sub _Entry {
    my ( $key, $entry ) = @_;
    return {} unless defined $entry;
    unless ( ref $entry eq 'HASH' ) {
        _Warn( $key, 'should be a hash, e.g. { ListStyle => "muted" }; using the defaults' );
        return {};
    }
    my %ok;
    for my $k ( sort keys %$entry ) {
        my $v = $entry->{$k};
        if ( $k eq 'Format' || $k eq 'DisplayFormat' ) {
            if ( defined $v && !ref $v && length $v ) { $ok{$k} = $v }
            else { _Warn( $key, "$k should be a sprintf format, e.g. '%s (%s)'; using the default" ) }
        }
        elsif ( $k eq 'FormatFields' || $k eq 'DisplayFormatFields' ) {
            if ( ref $v eq 'ARRAY' && @$v && !grep { !defined || ref || !/\S/ } @$v ) {
                $ok{$k} = [ map { lc } @$v ];
            }
            else {
                _Warn( $key, "$k should be a list of field names, e.g. [ 'name', 'description' ]; using the default" );
            }
        }
        elsif ( $k eq 'DisplayStyle' ) {
            if    ( !$v )                         { $ok{DisplayStyle} = 0 }
            elsif ( $STYLES{$v} )                 { $ok{DisplayStyle} = $v }
            else { _Warn( $key, "unknown DisplayStyle '$v' (muted, below, inline or 0); not shown" ); $ok{DisplayStyle} = 0 }
        }
        elsif ( $k eq 'ListStyle' ) {
            if   ( defined $v && $STYLES{$v} ) { $ok{ListStyle} = $v }
            else { _Warn( $key, "unknown ListStyle '" . ( $v // '' ) . "' (muted, below or inline); using the default" ) }
        }
        elsif ( $k eq 'Enabled' ) {
            $ok{Enabled} = $v ? 1 : 0;
        }
        else {
            _Warn( $key, "unknown setting '$k' (Format, FormatFields, ListStyle, Enabled, DisplayStyle, DisplayFormat or DisplayFormatFields); ignored" );
        }
    }
    return \%ok;
}

sub Settings {
    my $class = shift;
    my $cf    = shift;
    my %conf  = RT->Config->Get('CFValueDescriptions');
    return undef unless %conf;

    my ( $own, $own_key );
    if ( $cf && $cf->id ) {
        if ( exists $conf{ $cf->id } ) {
            ( $own, $own_key ) = ( _Entry( $cf->id, $conf{ $cf->id } ), $cf->id );
        }
        elsif ( my ($name) = grep { $_ ne '*' && lc $_ eq lc( $cf->Name // '' ) } sort keys %conf ) {
            ( $own, $own_key ) = ( _Entry( $name, $conf{$name} ), $name );
        }
    }
    return undef unless $own || exists $conf{'*'};

    my $all = exists $conf{'*'} ? _Entry( '*', $conf{'*'} ) : {};
    my %s = ( %DEFAULTS, %$all, %{ $own || {} } );

    # Each format and its fields have to agree (they may come from
    # different entries). If they don't, use both defaults.
    for my $p ( '', 'Display' ) {
        my ( $fk, $ffk ) = ( "${p}Format", "${p}FormatFields" );
        next if _FormatFits( $s{$fk}, scalar @{ $s{$ffk} } );
        my $n = @{ $s{$ffk} };
        _Warn( $own_key // '*', "$fk '$s{$fk}' doesn't take exactly $n value"
            . ( $n == 1 ? '' : 's' ) . " ($ffk: " . join( ', ', @{ $s{$ffk} } )
            . "); using the defaults, '%s (%s)' with name and description" );
        @s{ $fk, $ffk } = @DEFAULTS{ $fk, $ffk };
    }
    return \%s;
}

=head2 Enabled CUSTOMFIELD

True if this field gets descriptions: a I<Select> field covered by
C<%CFValueDescriptions> and not turned off. (Every render type is
covered: dropdowns, lists and the single checkbox.)

=cut

sub Enabled {
    my $class = shift;
    my $cf    = shift or return 0;
    return 0 unless $cf->id;
    return 0 unless ( $cf->Type // '' ) eq 'Select';
    my $settings = $class->Settings($cf) or return 0;
    return $settings->{Enabled} ? 1 : 0;
}

=head2 Fields VALUE

A value's fields, as a hash with lowercase keys. VALUE is an
L<RT::CustomFieldValue> (stored in RT, or made by an external source from
the hash C<ExternalValues> returned, all of whose keys it keeps) or a
plain hash such as an external source returns.

=cut

sub Fields {
    my $class = shift;
    my $value = shift;
    return {} unless ref $value;
    my $raw = Scalar::Util::blessed($value) ? ( $value->{values} || {} ) : $value;
    my %f = map { lc($_) => $raw->{$_} } keys %$raw;
    if ( Scalar::Util::blessed($value) && $value->can('Name') ) {
        $f{name}        //= $value->Name;
        $f{description} //= $value->Description;
    }
    return \%f;
}

=head2 LabelFor CUSTOMFIELD, VALUE [, SETTINGS [, 'display']]

The plain-text label for VALUE (as for L</Fields>; SETTINGS saves looking
up the field's L</Settings> again when labelling a whole list):
C<sprintf(Format, FormatFields...)> with the field's settings, or just the
name when every listed field other than C<name> is empty. With
C<'display'>, C<DisplayFormat> and C<DisplayFormatFields> instead (the
ticket view).

=cut

sub LabelFor {
    my $class = shift;
    my ( $cf, $value, $settings, $kind ) = @_;
    my $f        = $class->Fields($value);
    my $name     = $f->{name} // '';
    $settings ||= $class->Settings($cf) || {%DEFAULTS};
    my $p        = ( $kind // '' ) eq 'display' ? 'Display' : '';
    my @fields   = @{ $settings->{"${p}FormatFields"} };

    # Only categories need a lookup (an attribute, for values stored in
    # RT); fetch it only when asked for.
    if ( grep { $_ eq 'category' } @fields and !defined $f->{category}
         and Scalar::Util::blessed($value) and $value->can('Category') ) {
        $f->{category} = $value->Category;
    }

    my @vals = map { my $v = $f->{$_}; defined $v && !ref $v ? $v : '' } @fields;
    my $adds = grep { $fields[$_] ne 'name' && length $vals[$_] } 0 .. $#fields;
    return $name unless $adds;

    my $label = eval {
        local $SIG{__WARN__} = sub { die @_ };
        sprintf( $settings->{"${p}Format"}, @vals );
    };
    return defined $label ? $label : $name;
}

=head2 DisplayEnabled CUSTOMFIELD

True if the ticket view (and other record pages that use RT's
F</Elements/ShowCustomFields>) shows this field's values with their
descriptions: L</Enabled> and a C<DisplayStyle> style set.

=cut

sub DisplayEnabled {
    my $class = shift;
    my $cf    = shift or return 0;
    return 0 unless $class->Enabled($cf);
    return $class->Settings($cf)->{DisplayStyle} ? 1 : 0;
}

=head2 LookupValues CUSTOMFIELD, NAMES [, LOADED [, CACHE]]

The values (for L</Fields>) with these names, as a hash
name => [ values ] (several when a name is in several categories; an
empty list when nothing was found). B<Never loads the field's whole list>
when it lives in an external source:

=over

=item * LOADED, the field's full list if it was already loaded in this
request (C<CachedCustomFieldValues>), is used as it is;

=item * values stored in RT: one query for these names;

=item * otherwise, an external source's C<ExternalValuesForNames(\@names)>
if it has one (same format as C<ExternalValues>);

=item * otherwise nothing: the names are shown plain.

=back

CACHE, a hash kept for the request (one per field), remembers what was
found, and what wasn't, so each name is looked up at most once.

=cut

sub LookupValues {
    my $class = shift;
    my ( $cf, $names, $loaded, $cache ) = @_;
    $cache ||= {};
    my %seen;
    my @names = grep { defined && length && !$seen{$_}++ } @{ $names || [] };
    my @todo  = grep { !exists $cache->{$_} } @names;

    if ( @todo && $cf ) {
        my %want = map { $_ => 1 } @todo;
        my @found;
        my $ok = 1;
        if ($loaded) {
            $loaded->GotoFirstItem;
            while ( my $v = $loaded->Next ) { push @found, $v if $want{ $v->Name // '' } }
            $loaded->GotoFirstItem;
        }
        elsif ( !$cf->IsExternalValues ) {
            my $values = $cf->Values;
            $values->Limit( FIELD => 'Name', OPERATOR => 'IN', VALUE => [@todo] );
            push @found, @{ $values->ItemsArrayRef };
        }
        else {
            my $source = $cf->Values;    # loads the source class; fetches nothing
            if ( $source->can('ExternalValuesForNames') ) {
                my $list = eval { $source->ExternalValuesForNames( [@todo] ) };
                if ( !$list || ref $list ne 'ARRAY' ) {
                    RT->Logger->warning( "CFValueDescriptions: ExternalValuesForNames for custom field '"
                        . $cf->Name . "' " . ( $@ ? "failed: $@" : 'did not return an array reference' )
                        . "; showing plain names" );
                }
                else {
                    push @found, grep { ref $_ eq 'HASH' && defined $_->{name} && $want{ $_->{name} } } @$list;
                }
            }
        }
        $cache->{$_} = [] for @todo;
        for my $v (@found) {
            my $name = $class->Fields($v)->{name};
            push @{ $cache->{$name} }, $v if defined $name && $want{$name};
        }
    }
    return { map { $_ => $cache->{$_} || [] } @names };
}

=head2 PickValue CUSTOMFIELD, CANDIDATES [, OBJECT]

One of the values sharing a name (CANDIDATES, from L</LookupValues>): the
one whose category is set on OBJECT's parent field (the field this one is
"based on"), else the first. Undef if there are none.

=cut

sub PickValue {
    my $class = shift;
    my ( $cf, $candidates, $object ) = @_;
    my @vs = @{ $candidates || [] };
    return $vs[0] if @vs < 2;
    return $vs[0] unless $cf->BasedOnObj->id && $object && $object->can('CustomFieldValues');
    my %parent = map { ( $_->Content // '' ) => 1 }
                 @{ $object->CustomFieldValues( $cf->BasedOnObj->id )->ItemsArrayRef };
    for my $v (@vs) {
        my $f = $class->Fields($v);
        my $category = exists $f->{category} ? $f->{category}
                     : ( Scalar::Util::blessed($v) && $v->can('Category') ) ? $v->Category : undef;
        return $v if defined $category && $parent{$category};
    }
    return $vs[0];
}

=head2 DisplayValues CUSTOMFIELD, NAMES, OBJECT [, LOADED [, CACHE]]

The values of the names set on OBJECT, as a hash name => value (see
L</LookupValues> and L</PickValue>); a name with nothing found is left
out.

=cut

sub DisplayValues {
    my $class = shift;
    my ( $cf, $names, $object, $loaded, $cache ) = @_;
    return {} unless $cf;
    my $found = $class->LookupValues( $cf, $names, $loaded, $cache );
    my %out;
    for my $name ( keys %$found ) {
        my $v = $class->PickValue( $cf, $found->{$name}, $object );
        $out{$name} = $v if $v;
    }
    return \%out;
}

=head2 DisplayText CUSTOMFIELD, VALUE [, SETTINGS]

The ticket view's text for VALUE as plain text, used as the tooltip in
search results: for C<< DisplayStyle => 'inline' >> the
C<DisplayFormat>/C<DisplayFormatFields> label; for C<muted> and C<below>,
C<"name (description)">. Undef when there's nothing to add to the name.

=cut

sub DisplayText {
    my $class = shift;
    my ( $cf, $value, $settings ) = @_;
    $settings ||= $class->Settings($cf) or return undef;
    my $f    = $class->Fields($value);
    my $name = $f->{name} // '';
    if ( ( $settings->{DisplayStyle} || '' ) eq 'inline' ) {
        my $label = $class->LabelFor( $cf, $value, $settings, 'display' );
        return $label ne $name ? $label : undef;
    }
    my $desc = $f->{description};
    return undef unless defined $desc && !ref $desc && length $desc;
    return "$name ($desc)";
}

=head2 Label NAME, DESCRIPTION [, CUSTOMFIELD]

L</LabelFor> for a value with only a name and a description.

=cut

sub Label {
    my $class = shift;
    my ( $name, $description, $cf ) = @_;
    return $class->LabelFor( $cf, { name => $name, description => $description } );
}

=head1 AUTHOR

Written for mikeg@bsd-box.net.

=head1 LICENSE AND COPYRIGHT

This software is free software, licensed under the GNU General Public
License, Version 2, June 1991.

=cut

1;
