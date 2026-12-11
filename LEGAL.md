# Juridik / Legal notes

[Svenska](#svenska) · [English](#english)

> **Inte juridisk rådgivning.** Det här är en sammanställning av egen research inför projektet, inte en bedömning från en jurist. Kontrollera själv vad som gäller för dig.
>
> **Not legal advice.** This is a summary of research done for this project, not an opinion from a lawyer. Check what applies to you.

Senast kontrollerat / Last checked: 2026-11.

---

## Svenska

### 1. Användarvillkor från InfoMentor

Jag hittade inga publika användarvillkor för slutanvändare.

**Kontrollerat:**

- Sidfoten på `infomentor.se` länkar bara till integritetspolicyn. Det finns ingen länk till "villkor" eller "användarvillkor".
- `infomentor.se/villkor`, `infomentor.se/anvandarvillkor` och `infomentor.is/terms` ger 404.
- Integritetspolicyn (reviderad 4 oktober 2026) säger inget om scraping, botar, reverse engineering, API:er eller tredjepartsklienter.
- Policyn säger: "Det är utbildningsverksamhetens administratörer som kontrollerar vem som har tillgång till lärplattformen InfoMentor."
- Sidan för vårdnadshavare säger att skolan eller kommunen bestämmer hur man loggar in, till exempel med BankID eller lösenord. Den nämner inte tredjepartsklienter.

**Inte kontrollerat:**

- Villkor som bara visas efter inloggning i `hub.infomentor.se` eller i mobilappen.
- Sidorna `/support/` och `/trygghet/`.
- Avtalet mellan InfoMentor och kommunen. Det är inte publikt.

**Slutsats:** Det finns inga publika villkor som förbjuder egna klienter, och inga som uttryckligen tillåter dem. Avtalet gäller troligen mellan InfoMentor och kommunen, inte mellan InfoMentor och den enskilda användaren. Vill du vara säker kan du fråga skolans IT-ansvariga eller InfoMentors support.

### 2. Dataintrång (brottsbalken 4 kap. 9 c §)

Dataintrång innebär att man olovligen skaffar sig tillgång till uppgifter i ett IT-system.

- Klienten loggar in med användarens egen inloggning (e-legitimation/BankID) i ett vanligt webbläsarfönster. Användaren gör själv inloggningen.
- Klienten hämtar bara samma uppgifter som användaren redan får se på webben.
- Den kringgår inga spärrar eller behörighetskontroller. Allt som InfoMentor nekar (401/403) behandlas som utloggning.

Att läsa sina egna uppgifter med sin egen inloggning är inte "olovligt" i lagens mening. Det blir annorlunda om du använder någon annans inloggning eller försöker nå uppgifter du inte har behörighet till. Gör inte det.

### 3. Upphovsrätt och reverse engineering

- Klienten innehåller ingen kod, grafik eller text från InfoMentor. All kod är skriven från grunden.
- Anropen till InfoMentors interna endpoints togs fram genom att observera vilken trafik webbplatsen skickar, när man är inloggad som vanlig användare.
- Enligt EU-domstolen (mål C-406/10, *SAS Institute*, 2012) skyddas inte ett programs funktionalitet, programspråk eller dataformat av upphovsrätt.
- Upphovsrättslagen 26 g § ger den som har rätt att använda ett datorprogram rätt att iaktta, undersöka och prova hur det fungerar. Klienten går inte längre än så: ingen dekompilering och ingen kopiering av program.

### 4. Personuppgifter (GDPR)

- Klienten körs bara lokalt på `127.0.0.1`. Ingen data skickas till någon annan server än InfoMentor.
- Inloggning, sessionsdata och cache sparas i `data/` på din egen dator med filrättighet 0600. Mappen checkas aldrig in i git.
- En privatperson som behandlar uppgifter för rent privat bruk omfattas inte av GDPR (artikel 2.2 c, "hushållsundantaget"). Att en vårdnadshavare läser sitt barns skoluppgifter på sin egen dator bör falla in här.
- Uppgifterna rör andra personer också, till exempel lärare och klasskamrater (namn i kontaktlistor och meddelanden). Dela inte cachefiler, skärmdumpar eller loggar.
- Om du kör klienten åt andra eller lägger den på en server lämnar du hushållsundantaget. Då gäller GDPR fullt ut.

### 5. Belastning på InfoMentor

- Klienten cachar svar och hämtar inte data oftare än webben gör. Den kontrollerar notiser varannan minut och håller sessionen vid liv var åttonde minut.
- Den gör inga massanrop och hämtar inte andra användares data.
- Ändra inte intervallen så att servern belastas mer. Det kan bryta mot avtalet mellan InfoMentor och kommunen och i värsta fall ses som en störning.

### 6. Skrivande funktioner

Klienten kan skicka meddelanden, anmäla frånvaro, boka möten och markera uppgifter som klara. De funktionerna är **inte testade**. De gör samma anrop som webben, men ett fel kan leda till felaktiga uppgifter hos skolan, till exempel fel frånvaroanmälan. Kontrollera alltid resultatet i den vanliga InfoMentor-webben.

### 7. Varumärke

"InfoMentor" är ett varumärke som tillhör sin ägare. Projektet är inte kopplat till, godkänt av eller sponsrat av InfoMentor. Namnet används bara för att beskriva vilken tjänst klienten fungerar med.

### 8. Licens och ansvar

Koden är licensierad under GPL-3.0. Enligt avsnitt 15–16 i licensen lämnas den utan garantier, och upphovspersonen ansvarar inte för skador. Du använder klienten på egen risk.

### Källor

- [InfoMentor integritetspolicy](https://www.infomentor.se/integritetspolicy/)
- [InfoMentor vårdnadshavare](https://www.infomentor.se/vardnadshavare/)
- [InfoMentor.is – personuppgiftshantering](https://infomentor.is/accordions/4-processing-personal-data-for-the-purpose-of-general-service-provision-sales-or-marketing-of-infomentor)
- [Brottsbalken 4 kap. 9 c §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/brottsbalk-1962700_sfs-1962-700/)
- [Upphovsrättslagen (1960:729)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1960729-om-upphovsratt-till-litterara-och_sfs-1960-729/)
- [EU-domstolen C-406/10, SAS Institute](https://curia.europa.eu/juris/liste.jsf?num=C-406/10)
- [GDPR (förordning 2016/679)](https://eur-lex.europa.eu/legal-content/SV/TXT/?uri=CELEX:32016R0679)

---

## English

### 1. InfoMentor terms of service

I found no public end-user terms of service.

**Checked:**

- The footer of `infomentor.se` links only to the privacy policy. There is no "terms" link.
- `infomentor.se/villkor`, `infomentor.se/anvandarvillkor` and `infomentor.is/terms` return 404.
- The privacy policy (revised 4 October 2026) says nothing about scraping, bots, reverse engineering, APIs or third-party clients.
- It states that the school's administrators control who has access to the platform.
- The guardian page says the school or municipality decides how you log in (for example BankID or password). It does not mention third-party clients.

**Not checked:**

- Terms shown only after login on `hub.infomentor.se` or in the mobile app.
- The `/support/` and `/trygghet/` pages.
- The contract between InfoMentor and the municipality. It is not public.

**Conclusion:** No public terms forbid custom clients, and none explicitly allow them. The contract is most likely between InfoMentor and the municipality, not the individual user. To be sure, ask the school's IT staff or InfoMentor support.

### 2. Unauthorised access (Swedish Penal Code, ch. 4 sec. 9 c)

- The client uses the user's own login (Swedish e-ID/BankID) in a normal browser window. The user logs in personally.
- It fetches only data the user can already see on the website.
- It bypasses no access controls. Any 401/403 from InfoMentor is treated as logged out.

Reading your own data with your own login is not "unauthorised". Using someone else's login, or trying to reach data you lack access to, is. Don't do that.

### 3. Copyright and reverse engineering

- The client contains no code, graphics or text from InfoMentor. All code is original.
- The internal endpoints were found by observing the traffic the website sends while logged in as a normal user.
- The CJEU (case C-406/10, *SAS Institute*, 2012) held that a program's functionality, programming language and data formats are not protected by copyright.
- Swedish Copyright Act sec. 26 g lets a lawful user observe, study and test how a program works. The client goes no further: no decompilation, no copying of software.

### 4. Personal data (GDPR)

- The client runs only on `127.0.0.1`. No data is sent anywhere except to InfoMentor.
- Login, session data and cache are stored in `data/` on your own computer with file mode 0600. The folder is never committed.
- Processing by a person for purely personal or household activity is outside the GDPR (Art. 2(2)(c)). A guardian reading their child's school data on their own computer should fall under this.
- The data also concerns other people, such as teachers and classmates. Do not share cache files, screenshots or logs.
- Running the client for other people, or on a server, leaves the household exemption. The GDPR then applies in full.

### 5. Load on InfoMentor

- The client caches responses and does not fetch more often than the website does. It checks notifications every 2 minutes and keeps the session alive every 8 minutes.
- It makes no bulk requests and fetches no other users' data.
- Do not lower these intervals. Extra load may breach the InfoMentor–municipality contract and could, at worst, be seen as disruption.

### 6. Write features

The client can send messages, report absence, book meetings and mark tasks done. These features are **untested**. They make the same calls as the website, but a bug could create wrong records at the school, such as a wrong absence report. Always check the result in the regular InfoMentor website.

### 7. Trademark

"InfoMentor" is a trademark of its owner. This project is not affiliated with, endorsed by or sponsored by InfoMentor. The name is used only to describe which service the client works with.

### 8. License and liability

The code is licensed under GPL-3.0. Under sections 15–16 of the license it comes with no warranty, and the author is not liable for damages. Use at your own risk.

### Sources

See the list under [Källor](#källor) above.
