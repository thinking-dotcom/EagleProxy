package main

import (
	"testing"

	"eagle/internal/clash"
)

// The traffic statistics are a reading of the live connection list, and two
// things about that reading are worth pinning: the split between the bytes
// that went straight out and the bytes that went through a node, and the
// baseline that keeps the first poll of a session from counting everything
// the connections have already moved.
func TestTrafficStatsRecord(t *testing.T) {
	s := newTrafficStats("")

	// The first poll only takes the baseline: these connections have been
	// moving bytes since before this app was watching.
	s.record([]clash.Connection{
		{ID: "a", Upload: 100, Download: 100, Chains: []string{"proxy"}},
		{ID: "b", Upload: 50, Download: 50, Chains: []string{"direct"}},
	})
	if got := s.list(); len(got) != 0 {
		t.Fatalf("the first poll recorded %d hours, want 0", len(got))
	}

	// The second poll is the traffic of the interval: a moved 50 up and 100
	// down through a node, b moved 10 up and 5 down straight out.
	s.record([]clash.Connection{
		{ID: "a", Upload: 150, Download: 200, Chains: []string{"proxy"}},
		{ID: "b", Upload: 60, Download: 55, Chains: []string{"direct"}},
	})
	hours := s.list()
	if len(hours) != 1 {
		t.Fatalf("recorded %d hours, want 1", len(hours))
	}
	if hours[0].Proxy != 150 {
		t.Fatalf("proxy = %d, want 150", hours[0].Proxy)
	}
	if hours[0].Direct != 15 {
		t.Fatalf("direct = %d, want 15", hours[0].Direct)
	}

	// A connection that is new since the last poll is counted whole: its
	// counters are what it has moved since it opened, and it opened inside
	// the window.
	s.record([]clash.Connection{
		{ID: "a", Upload: 150, Download: 200, Chains: []string{"proxy"}},
		{ID: "b", Upload: 60, Download: 55, Chains: []string{"direct"}},
		{ID: "c", Upload: 7, Download: 8, Chains: []string{"proxy"}},
	})
	hours = s.list()
	if hours[0].Proxy != 165 {
		t.Fatalf("proxy after a new connection = %d, want 165", hours[0].Proxy)
	}
	if hours[0].Direct != 15 {
		t.Fatalf("direct after a new connection = %d, want 15", hours[0].Direct)
	}
}

// A connection that went out through the core's own direct outbounds is
// straight traffic; anything else in the chain is a node.
func TestDirectChain(t *testing.T) {
	cases := []struct {
		chains []string
		want   bool
	}{
		{nil, true},
		{[]string{}, true},
		{[]string{"DIRECT"}, true},
		{[]string{"direct"}, true},
		{[]string{"bypass"}, true},
		{[]string{"direct", "bypass"}, true},
		{[]string{"proxy"}, false},
		{[]string{"proxy", "node-01"}, false},
		{[]string{"node-01"}, false},
	}
	for _, c := range cases {
		if got := directChain(c.chains); got != c.want {
			t.Fatalf("directChain(%v) = %v, want %v", c.chains, got, c.want)
		}
	}
}
