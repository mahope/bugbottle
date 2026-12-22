Politikken dækker to forskellige ting: webstedet bugbottle.dev og det open
source-bibliotek, der er dokumenteret på det. Kort fortalt tæller webstedet
besøg uden cookies, og biblioteket sender aldrig noget til os.

Senest opdateret 22. december 2026. Den engelske udgave er
[Privacy policy](/privacy/).

## Hvem er ansvarlig

Mahope, CVR 39413892, Danmark, er dataansvarlig for bugbottle.dev. Skriv til
[mads@mahoje.dk](mailto:mads@mahoje.dk), hvis du har spørgsmål til siden her.

## Biblioteket sender os ingenting

bugbottle er kode, som andre bygger ind i deres eget websted eller deres egen
applikation. Når en besøgende dér sender en fejlrapport, går den til en adresse,
som ejeren af webstedet har valgt, normalt en rute på ejerens egen server.
Derfra kan ejeren sende den videre til tjenester, ejeren selv bruger, for
eksempel mail eller et issue-system. Der er ingen bugbottle-server imellem,
ingen konto, intet licenstjek og ingen brugsstatistik. Vi kan ikke se
rapporterne, og vi ved ikke, hvem der bruger biblioteket.

Derfor er det ejeren af webstedet, der er dataansvarlig for rapporterne, og vi er
ikke databehandler for dem. Har du sendt en rapport gennem et websted, der bruger
bugbottle, og vil du have en kopi eller have den slettet, så spørg det websted.

Hvad en rapport kan indeholde, afhænger af, hvad ejeren har slået til. Det er
beskeden, sidens adresse, oplysninger om browser og vindue og de seneste fejl fra
konsollen, og eventuelt kontaktoplysninger, et element, et skærmbillede, de
seneste klik, netværkskald, målinger af hastighed og en optagelse. Sammen med
målingerne kan der følge en liste over, hvad webstedet gemmer i browseren: navnene
på cookies og på nøgler i local storage og session storage, og hvor lange de gemte
værdier er. Selve værdien kommer kun med for nøgler i storage, som ejeren har
skrevet på en liste, og aldrig for en cookie. Ejeren kan også tilføje sine egne
felter.
[Privatlivs-tjeklisten](/da/privatliv/) gennemgår det felt for felt og har et
afsnit, ejere af websteder kan bruge i deres egen politik.

WordPress-pluginnet virker på samme måde: rapporterne bliver gemt i
WordPress-webstedets egen database. Skærmbilleder, hvis ejeren har slået dem til,
ligger ved siden af som filer i webstedets uploads-mappe under
`wp-content/uploads/bugbottle/`. En anmodning om en kopi eller om sletning gælder
derfor begge steder. Pluginnet lukker mappen for besøgende med en `.htaccess`-fil,
som kun virker på Apache; på nginx skal ejeren selv tilføje
[en regel](/docs/wordpress/).

Henter et websted biblioteket fra et
offentligt CDN som jsDelivr, kontakter de besøgendes browsere det CDN. Vil man
undgå det, kan man selv lægge filen på sin server.

## Hvad webstedet her behandler

**Besøgsstatistik.** Vi tæller besøg med Umami, som vi selv hoster på en server i
EU (Hetzner, Finland). For hver sidevisning modtager den sidens adresse og titel,
det websted du kom fra, din browser, dit styresystem, din skærmstørrelse og dit
sprog samt det land eller område, din IP-adresse peger på. IP-adressen bliver
brugt til at finde det ud af og til at skelne besøg fra hinanden, og den bliver
ikke gemt sammen med statistikken. Af sidens adresse beholder vi stien og
kampagnemærkerne (`utm_…` og `ref`); resten af forespørgselsstrengen bliver
fjernet i din browser, før noget bliver sendt. Vi tæller også klik på links til
andre websteder, herunder GitHub, npm og donationssiden, og på filer, der bliver
hentet.

**Kampagnemærker.** Kommer du fra et link med `utm_`-mærker, for eksempel fra et
nyhedsbrev, bliver mærkerne gemt i din browsers session storage, indtil du lukker
fanen. De fortæller os, hvilket link der førte til et klik på GitHub, npm eller
donationssiden. Er der ingen mærker, bliver der ikke gemt noget.

**Levering og serverlogs.** Webstedet bliver leveret gennem Cloudflare, som
behandler din IP-adresse og tekniske oplysninger om forespørgslen for at levere
siden og beskytte den mod angreb. Webserveren skriver almindelige adgangslogs med
IP-adresse, tidspunkt, den side der blev hentet, og browseren.

**Demoen.** Den fejlrapport, du kan udfylde på forsiden, bliver i din browser.
Den bliver vist til dig og ikke sendt nogen steder hen.

Vi sætter ingen cookies, viser ingen reklamer og laver ingen profiler.

## Hvis du donerer

Donationer bliver betalt gennem Stripe på Stripes egen side. Linket har navnet på
den side, du kom fra, og eventuelle kampagnemærker med. Stripe står for
betalingen og er selv ansvarlig for sin behandling efter
[Stripes privatlivspolitik](https://stripe.com/privacy). Vi ser aldrig dit fulde
kortnummer. Vi kan se det, Stripe viser modtageren af en betaling: beløbet,
datoen og det navn, den mailadresse og de faktureringsoplysninger, du har
indtastet. Vi bruger det til vores regnskab.

## Hvis du skriver til os

Sender du en mail, bruger vi din adresse og det, du skriver, til at svare dig.
Issues og pull requests på GitHub er offentlige og hører under
[GitHubs privatlivserklæring](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Retsgrundlag, og hvor længe vi gemmer det

| Hvad | Retsgrundlag (GDPR) | Hvor længe |
|---|---|---|
| Besøgsstatistik og kampagnemærker | Legitim interesse i at vide, hvad der bliver læst, og hvilke links der virker, artikel 6, stk. 1, litra f | Statistikken, så længe den er nyttig til at sammenligne perioder; kampagnemærkerne, til du lukker fanen |
| Levering og serverlogs | Legitim interesse i at drive og beskytte webstedet, artikel 6, stk. 1, litra f | Kun så længe de er nødvendige for drift, fejlsøgning og sikkerhed |
| Donationer | Retlig forpligtelse til at føre regnskab, artikel 6, stk. 1, litra c | Fem år fra regnskabsårets afslutning, som bogføringsloven kræver |
| Mail | Legitim interesse i at svare dig, artikel 6, stk. 1, litra f | Til sagen er afsluttet, og der ikke længere er grund til at gemme den |

## Hvem der ellers er involveret

Hetzner hoster statistikserveren, Cloudflare leverer webstedet, og Stripe står
for donationer. Cloudflare og Stripe kan behandle oplysninger uden for EU og
bruger i så fald EU-US Data Privacy Framework eller Europa-Kommissionens
standardkontraktbestemmelser. Vi sælger ikke oplysninger og giver dem ikke videre
til markedsføring.

## Dine rettigheder

Du kan bede om at se de oplysninger, vi har om dig, få dem rettet eller slettet,
få behandlingen begrænset og gøre indsigelse mod behandling, der bygger på
legitim interesse. Skriv til [mads@mahoje.dk](mailto:mads@mahoje.dk).
Besøgsstatistikken indeholder hverken navn eller adresse, så vi kan normalt ikke
finde en enkelt besøgende i den.

Du kan klage til [Datatilsynet](https://www.datatilsynet.dk/).

## Ændringer

Begynder webstedet at gøre noget nyt med oplysninger, bliver siden her ændret
samtidig, og det samme gør datoen øverst. Alle tidligere udgaver ligger i det
[offentlige repository](https://github.com/mahope/bugbottle/commits/main/site/da/privatlivspolitik.md).
