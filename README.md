# CrackGG – backend z kontami użytkowników

Node.js 22.13+ · Express · SQLite (plik `crackgg.db` tworzy się sam) · bcrypt · sesja w ciasteczku httpOnly.

## Uruchomienie (Windows, macOS, Linux)
Wymagany Node.js 22.13 lub nowszy. Nic nie trzeba kompilować (baza to wbudowany moduł `node:sqlite`).
```bash
npm install
npm run setup -- TWOJE_HASLO_ADMINA   # tworzy plik .env z losowym JWT_SECRET i hashem hasła admina
npm run dev                           # http://localhost:3000
```
Na produkcji używaj `npm start`, ustaw `NODE_ENV=production` i postaw serwer za HTTPS (np. nginx lub Caddy). Plik `.env` i `crackgg.db` nie powinny trafiać do repozytorium.

## Jak to działa
- „Panel” na stronie otwiera okno Logowanie / Nowe konto. Konto trafia do bazy (hasło jako hash bcrypt).
- **Bez licencji** klient widzi menu i układ panelu, ale każda sekcja jest zablokowana (rozmyty podgląd bez danych). Odblokowana jest tylko zakładka **Licencje**, gdzie wkleja klucz od administratora. Blokadę egzekwuje też serwer (`/api/panel/*` zwraca 403 bez aktywnej licencji).
- **Admin Panel** (5 kliknięć w logo, spin, hasło): Dashboard ze statystykami, Użytkownicy, Licencje (wyszukiwarka, filtr statusu, kopiowanie, blokowanie, odblokowanie, usuwanie, edycja przypisania, historia użycia), Generowanie kluczy (7/30/90/180 dni lub Lifetime, 1-100 sztuk, klient, serwer, opcjonalny e-mail klienta, kopiowanie i pobranie .txt), Logi systemowe.
- Format klucza: CRACKGG-XXXX-XXXX-XXXX-XXXX (generowany kryptograficznie po stronie serwera). Czas ważności liczy się od aktywacji. Zablokowany lub wygasły klucz odbiera dostęp od razu. Klucz z przypisanym e-mailem działa tylko na tym koncie.
- Limity prób dla logowania, rejestracji i aktywacji kluczy. Zdarzenia trafiają do `audit_log` i `license_events`.

## API
Auth: POST `/api/auth/register|login|logout`, GET `/api/me`. Licencje klienta: GET `/api/license`, POST `/api/license/activate`. Panel: GET `/api/panel/overview` (wymaga licencji). Admin: POST `/api/admin/login`, GET `/api/admin/stats|users|logs|licenses`, POST `/api/admin/licenses/generate`, POST `/api/admin/licenses/:id/block|unblock`, PATCH/DELETE `/api/admin/licenses/:id`, GET `/api/admin/licenses/:id/history`.

## Uwaga
Hasło admina ADMIN2027 jest krótkie i łatwe do zgadnięcia. Na produkcji ustaw dłuższe.


## CrackGG 1.1 – FiveM + Discord
### Backend
Node.js 22.13+ (zalecane Node 22 LTS). Po rozpakowaniu:
```cmd
npm install
npm run setup -- TWOJE_SILNE_HASLO_ADMINA
npm run dev
```
`setup` generuje `.env` z JWT_SECRET, hashem admina oraz losowymi sekretami `FIVEM_INGEST_TOKEN` i `CRACKGG_BOT_TOKEN`. Zachowaj `.env` prywatnie.

### FiveM resource
Panel klienta > Pobierz udostępnia `crackgg_anticheat.zip`. Ustaw w `fivem/crackgg_anticheat/config.lua`:
- `Config.ApiBase` – publiczny HTTPS URL backendu,
- `Config.LicenseKey` – aktywny klucz licencji,
- `Config.IngestToken` – wartość `FIVEM_INGEST_TOKEN` z backend/.env.
Następnie dodaj `ensure crackgg_anticheat` do `server.cfg`.
Admin Panel > Serwery FiveM pokazuje heartbeat, a Wykrycia pokazują raporty.

### Discord bot
Wejdź do `discord-bot`, skopiuj `.env.example` do `.env`, ustaw token bota, ID aplikacji/serwera, URL backendu i `CRACKGG_BOT_TOKEN` skopiowany z backend/.env. Opcjonalnie ustaw ID kategorii ticketów i roli supportu.
```cmd
npm install
npm run register
npm start
```
Komendy: `/licencja`, `/ticket`, `/ticket-zamknij`. Bot musi mieć uprawnienia Manage Channels, View Channels, Send Messages i Read Message History.

### Zakres i ograniczenia detekcji
Zasób implementuje raportowanie heartbeat, burst encji, burst eksplozji, opcjonalną listę blokowanych broni oraz sygnały telemetryczne klienta (prędkość, HP, armor, invincibility). Sygnały klienta są niewiarygodne, bo klient może je modyfikować; nie są podstawą do automatycznego bana. Progi burst należy dostroić do własnych zasobów i przetestować na serwerze testowym. Ten projekt nie wykrywa wszystkich cheatów i nie zastępuje walidacji logiki gameplay po stronie serwera.
