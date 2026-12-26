# Treść wiadomości HTML

Wiadomość leży wprost na karcie aplikacji, bez białej kartki, w trybie jasnym i ciemnym. Zasady są wspólne dla przeglądarki, komputera i telefonu, w `packages/client/src/display`:

- `message-colors.ts` dopasowuje kolory: `adaptElement` jeden element, a `adaptStyleSheet` arkusz `<style>`,
- `message-clean.ts` ma zasady czyszczenia: `cleanCss`, bezpieczne linki, obrazy z internetu i piksele śledzące,
- `message-page.ts` składa stronę z CSP i własnymi stylami.

Przeglądarka i komputer czyszczą HTML w `messageDocument` (DOMPurify, `packages/mail-ui`), a telefon w `cleanMessageHtml`, bo React Native nie ma DOM.

## Kolory

Telefon nie uruchamia w wiadomości skryptów, więc nie da się policzyć gotowych stylów. Liczymy je z tego, co napisał nadawca, i pamiętamy, na czym leży element (`ColorScope`):

| Na czym leży | Skąd                                 | Co robimy                                                                                  |
| ------------ | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| `page`       | karta aplikacji                      | białe tło znika, jasnoszare zostaje lekkim odcieniem, w trybie ciemnym tekst się rozjaśnia |
| `tinted`     | jasny kolor nadawcy w trybie ciemnym | ten sam odcień, tylko ciemny, z jasnym tekstem                                             |
| `island`     | kolor marki, ciemne tło, obraz w tle | nic nie zmieniamy, także w środku                                                          |

- Szare tło dookoła treści (`isBackdrop`: `<body>` i tabela na całą szerokość) znika razem z białą kartką.
- Reguły z arkusza dopasowujemy osobno, bo nie wiemy, na czym leży ich element. Gdy nadawca ma ciemne tło w klasie, a jasne w `style`, wynik bywa nieczytelny. Od tego jest przycisk „Oryginalne kolory”, który pokazuje wiadomość na białej kartce bez zmian.
- Nasze style ustępują stylom nadawcy (`:where(…)`). `!important` pilnuje tylko rozmiaru strony.

## Ramka w przeglądarce i na komputerze (`MessageBody.tsx`)

- `sandbox` ma `allow-same-origin`, żeby aplikacja mogła zmierzyć treść, i **nigdy nie może mieć `allow-scripts`**: razem zniosłyby całą osłonę.
- Wysokość ramki to wysokość treści, więc przewija się karta, a nie ramka. Dlatego `cleanCss` zamienia `vh` na piksele; inaczej treść i ramka rosłyby na zmianę.
- Szeroki newsletter się zmniejsza, najwyżej do 40%, a resztę można przesunąć w bok.
- Mierzymy tylko z zewnątrz (`ResizeObserver`). Safari i aplikacja na Maca blokują w takiej ramce także zdarzenia dodane przez aplikację.
- Klawisze naciśnięte w ramce i kliknięte linki `mailto:` przekazuje aplikacji `MessageFrame`: skróty działają tak, jakby ramki nie było, a link otwiera okno pisania (`draftFromMailto`). Safari i aplikacja na Maca nie wysyłają zdarzeń z ramki bez skryptów, więc tam `mailto:` otwiera program pocztowy z systemu.
- `color-scheme` ramki i strony w środku musi być taki sam, bo inaczej przeglądarka zamalowuje ramkę na biało.

## Polskie znaki (`packages/mail-engine/src/text.ts`)

- `parseMessage` czyta wiadomość z kodowaniem podanym przez nadawcę. Gdy w treści widać ślady złego kodowania (np. „Å¼” zamiast „ż”), próbuje kodowania ze strony HTML, UTF-8 i windows-1250 i bierze najlepsze.
- Temat i nazwy osób z listy bierzemy ze źródła, gdy serwer zamienił w nich polskie litery na „?”.
- `previewText` usuwa z podglądu niewidoczne znaki, którymi newslettery go dopychają, i nie ucina emoji w połowie.
