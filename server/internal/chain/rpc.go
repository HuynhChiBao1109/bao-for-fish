package chain

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/ethereum/go-ethereum/common/hexutil"
)

const (
	// DefaultRequestTimeout bounds one JSON-RPC request, whatever the caller's
	// context allows.
	DefaultRequestTimeout = 10 * time.Second
	// DefaultMaxResponseBytes bounds how much of a response is read.
	DefaultMaxResponseBytes int64 = 4 << 20
)

// ErrResponseTooLarge is returned when a node answers with more bytes than
// the client is willing to read.
var ErrResponseTooLarge = errors.New("chain: response too large")

// RPCError is an error object returned by the node (JSON-RPC 2.0 "error").
// A reverted eth_call arrives this way, with the revert bytes in Data.
type RPCError struct {
	Method  string
	Code    int
	Message string
	// Data is the raw "data" member, exactly as the node sent it.
	Data json.RawMessage
}

func (e *RPCError) Error() string {
	return fmt.Sprintf("chain: rpc %s: node error %d: %s", e.Method, e.Code, truncate(e.Message, 300))
}

// RevertData extracts the bytes a contract reverted with. Nodes disagree on
// where they put them, so every known shape is understood:
//
//	"data": "0x7e27…"                       Hardhat, Geth, Anvil (code 3)
//	"data": {"data": "0x7e27…", …}           older Hardhat, some gateways
//	"data": {"result": "0x7e27…", …}         Ganache
//	"data": "Reverted 0x7e27…"               OpenEthereum, Nethermind
//
// ok is false when the error carries no revert bytes at all.
func (e *RPCError) RevertData() (data []byte, ok bool) {
	return revertBytes(e.Data, 0)
}

func revertBytes(raw json.RawMessage, depth int) ([]byte, bool) {
	if len(raw) == 0 || depth > 3 {
		return nil, false
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		text = strings.TrimPrefix(strings.TrimSpace(text), "Reverted ")
		data, err := hexutil.Decode(text)
		if err != nil {
			return nil, false
		}
		return data, true
	}
	var object map[string]json.RawMessage
	if json.Unmarshal(raw, &object) == nil {
		for _, key := range []string{"data", "result"} {
			if data, ok := revertBytes(object[key], depth+1); ok {
				return data, true
			}
		}
	}
	return nil, false
}

// HTTPStatusError is returned when the node answers with a non-2xx status and
// no JSON-RPC error object.
type HTTPStatusError struct {
	Method     string
	StatusCode int
}

func (e *HTTPStatusError) Error() string {
	return fmt.Sprintf("chain: rpc %s: node answered HTTP %d", e.Method, e.StatusCode)
}

// RPCClient is a minimal JSON-RPC 2.0 client over HTTP. It is safe for
// concurrent use.
type RPCClient struct {
	endpoint   string
	httpClient *http.Client
	timeout    time.Duration
	maxBytes   int64
	nextID     atomic.Uint64
}

// RPCOption customises an RPCClient.
type RPCOption func(*RPCClient)

// WithHTTPClient replaces the HTTP client, for example to share a transport.
func WithHTTPClient(client *http.Client) RPCOption {
	return func(c *RPCClient) {
		if client != nil {
			c.httpClient = client
		}
	}
}

// WithRequestTimeout sets the time limit of one request (default
// DefaultRequestTimeout). The caller's context still applies on top.
func WithRequestTimeout(timeout time.Duration) RPCOption {
	return func(c *RPCClient) {
		if timeout > 0 {
			c.timeout = timeout
		}
	}
}

// WithMaxResponseBytes sets how large a response may be (default
// DefaultMaxResponseBytes).
func WithMaxResponseBytes(limit int64) RPCOption {
	return func(c *RPCClient) {
		if limit > 0 {
			c.maxBytes = limit
		}
	}
}

// NewRPCClient builds a client for one node. endpoint must be an absolute
// http or https URL. RPC URLs often carry an API key, so no error of this
// client ever repeats the URL.
func NewRPCClient(endpoint string, options ...RPCOption) (*RPCClient, error) {
	endpoint = strings.TrimSpace(endpoint)
	parsed, err := url.Parse(endpoint)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return nil, errors.New("chain: the RPC URL must be an absolute http or https URL")
	}
	client := &RPCClient{
		endpoint: endpoint,
		httpClient: &http.Client{
			// A node has no reason to redirect a JSON-RPC POST; do not
			// follow one to a host nobody configured.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		timeout:  DefaultRequestTimeout,
		maxBytes: DefaultMaxResponseBytes,
	}
	for _, option := range options {
		option(client)
	}
	return client, nil
}

type rpcRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      uint64 `json:"id"`
	Method  string `json:"method"`
	Params  []any  `json:"params"`
}

type rpcResponse struct {
	ID     json.RawMessage `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *rpcErrorObject `json:"error"`
}

type rpcErrorObject struct {
	Code    looseInt        `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

// looseInt reads an error code whether the node sent 3 or "3".
type looseInt int

func (n *looseInt) UnmarshalJSON(raw []byte) error {
	value, err := strconv.Atoi(strings.Trim(string(raw), `"`))
	if err == nil {
		*n = looseInt(value)
	}
	return nil
}

// Call performs one JSON-RPC request and decodes its result into result
// (which may be nil to ignore it). A JSON null result leaves result untouched.
//
// It returns *RPCError when the node answered with an error object,
// *HTTPStatusError for a non-2xx answer without one, an error wrapping
// ErrResponseTooLarge for an oversized body, and an error wrapping the
// context's error when the request was cancelled or timed out.
func (c *RPCClient) Call(ctx context.Context, result any, method string, params ...any) error {
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("chain: rpc %s: %w", method, err)
	}
	if params == nil {
		params = []any{}
	}
	id := c.nextID.Add(1)
	body, err := json.Marshal(rpcRequest{JSONRPC: "2.0", ID: id, Method: method, Params: params})
	if err != nil {
		return fmt.Errorf("chain: rpc %s: cannot encode the request: %w", method, err)
	}

	requestCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	request, err := http.NewRequestWithContext(requestCtx, http.MethodPost, c.endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("chain: rpc %s: cannot build the request", method)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.httpClient.Do(request)
	if err != nil {
		return c.transportError(ctx, requestCtx, method, err)
	}
	defer response.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(response.Body, c.maxBytes+1))
	if err != nil {
		return c.transportError(ctx, requestCtx, method, err)
	}
	if int64(len(raw)) > c.maxBytes {
		return fmt.Errorf("chain: rpc %s: %w (more than %d bytes)", method, ErrResponseTooLarge, c.maxBytes)
	}

	var envelope rpcResponse
	decodeErr := json.Unmarshal(raw, &envelope)
	if decodeErr == nil && envelope.Error != nil {
		// Some nodes send the error object with HTTP 4xx/5xx, so look for it
		// before looking at the status.
		return &RPCError{Method: method, Code: int(envelope.Error.Code), Message: envelope.Error.Message, Data: envelope.Error.Data}
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return &HTTPStatusError{Method: method, StatusCode: response.StatusCode}
	}
	if decodeErr != nil {
		return fmt.Errorf("chain: rpc %s: the answer is not JSON-RPC: %w", method, decodeErr)
	}
	if string(bytes.TrimSpace(envelope.ID)) != strconv.FormatUint(id, 10) {
		return fmt.Errorf("chain: rpc %s: the answer belongs to another request (id mismatch)", method)
	}
	if len(envelope.Result) == 0 {
		return fmt.Errorf("chain: rpc %s: the answer has neither a result nor an error", method)
	}
	if result == nil {
		return nil
	}
	if err := json.Unmarshal(envelope.Result, result); err != nil {
		return fmt.Errorf("chain: rpc %s: unexpected result: %w", method, err)
	}
	return nil
}

// transportError describes a failed round trip without the URL: *url.Error
// prints it in full, and RPC URLs usually contain an API key.
func (c *RPCClient) transportError(callerCtx, requestCtx context.Context, method string, err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		err = urlErr.Err
	}
	if callerErr := callerCtx.Err(); callerErr != nil {
		return fmt.Errorf("chain: rpc %s: %w", method, callerErr)
	}
	if errors.Is(requestCtx.Err(), context.DeadlineExceeded) {
		return fmt.Errorf("chain: rpc %s: no answer within %s: %w", method, c.timeout, context.DeadlineExceeded)
	}
	return fmt.Errorf("chain: rpc %s: %w", method, err)
}

func truncate(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit]) + "…"
}
