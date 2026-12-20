# CrackGG Discord Bot
Wymaga Node.js 22+ i Discord Application z bot tokenem.

1. Skopiuj `.env.example` do `.env` i uzupełnij wartości.
2. `npm install`
3. `npm run register` (rejestruje slash commands na wskazanym serwerze Discord)
4. `npm start`

Komendy:
- `/licencja typ ilosc klient` – tylko administratorzy Discord; tworzy klucze w tej samej bazie CrackGG.
- `/ticket temat` – tworzy prywatny kanał i zapisuje ticket w backendzie.
- `/ticket-zamknij` – zamyka ticket na bieżącym kanale (Manage Channels).

W backend/.env ustaw CRACKGG_BOT_TOKEN na identyczny losowy sekret. API_BASE_URL musi wskazywać backend, a nie frontend.
