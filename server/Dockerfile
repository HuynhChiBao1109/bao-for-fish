FROM golang:1.25-alpine AS builder

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build \
    -trimpath \
    -ldflags="-s -w" \
    -o /out/bao-for-fish-api \
    ./cmd/server

FROM alpine:3.22 AS production

RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S app \
    && adduser -S -G app app

WORKDIR /app

COPY --from=builder --chown=app:app /out/bao-for-fish-api ./bao-for-fish-api

USER app

EXPOSE 4001

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=10 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1:4001/api/v1/health || exit 1

ENTRYPOINT ["./bao-for-fish-api"]
