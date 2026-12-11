# Skolklient

Lokal klient för InfoMentor. Körs på `127.0.0.1` och använder din egen inloggning (e-legitimation/BankID) via ett Playwright-fönster.

## Starta

```sh
./run.sh
```

Kräver [uv](https://docs.astral.sh/uv/) och Chromium. Öppnar http://127.0.0.1:8765.

Inloggning, sessionsdata och cache sparas lokalt i `data/` och checkas aldrig in.
