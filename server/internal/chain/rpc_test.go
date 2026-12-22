package chain

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// nodeCall is one JSON-RPC request as the fake node received it.
type nodeCall struct {
	JSONRPC string            `json:"jsonrpc"`
	ID      json.RawMessage   `json:"id"`
	Method  string            `json:"method"`
	Params  []json.RawMessage `json:"params"`

	contentType string
	// released is closed when the test ends, so a handler that hangs on
	// purpose lets the server shut down.
	released <-chan struct{}
}

// fakeNode is an httptest server that speaks just enough JSON-RPC. The
// handler decides what to answer; every request is recorded.
type fakeNode struct {
	t        *testing.T
	server   *httptest.Server
	released chan struct{}

	mu    sync.Mutex
	calls []nodeCall
}

func newFakeNode(t *testing.T, handle func(w http.ResponseWriter, call nodeCall)) *fakeNode {
	t.Helper()
	node := &fakeNode{t: t, released: make(chan struct{})}
	node.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Errorf("fake node: read body: %v", err)
			return
		}
		if r.Method != http.MethodPost {
			t.Errorf("fake node: got %s, JSON-RPC uses POST", r.Method)
		}
		var call nodeCall
		if err := json.Unmarshal(body, &call); err != nil {
			t.Errorf("fake node: the request is not JSON: %v\n%s", err, body)
			return
		}
		call.contentType = r.Header.Get("Content-Type")
		call.released = node.released
		node.mu.Lock()
		node.calls = append(node.calls, call)
		node.mu.Unlock()
		handle(w, call)
	}))
	t.Cleanup(func() {
		close(node.released)
		node.server.Close()
	})
	return node
}

func (n *fakeNode) recorded() []nodeCall {
	n.mu.Lock()
	defer n.mu.Unlock()
	return append([]nodeCall(nil), n.calls...)
}

func (n *fakeNode) client(t *testing.T, options ...RPCOption) *RPCClient {
	t.Helper()
	client, err := NewRPCClient(n.server.URL, options...)
	if err != nil {
		t.Fatalf("NewRPCClient: %v", err)
	}
	return client
}

// replyResult answers with a result; result is JSON text such as `"0x1"` or `null`.
func replyResult(w http.ResponseWriter, call nodeCall, result string) {
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":%s}`, call.ID, result)
}

// replyError answers with an error object; object is JSON text.
func replyError(w http.ResponseWriter, call nodeCall, object string) {
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"error":%s}`, call.ID, object)
}

func TestRPCCallSendsAWellFormedRequest(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `{"answer":42}`)
	})
	client := node.client(t)

	var result struct {
		Answer int `json:"answer"`
	}
	if err := client.Call(context.Background(), &result, "test_method", "one", 2); err != nil {
		t.Fatalf("Call: %v", err)
	}
	if result.Answer != 42 {
		t.Errorf("result = %+v, want answer 42", result)
	}
	if err := client.Call(context.Background(), nil, "test_noParams"); err != nil {
		t.Fatalf("Call without params: %v", err)
	}

	calls := node.recorded()
	if len(calls) != 2 {
		t.Fatalf("the node received %d requests, want 2", len(calls))
	}
	first, second := calls[0], calls[1]
	if first.JSONRPC != "2.0" || first.Method != "test_method" || first.contentType != "application/json" {
		t.Errorf("request = %+v", first)
	}
	if len(first.Params) != 2 || string(first.Params[0]) != `"one"` || string(first.Params[1]) != `2` {
		t.Errorf("params = %s", first.Params)
	}
	if second.Params == nil || len(second.Params) != 0 {
		t.Errorf("a call without params must send an empty array, got %s", second.Params)
	}
	if string(first.ID) == string(second.ID) || string(first.ID) == "null" || len(first.ID) == 0 {
		t.Errorf("request ids must be set and differ: %s, %s", first.ID, second.ID)
	}
}

func TestRPCCallFailures(t *testing.T) {
	tests := []struct {
		name   string
		handle func(w http.ResponseWriter, call nodeCall)
		check  func(t *testing.T, err error)
	}{
		{
			name: "HTTP 500 without a JSON-RPC body",
			handle: func(w http.ResponseWriter, call nodeCall) {
				http.Error(w, "upstream exploded", http.StatusInternalServerError)
			},
			check: func(t *testing.T, err error) {
				var statusErr *HTTPStatusError
				if !errors.As(err, &statusErr) || statusErr.StatusCode != 500 || statusErr.Method != "eth_chainId" {
					t.Fatalf("err = %#v, want *HTTPStatusError with status 500", err)
				}
			},
		},
		{
			name: "HTTP 200 with a result is the only success: 502 with a result is an error",
			handle: func(w http.ResponseWriter, call nodeCall) {
				w.WriteHeader(http.StatusBadGateway)
				fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":"0x7a69"}`, call.ID)
			},
			check: func(t *testing.T, err error) {
				var statusErr *HTTPStatusError
				if !errors.As(err, &statusErr) || statusErr.StatusCode != 502 {
					t.Fatalf("err = %#v, want *HTTPStatusError with status 502", err)
				}
			},
		},
		{
			name: "HTTP 429 with a JSON-RPC error keeps the node's explanation",
			handle: func(w http.ResponseWriter, call nodeCall) {
				w.WriteHeader(http.StatusTooManyRequests)
				fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"error":{"code":-32005,"message":"daily request count exceeded"}}`, call.ID)
			},
			check: func(t *testing.T, err error) {
				var rpcErr *RPCError
				if !errors.As(err, &rpcErr) || rpcErr.Code != -32005 || rpcErr.Message != "daily request count exceeded" {
					t.Fatalf("err = %#v, want *RPCError -32005", err)
				}
			},
		},
		{
			name: "JSON-RPC error object",
			handle: func(w http.ResponseWriter, call nodeCall) {
				replyError(w, call, `{"code":-32601,"message":"the method eth_chainId does not exist"}`)
			},
			check: func(t *testing.T, err error) {
				var rpcErr *RPCError
				if !errors.As(err, &rpcErr) {
					t.Fatalf("err = %#v, want *RPCError", err)
				}
				if rpcErr.Code != -32601 || rpcErr.Method != "eth_chainId" || !strings.Contains(rpcErr.Error(), "does not exist") {
					t.Fatalf("RPCError = %+v (%s)", rpcErr, rpcErr)
				}
				if data, ok := rpcErr.RevertData(); ok {
					t.Fatalf("an error without data has no revert bytes, got %x", data)
				}
			},
		},
		{
			name: "JSON-RPC error with the code as a string",
			handle: func(w http.ResponseWriter, call nodeCall) {
				replyError(w, call, `{"code":"-32000","message":"header not found"}`)
			},
			check: func(t *testing.T, err error) {
				var rpcErr *RPCError
				if !errors.As(err, &rpcErr) || rpcErr.Code != -32000 {
					t.Fatalf("err = %#v, want *RPCError -32000", err)
				}
			},
		},
		{
			name: "malformed JSON",
			handle: func(w http.ResponseWriter, call nodeCall) {
				io.WriteString(w, `{"jsonrpc":"2.0","id":1,"result":"0x7a`)
			},
			check: func(t *testing.T, err error) {
				if !strings.Contains(err.Error(), "not JSON-RPC") {
					t.Fatalf("err = %v, want a not-JSON-RPC error", err)
				}
			},
		},
		{
			name: "an HTML page with status 200",
			handle: func(w http.ResponseWriter, call nodeCall) {
				io.WriteString(w, `<html><body>Sign in to your provider</body></html>`)
			},
			check: func(t *testing.T, err error) {
				if !strings.Contains(err.Error(), "not JSON-RPC") {
					t.Fatalf("err = %v, want a not-JSON-RPC error", err)
				}
			},
		},
		{
			name: "neither result nor error",
			handle: func(w http.ResponseWriter, call nodeCall) {
				fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s}`, call.ID)
			},
			check: func(t *testing.T, err error) {
				if !strings.Contains(err.Error(), "neither a result nor an error") {
					t.Fatalf("err = %v", err)
				}
			},
		},
		{
			name: "the answer to another request",
			handle: func(w http.ResponseWriter, call nodeCall) {
				io.WriteString(w, `{"jsonrpc":"2.0","id":987654,"result":"0x7a69"}`)
			},
			check: func(t *testing.T, err error) {
				if !strings.Contains(err.Error(), "id mismatch") {
					t.Fatalf("err = %v, want an id mismatch", err)
				}
			},
		},
		{
			name: "a result of the wrong type",
			handle: func(w http.ResponseWriter, call nodeCall) {
				replyResult(w, call, `{"chain":"0x7a69"}`)
			},
			check: func(t *testing.T, err error) {
				if !strings.Contains(err.Error(), "unexpected result") {
					t.Fatalf("err = %v", err)
				}
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			node := newFakeNode(t, test.handle)
			var result string
			err := node.client(t).Call(context.Background(), &result, "eth_chainId")
			if err == nil {
				t.Fatalf("Call succeeded with result %q, want an error", result)
			}
			test.check(t, err)
		})
	}
}

func TestRPCCallLimitsTheResponseSize(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"`+strings.Repeat("a", 5000)+`"`)
	})

	var result string
	err := node.client(t, WithMaxResponseBytes(1024)).Call(context.Background(), &result, "eth_getLogs")
	if !errors.Is(err, ErrResponseTooLarge) {
		t.Fatalf("err = %v, want ErrResponseTooLarge", err)
	}
	if result != "" {
		t.Errorf("a truncated answer must not be decoded, got %d bytes", len(result))
	}

	// The same answer is fine when the limit allows it.
	if err := node.client(t, WithMaxResponseBytes(8192)).Call(context.Background(), &result, "eth_getLogs"); err != nil {
		t.Fatalf("Call under the limit: %v", err)
	}
	if len(result) != 5000 {
		t.Errorf("result has %d characters, want 5000", len(result))
	}
}

func TestRPCCallStopsWhenTheContextIsCancelled(t *testing.T) {
	arrived := make(chan struct{}, 1)
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		arrived <- struct{}{}
		<-call.released // never answers
	})
	client := node.client(t)

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		<-arrived
		cancel()
	}()

	started := time.Now()
	err := client.Call(ctx, nil, "eth_chainId")
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	if elapsed := time.Since(started); elapsed > 5*time.Second {
		t.Fatalf("Call returned %s after the cancellation", elapsed)
	}

	// A context that is already over never reaches the node.
	before := len(node.recorded())
	if err := client.Call(ctx, nil, "eth_chainId"); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	if after := len(node.recorded()); after != before {
		t.Fatalf("a cancelled call still sent %d request(s)", after-before)
	}
}

func TestRPCCallTimesOutOnItsOwn(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		<-call.released // never answers
	})
	client := node.client(t, WithRequestTimeout(80*time.Millisecond))

	// The caller's own deadline is far away. It is only here so that a client
	// without a time limit fails this test instead of hanging it.
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()

	started := time.Now()
	err := client.Call(ctx, nil, "eth_chainId")
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context.DeadlineExceeded", err)
	}
	if !strings.Contains(err.Error(), "no answer within 80ms") {
		t.Errorf("err = %v, expected it to name the client's time limit", err)
	}
	if elapsed := time.Since(started); elapsed > 3*time.Second {
		t.Fatalf("Call returned after %s, the limit was 80ms", elapsed)
	}
}

func TestRPCCallHonoursTheCallersDeadline(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		<-call.released
	})
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
	defer cancel()

	// The client's own limit is far away; the caller's deadline must win.
	err := node.client(t, WithRequestTimeout(time.Minute)).Call(ctx, nil, "eth_chainId")
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context.DeadlineExceeded", err)
	}
}

// RPC URLs carry API keys (…/v2/<key>). Go's HTTP errors print the whole
// URL, so the client must strip it.
func TestRPCErrorsNeverContainTheURL(t *testing.T) {
	const secret = "s3cr3t-api-key-0123456789"

	t.Run("connection refused", func(t *testing.T) {
		closed := httptest.NewServer(http.NotFoundHandler())
		address := closed.URL
		closed.Close()

		client, err := NewRPCClient(address + "/v2/" + secret + "?token=" + secret)
		if err != nil {
			t.Fatalf("NewRPCClient: %v", err)
		}
		err = client.Call(context.Background(), nil, "eth_chainId")
		if err == nil {
			t.Fatal("Call to a closed port succeeded")
		}
		if strings.Contains(err.Error(), secret) {
			t.Fatalf("the error reveals the URL: %v", err)
		}
	})

	t.Run("timeout", func(t *testing.T) {
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) { <-call.released })
		client, err := NewRPCClient(node.server.URL+"/v2/"+secret, WithRequestTimeout(50*time.Millisecond))
		if err != nil {
			t.Fatalf("NewRPCClient: %v", err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()
		err = client.Call(ctx, nil, "eth_chainId")
		if err == nil || strings.Contains(err.Error(), secret) {
			t.Fatalf("err = %v; want an error without the URL", err)
		}
	})

	t.Run("HTTP status", func(t *testing.T) {
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) { w.WriteHeader(http.StatusForbidden) })
		client, err := NewRPCClient(node.server.URL + "/v2/" + secret)
		if err != nil {
			t.Fatalf("NewRPCClient: %v", err)
		}
		err = client.Call(context.Background(), nil, "eth_chainId")
		if err == nil || strings.Contains(err.Error(), secret) {
			t.Fatalf("err = %v; want an error without the URL", err)
		}
	})

	t.Run("invalid URL", func(t *testing.T) {
		for _, endpoint := range []string{
			"",
			"localhost:8545/" + secret,
			"ws://node.example/" + secret,
			"http:///" + secret,
			"://" + secret,
			"https://node.example/\x7f" + secret,
		} {
			client, err := NewRPCClient(endpoint)
			if err == nil {
				t.Errorf("NewRPCClient(%q) = %v, want an error", endpoint, client)
				continue
			}
			if strings.Contains(err.Error(), secret) {
				t.Errorf("the error reveals the URL: %v", err)
			}
		}
	})
}

func TestRPCCallDoesNotFollowRedirects(t *testing.T) {
	elsewhere := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x7a69"`)
	})
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		w.Header().Set("Location", elsewhere.server.URL)
		w.WriteHeader(http.StatusTemporaryRedirect)
	})

	var result string
	err := node.client(t).Call(context.Background(), &result, "eth_chainId")
	var statusErr *HTTPStatusError
	if !errors.As(err, &statusErr) || statusErr.StatusCode != http.StatusTemporaryRedirect {
		t.Fatalf("err = %v (result %q), want *HTTPStatusError 307", err, result)
	}
	if calls := elsewhere.recorded(); len(calls) != 0 {
		t.Fatalf("the request was forwarded to another host: %+v", calls)
	}
}

func TestRevertData(t *testing.T) {
	const bytesHex = "0x7e273289000000000000000000000000000000000000000000000000000000000000002a"
	tests := []struct {
		name string
		data string
		want string // "" = no revert data
	}{
		{"hex string", `"` + bytesHex + `"`, bytesHex},
		{"nested data.data", `{"message":"reverted","data":"` + bytesHex + `"}`, bytesHex},
		{"nested twice", `{"originalError":1,"data":{"data":"` + bytesHex + `"}}`, bytesHex},
		{"Ganache data.result", `{"hash":null,"programCounter":12,"result":"` + bytesHex + `"}`, bytesHex},
		{"OpenEthereum prefix", `"Reverted ` + bytesHex + `"`, bytesHex},
		{"empty revert", `"0x"`, "0x"},
		{"missing", ``, ""},
		{"null", `null`, ""},
		{"plain text", `"execution reverted"`, ""},
		{"number", `3`, ""},
		{"object without data", `{"message":"reverted"}`, ""},
		{"odd-length hex", `"0x7e2"`, ""},
		{"nested too deep", `{"data":{"data":{"data":{"data":{"data":"` + bytesHex + `"}}}}}`, ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			rpcErr := &RPCError{Method: "eth_call", Code: 3, Message: "execution reverted", Data: json.RawMessage(test.data)}
			data, ok := rpcErr.RevertData()
			if test.want == "" {
				if ok {
					t.Fatalf("RevertData = %x, want none", data)
				}
				return
			}
			if !ok {
				t.Fatalf("RevertData found nothing, want %s", test.want)
			}
			if got := fmt.Sprintf("0x%x", data); got != test.want {
				t.Fatalf("RevertData = %s, want %s", got, test.want)
			}
		})
	}
}

func TestRPCErrorMessageIsBounded(t *testing.T) {
	rpcErr := &RPCError{Method: "eth_call", Code: -32000, Message: strings.Repeat("x", 100_000)}
	if length := len(rpcErr.Error()); length > 1000 {
		t.Fatalf("the error text is %d bytes long; a node must not be able to flood the logs", length)
	}
}
