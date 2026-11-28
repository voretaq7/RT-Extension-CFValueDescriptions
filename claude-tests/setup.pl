#!/usr/bin/env perl
# Test fixture for RT-Extension-CFValueDescriptions' claude-tests.
#
#   RTPATH=/opt/rt6 perl claude-tests/setup.pl     # set everything up, then restart RT
#
# For a TEST RT only: it installs a test data source, writes a config file,
# creates (or takes over, by name) custom fields on the General queue,
# tickets, a saved search and a dashboard. It's idempotent.
#
#   <RTPATH>/local/lib/RT/CustomFieldValues/CFValueDescriptionsTest.pm   test source
#   <RTPATH>/etc/RT_SiteConfig.d/CFValueDescriptions-tests.pm            Plugin(), the source,
#                                                                        %CFValueDescriptions
#   <RTPATH>/var/cf-value-descriptions-tests/                            source data, caches,
#                                                                        calls.log, fixture.json
# Nothing here needs any extension other than CFValueDescriptions.

use strict;
use warnings;
use File::Basename qw(dirname);
use File::Copy qw(copy);
use File::Path qw(make_path);
use File::Spec;
use JSON ();

my $RTPATH;
BEGIN { $RTPATH = $ENV{RTPATH} || '/opt/rt'; $RTPATH =~ s{/+$}{} }
use lib "$RTPATH/local/lib", "$RTPATH/lib";
use RT;

my $here   = File::Spec->rel2abs( dirname(__FILE__) );
my $DIR    = "$RTPATH/var/cf-value-descriptions-tests";
my $SOURCE = 'RT::CustomFieldValues::CFValueDescriptionsTest';
my $CONFIG = "$RTPATH/etc/RT_SiteConfig.d/CFValueDescriptions-tests.pm";

# The tests' default %CFValueDescriptions (they write their own variations
# to the same file, see helper.js configure()).
my $DEFAULT = <<'EOF';
Set(%CFValueDescriptions,
    '*' => {},
    'Shipping Method' => { ListStyle => 'below' },
    'Priority Class'  => { ListStyle => 'inline', Format => '%s: %s' },
);
EOF

# ---------------------------------------------------------------- files
make_path( "$RTPATH/local/lib/RT/CustomFieldValues", "$RTPATH/etc/RT_SiteConfig.d", $DIR );
copy( "$here/lib/RT/CustomFieldValues/CFValueDescriptionsTest.pm", "$RTPATH/local/lib/RT/CustomFieldValues/CFValueDescriptionsTest.pm" )
    or die "copy CFValueDescriptionsTest.pm: $!";
{
    open my $fh, '>', $CONFIG or die "$CONFIG: $!";
    print $fh "# Written by RT-Extension-CFValueDescriptions claude-tests (test RT only).\n",
        "Plugin('RT::Extension::CFValueDescriptions');\n",
        "Set(\@CustomFieldValuesSources, '$SOURCE');\n", $DEFAULT, "1;\n";
}
unlink glob("$DIR/cache-cf-*"), "$DIR/fail", "$DIR/no-fornames";

my $o = sub { my ( $name, $category, $description, %more ) = @_; { name => $name, ( $category ? ( category => $category ) : () ), ( $description ? ( description => $description ) : () ), %more } };
my %values = (
    'Department'    => [ $o->( 'Engineering', undef, 'R&D <core> team', rank => 1 ), $o->( 'Finance', undef, 'Accounts & payroll', rank => 2 ),
                         $o->( 'Sales', undef, 'Field sales', rank => 3 ), $o->('Legal') ],
    'Cost Center'   => [ $o->( 'CC-100', undef, 'Head office' ), $o->( 'CC-200', undef, 'Branches' ) ],
    'Customer'      => [ 'Acme', 'Globex' ],
    'Orders'        => [ $o->( 'A-1', 'Acme', 'Acme first' ), $o->( 'X-1', 'Acme', 'Acme flavour of X-1' ), $o->( 'G-1', 'Globex' ), $o->( 'X-1', 'Globex', 'Globex flavour of X-1' ) ],
    'Client'        => [ 'Acme', 'Globex', 'Initech' ],
    'Client Orders' => [ $o->( 'A-1001', 'Acme', 'Acme one' ), $o->( 'X-1', 'Acme', 'Acme flavour of X-1' ), $o->( 'G-2001', 'Globex', 'Globex one' ), $o->( 'X-1', 'Globex', 'Globex flavour of X-1' ) ],
    'Big List'      => [ map { $_ == 3 ? $o->( 'Item 03', undef, 'Third item' ) : sprintf( 'Item %02d', $_ ) } 1 .. 12 ],
);
{ open my $fh, '>', "$DIR/values.json" or die; print $fh JSON->new->pretty->canonical->encode( \%values ) }
{ open my $fh, '>', "$DIR/calls.log" or die; }

# ---------------------------------------------------------------- RT objects
RT::LoadConfig(); RT::Init();
my $root = RT::User->new( RT->SystemUser ); $root->Load('root') or die "no root user";
my $cu = RT::CurrentUser->new($root);
my $queue = RT::Queue->new( RT->SystemUser ); $queue->Load('General') or die "no General queue";

# name, values class (undef: stored in RT), MaxValues, RenderType, based on, [ [ name, description ], ... ]
my @FIELDS = (
    [ 'Department',      $SOURCE, 1, 'Dropdown' ],
    [ 'Cost Center',     $SOURCE, 0, 'Select box' ],
    [ 'Customer',        $SOURCE, 1, 'Dropdown' ],
    [ 'Orders',          $SOURCE, 1, 'Dropdown', 'Customer' ],
    [ 'Client',          $SOURCE, 1, 'Dropdown' ],
    [ 'Client Orders',   $SOURCE, 1, 'Dropdown', 'Client' ],
    [ 'Big List',        $SOURCE, 0, 'Select box' ],
    [ 'Priority Level',  undef,   1, 'Dropdown', undef,
      [ [ 'Low', 'Can wait' ], [ 'Normal', undef ], [ 'High (P1)', 'Same day & "urgent"' ], [ 'R&D <review>', q{Tom's queue (internal)} ] ] ],
    [ 'Shipping Method', undef,   1, 'List', undef,
      [ [ 'Ground', '3-5 business days' ], [ 'Express', 'Next business day, order by 2pm' ], [ 'Pickup', '' ], [ 'Freight', 'Pallets <over 150 lb> & oversize' ] ] ],
    [ 'Features',        undef,   0, 'List', undef, [ [ 'Gift wrap', 'Plain brown paper' ], [ 'Insurance', 'Up to $1,000' ], [ 'Signature', '' ] ] ],
    [ 'Priority Class',  undef,   1, 'List', undef, [ [ 'P1', 'Outage' ], [ 'P2', 'Degraded' ], [ 'P3', 'Question' ] ] ],
    [ 'Needs Approval',  undef,   1, 'Checkbox', undef, [ [ 'No', 'No approval needed' ], [ 'Yes', 'Requires manager approval' ] ] ],
    [ 'Quiet Flag',      undef,   1, 'Checkbox', undef, [ [ 'Off', 'Not flagged' ], [ 'On', '' ] ] ],
);
my $T = 'RT::Queue-RT::Ticket';
my %cf;
for my $f (@FIELDS) {
    my ( $name, $class, $max, $render, $based_on, $vals ) = @$f;
    my $cf = RT::CustomField->new( RT->SystemUser );
    $cf->LoadByName( Name => $name, LookupType => $T );
    unless ( $cf->id ) {
        my ( $id, $msg ) = $cf->Create( Name => $name, Type => 'Select', MaxValues => $max, LookupType => $T, RenderType => $render );
        die "custom field $name: $msg" unless $id;
    }
    # Take the field over: the settings the tests expect.
    $cf->SetDisabled(0) if $cf->Disabled;
    $cf->SetMaxValues($max) if ( $cf->MaxValues // 0 ) != $max;
    $cf->SetRenderType($render) if ( $cf->RenderType // '' ) ne $render;
    my $vc = $class // 'RT::CustomFieldValues';
    if ( ( $cf->ValuesClass // 'RT::CustomFieldValues' ) ne $vc ) { my ( $ok, $msg ) = $cf->SetValuesClass($vc); die "$name: $msg" unless $ok }
    $cf->AddToObject($queue) unless $cf->IsAdded( $queue->id );
    my $parent = $based_on ? $cf{$based_on}->id : 0;
    $cf->SetBasedOn($parent) if ( $cf->BasedOnObj->id || 0 ) != $parent;
    if ($vals) {    # stored in RT: exactly these values, in this order
        my %have = map { $_->Name => $_ } @{ $cf->Values->ItemsArrayRef };
        my $i = 0;
        for (@$vals) {
            my ( $n, $d ) = @$_;
            if ( my $v = delete $have{$n} ) { $v->SetDescription( $d // '' ) if ( $v->Description // '' ) ne ( $d // '' ); $v->SetSortOrder($i) if $v->SortOrder != $i }
            else { $cf->AddValue( Name => $n, Description => $d, SortOrder => $i ) }
            $i++;
        }
        $_->Delete for values %have;
    }
    $cf{$name} = $cf;
}

# Tickets.
sub ticket {
    my ( $subject, $values ) = @_;
    my $t = RT::Ticket->new( RT->SystemUser );
    $t->LoadByCols( Subject => $subject, Queue => $queue->id );
    unless ( $t->id ) { my ( $id, undef, $msg ) = $t->Create( Queue => $queue->id, Subject => $subject ); die "ticket: $msg" unless $id }
    for my $name ( sort keys %{ $values || {} } ) {
        my $c = $t->CustomFieldValues($name);
        while ( my $v = $c->Next ) { $t->DeleteCustomFieldValue( Field => $name, Value => $v->Content ) }
        $t->AddCustomFieldValue( Field => $name, Value => $_ ) for @{ $values->{$name} };
    }
    return $t;
}
my $main = ticket( 'CFValueDescriptions test ticket', {
    'Department' => ['Legal'], 'Cost Center' => ['CC-100'], 'Customer' => ['Globex'], 'Orders' => ['X-1'],
    'Client' => ['Acme'], 'Client Orders' => ['A-1001'], 'Big List' => [ 'Item 03', 'Item 07' ],
    'Priority Level' => ['R&D <review>'], 'Shipping Method' => [], 'Features' => [], 'Priority Class' => [],
    'Needs Approval' => [], 'Quiet Flag' => [] } );

# Search results: five tickets, a saved search showing the fields, a dashboard with it.
my @results = (
    { 'Department' => ['Engineering'], 'Client' => ['Acme'],   'Client Orders' => ['X-1'],    'Priority Level' => ['High (P1)'],    'Features' => [ 'Gift wrap', 'Insurance' ] },
    { 'Department' => ['Finance'],     'Client' => ['Globex'], 'Client Orders' => ['X-1'],    'Priority Level' => ['Low'],          'Features' => ['Signature'] },
    { 'Department' => ['Sales'],       'Client' => ['Globex'], 'Client Orders' => ['G-2001'], 'Priority Level' => ['Normal'],       'Features' => [] },
    { 'Department' => ['Legal'],       'Client' => ['Acme'],   'Client Orders' => ['A-1001'], 'Priority Level' => ['R&D <review>'], 'Features' => ['Insurance'] },
    { 'Department' => ['Engineering'], 'Client' => ['Acme'],   'Client Orders' => ['Gone-9'], 'Priority Level' => ['High (P1)'],    'Features' => [] },
);
my @result_ids = map { ticket( "CFValueDescriptions results $_", $results[ $_ - 1 ] )->id } 1 .. @results;
my $query  = q{Subject LIKE 'CFValueDescriptions results'};
my $format = q{'<a href="__WebPath__/Ticket/Display.html?id=__id__">__id__</a>/TITLE:#', '__Subject__', '__CustomField.{Department}__', '__CustomField.{Client}__', '__CustomField.{Client Orders}__', '__CustomField.{Priority Level}__', '__CustomField.{Features}__', '__CustomField.{Cost Center}__'};
my $search = RT::SavedSearch->new($cu);
$search->LoadByCols( Name => 'CFValueDescriptions results', PrincipalId => $root->id );
unless ( $search->id ) {
    my ( $ok, $msg ) = $search->Create( Name => 'CFValueDescriptions results', PrincipalId => $root->id, Type => 'Ticket',
        Content => { Query => $query, Format => $format, OrderBy => 'id', Order => 'ASC', RowsPerPage => 50 } );
    die "saved search: $msg" unless $ok;
}
my $dashboard = RT::Dashboard->new($cu);
$dashboard->LoadByCols( Name => 'CFValueDescriptions results', PrincipalId => $root->id );
unless ( $dashboard->id ) {
    my ( $ok, $msg ) = $dashboard->Create( Name => 'CFValueDescriptions results', PrincipalId => $root->id,
        Content => { Elements => [ { Layout => 'col-md-12', Elements => [ [ { portlet_type => 'search', id => $search->id, description => 'CFValueDescriptions results' } ] ] } ] } );
    die "dashboard: $msg" unless $ok;
}

my %fixture = (
    ticket => $main->id, results => \@result_ids, queue => $queue->id,
    query => $query, format => $format, search => $search->id, dashboard => $dashboard->id,
    cf => { map { $_ => $cf{$_}->id } keys %cf },
    config => $CONFIG, source => $SOURCE, default_config => $DEFAULT,
);
{ open my $fh, '>', "$DIR/fixture.json" or die; print $fh JSON->new->pretty->canonical->encode( \%fixture ) }
print "Set up: ticket #$fixture{ticket}, results tickets #@result_ids, dashboard #$fixture{dashboard}.\n";
print "Wrote $CONFIG; restart RT before running the tests.\n";
