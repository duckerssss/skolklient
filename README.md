# Skolklient

[Svenska](#svenska) · [English](#english)

---

## Svenska

Lokal klient för InfoMentor med ett modernare gränssnitt.

> **Proof of concept.** Det här är ett experiment, inte en färdig produkt. Det har inget samband med InfoMentor och stöds inte av dem. Funktioner kan sluta fungera när InfoMentor ändras. Skrivande funktioner (skicka meddelanden, anmäla frånvaro, boka möten med mera) är inte testade. Använd på egen risk.

### Hur det fungerar

- Servern körs bara på `127.0.0.1` och nås inte från nätverket.
- Du loggar in själv (e-legitimation/BankID) i ett Chromium-fönster som Playwright öppnar.
- Inloggning, sessionsdata och cache sparas lokalt i `data/`. Mappen checkas aldrig in.

### Starta

Kräver [uv](https://docs.astral.sh/uv/) och Chromium.

```sh
./run.sh
```

Öppna sedan http://127.0.0.1:8765.

### Licens

GPL-3.0. Se [LICENSE](LICENSE).

---

## English

Local client for InfoMentor with a more modern interface.

> **Proof of concept.** This is an experiment, not a finished product. It is not affiliated with or endorsed by InfoMentor. Features may break when InfoMentor changes. Write features (sending messages, reporting absence, booking meetings and so on) are untested. Use at your own risk.

### How it works

- The server runs only on `127.0.0.1` and is not reachable from the network.
- You log in yourself (Swedish e-ID/BankID) in a Chromium window opened by Playwright.
- Login, session data and cache are stored locally in `data/`. That folder is never committed.

### Run

Requires [uv](https://docs.astral.sh/uv/) and Chromium.

```sh
./run.sh
```

Then open http://127.0.0.1:8765.

### License

GPL-3.0. See [LICENSE](LICENSE).
