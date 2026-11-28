package RT::CustomFieldValues::CFValueDescriptionsTest;

# Test-only "external data source" for RT-Extension-CFValueDescriptions'
# claude-tests. setup.pl installs it into RT's local/lib; it is not part of
# the extension.
#
# Values come from a JSON file standing in for a remote system:
#   <VarPath>/cf-value-descriptions-tests/values.json   { "CF name": [ values ] }
# where a value is a name, or { name, category, description, rank, ... }.
# Each field's whole list is cached in its own file until the test clears it.
# ExternalValuesForNames looks up only the given names (what the extension
# uses on the ticket view and in search results). Every real fetch is
# appended to calls.log in the same directory, which the tests read.
# Switch files in that directory: "fail" (the source dies) and
# "no-fornames" (the source pretends not to have ExternalValuesForNames).

use strict;
use warnings;
use base qw(RT::CustomFieldValues::External);
use JSON ();

sub TestDir { ( $RT::VarPath || '/opt/rt/var' ) . '/cf-value-descriptions-tests' }
sub _cache_file { $_[0]->TestDir . '/cache-cf-' . ( $_[0]->{'__external_cf'} || 0 ) . '.json' }
sub _flag { -e $_[0]->TestDir . '/' . $_[1] }

sub _read_json {
    my ( undef, $file ) = @_;
    open my $fh, '<', $file or return;
    local $/;
    return eval { JSON::decode_json(<$fh>) };
}

sub _log {
    my ( $self, $msg ) = @_;
    RT->Logger->info("CFValueDescriptionsTest: $msg");
    if ( open my $fh, '>>', $self->TestDir . '/calls.log' ) { print $fh "$msg\n" }
}

sub _cf_name { my $cf = $_[0]->CustomFieldObject; $cf ? $cf->Name : '?' }

sub _entries {
    my $self = shift;
    my $data = $self->_read_json( $self->TestDir . '/values.json' ) || {};
    my $list = $data->{ $self->_cf_name } || [];
    return map { ref $_ ? {%$_} : { name => $_ } } @$list;
}

sub SourceDescription { 'CFValueDescriptions test source (JSON file)' }

sub ExternalValues {
    my $self = shift;
    if ( my $cached = $self->_read_json( $self->_cache_file ) ) { return $cached }
    die "Test source unavailable\n" if $self->_flag('fail');

    # Keep each category's values together (RT's cascade needs it).
    my @rows = $self->_entries;
    my $n = 0; $_->{_pos} = $n++ for @rows;
    @rows = sort { ( $a->{category} // '' ) cmp ( $b->{category} // '' ) or $a->{_pos} <=> $b->{_pos} } @rows;
    delete $_->{_pos} for @rows;
    my $i = 0;
    my $values = [ map { { %$_, sortorder => $i++ } } @rows ];
    $self->_log( "fetched " . @$values . " values for CF " . $self->_cf_name . " from the source" );
    if ( open my $fh, '>', $self->_cache_file ) { print $fh JSON::encode_json($values) }
    return $values;
}

# Only the values with these names, same format as ExternalValues.
sub ExternalValuesForNames {
    my ( $self, $names ) = @_;
    die "Test source unavailable\n" if $self->_flag('fail');
    my %want = map { $_ => 1 } @{ $names || [] };
    my $values = [ grep { $want{ $_->{name} } } $self->_entries ];
    $self->_log( "fetched " . @$values . " values for CF " . $self->_cf_name . " names " . join( ', ', sort keys %want ) . " from the source" );
    return $values;
}

sub can {
    my ( $self, $method ) = @_;
    return undef if $method eq 'ExternalValuesForNames' && ref $self && $self->_flag('no-fornames');
    return $self->SUPER::can($method);
}

1;
