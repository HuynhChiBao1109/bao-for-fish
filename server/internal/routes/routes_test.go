package route_test

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"server/internal/database"
	"server/internal/handler"
	"server/internal/repository"
	route "server/internal/routes"
	"server/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

const wallet = "0x3333333333333333333333333333333333333333"

func TestWalletBootstrapCareAndDecorateFlow(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate database: %v", err)
	}

	repo := repository.New(db, "0x4444444444444444444444444444444444444444", true)
	if err := repo.SeedCatalog(context.Background()); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}
	router := route.New(handler.New(service.New(repo), db), repo, "http://localhost:5173")

	demo := request(router, http.MethodGet, "/api/v1/demo/bootstrap", "", "")
	if demo.Code != http.StatusOK || !strings.Contains(demo.Body.String(), `"display_name":"Alex"`) || !strings.Contains(demo.Body.String(), `"fish"`) {
		t.Fatalf("demo response: status=%d body=%s", demo.Code, demo.Body.String())
	}

	connect := request(router, http.MethodPost, "/api/v1/session/wallet", `{"wallet_address":"`+wallet+`","display_name":"Alex"}`, "")
	if connect.Code != http.StatusCreated || !strings.Contains(connect.Body.String(), `"success":true`) {
		t.Fatalf("connect response: status=%d body=%s", connect.Code, connect.Body.String())
	}

	bootstrap := request(router, http.MethodGet, "/api/v1/bootstrap", "", wallet)
	if bootstrap.Code != http.StatusOK || !strings.Contains(bootstrap.Body.String(), `"fish"`) {
		t.Fatalf("bootstrap response: status=%d body=%s", bootstrap.Code, bootstrap.Body.String())
	}

	player, err := repo.PlayerByWallet(context.Background(), wallet)
	if err != nil {
		t.Fatalf("find player: %v", err)
	}
	snapshot, err := repo.Snapshot(context.Background(), player.ID)
	if err != nil {
		t.Fatalf("snapshot: %v", err)
	}

	carePath := fmt.Sprintf("/api/v1/fish/%d/care", snapshot.Aquarium.Fish[0].ID)
	care := request(router, http.MethodPost, carePath, `{"action":"play"}`, wallet)
	if care.Code != http.StatusOK || !strings.Contains(care.Body.String(), `"happiness"`) {
		t.Fatalf("care response: status=%d body=%s", care.Code, care.Body.String())
	}

	decorPath := fmt.Sprintf("/api/v1/aquariums/%d", snapshot.Aquarium.ID)
	decor := request(router, http.MethodPatch, decorPath, `{"light_theme":"moon","plant_theme":"coral","toy_theme":"castle"}`, wallet)
	if decor.Code != http.StatusOK || !strings.Contains(decor.Body.String(), `"light_theme":"moon"`) {
		t.Fatalf("decorate response: status=%d body=%s", decor.Code, decor.Body.String())
	}
}

func TestDemoBootstrapIsAvailableWhenWalletDemoSeedingIsDisabled(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate database: %v", err)
	}

	repo := repository.New(db, "", false)
	if err := repo.SeedCatalog(context.Background()); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}
	router := route.New(handler.New(service.New(repo), db), repo, "http://localhost:5173")

	demo := request(router, http.MethodGet, "/api/v1/demo/bootstrap", "", "")
	if demo.Code != http.StatusOK || !strings.Contains(demo.Body.String(), `"name":"Bao"`) {
		t.Fatalf("demo response: status=%d body=%s", demo.Code, demo.Body.String())
	}
}

func request(router http.Handler, method, path, body, walletAddress string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if walletAddress != "" {
		request.Header.Set("X-Wallet-Address", walletAddress)
	}
	router.ServeHTTP(recorder, request)
	return recorder
}
