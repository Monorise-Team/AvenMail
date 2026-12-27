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
- Treść z `<body>` trafia do `<div>`, a tam atrybuty `bgcolor` i `text` nic nie robią, więc `bodyStyle` zamienia je na zwykły styl. Bez tego jasny tekst ciemnego newslettera był niewidoczny na białej kartce.
- Reguły z arkusza dopasowujemy osobno, bo nie wiemy, na czym leży ich element. Gdy nadawca ma ciemne tło w klasie, a jasne w `style`, wynik bywa nieczytelny. Od tego jest „Oryginalne kolory” w menu „Więcej” na karcie wiadomości, który pokazuje wiadomość na białej kartce bez zmian.
- Nasze style ustępują stylom nadawcy (`:where(…)`). `!important` pilnuje tylko rozmiaru strony.

## Ramka w przeglądarce i na komputerze (`MessageBody.tsx`)

- `sandbox` ma `allow-same-origin`, żeby aplikacja mogła zmierzyć treść, i **nigdy nie może mieć `allow-scripts`**: razem zniosłyby całą osłonę.
- Wysokość ramki to wysokość treści, więc przewija się karta, a nie ramka. Dlatego `cleanCss` zamienia `vh` na piksele; inaczej treść i ramka rosłyby na zmianę.
- Szeroki newsletter się zmniejsza, najwyżej do 40%, a resztę można przesunąć w bok.
- Mierzymy tylko z zewnątrz (`ResizeObserver`). Safari i aplikacja na Maca blokują w takiej ramce także zdarzenia dodane przez aplikację.
- Klawisze naciśnięte w ramce i kliknięte linki `mailto:` przekazuje aplikacji `MessageFrame`: skróty działają tak, jakby ramki nie było, a link otwiera okno pisania (`draftFromMailto`). Safari i aplikacja na Maca nie wysyłają zdarzeń z ramki bez skryptów, więc tam `mailto:` otwiera program pocztowy z systemu.
- `color-scheme` ramki i strony w środku musi być taki sam, bo inaczej przeglądarka zamalowuje ramkę na biało.

## Cytowana historia (`packages/client/src/display/quotes.ts`)

Historia rozmowy na końcu wiadomości jest zwinięta pod „Cytowana treść”, a nowy tekst widać od razu. Zwija ją `<details>`, więc nie potrzeba skryptów ani w ramce, ani w widoku strony na telefonie.

- **Jedna reguła, trzy miejsca:** `findHistory` działa na dowolnym drzewie HTML (`MessageTree`): w przeglądarce na DOM (`foldHistory` w `lib/html.ts`), a na telefonie na drzewie z `htmlparser2` (`message-html.ts`). Wiadomość bez HTML dzieli `splitHistory`.
- **Skąd wiemy, że to historia:** klasy i identyfikatory Gmaila, Outlooka, Yahoo, Protona, Tuty i AvenMail, `blockquote type="cite"` (Apple Mail, Thunderbird), wiersz „… napisał(a):” nad cytatem albo nagłówek „Od, Wysłano, Temat”. Zwija się razem z tym wierszem.
- **Zostaje widoczne:** odpowiedzi wpisane między cytatami, podpis pod cytatem, cytat bez nowego tekstu nad nim i przekazana wiadomość (`isForwarded` po temacie i nagłówek „Forwarded message”).
- Zwijamy po czyszczeniu i dopasowaniu kolorów, żeby osłony działały na całej wiadomości. Cytat w oknie pisania jest rozwinięty.
- Czas rośnie liniowo z długością wiadomości, bo treść od nadawcy może mieć tysiące zagnieżdżonych cytatów. Nowy program pocztowy dopisz do `packages/mail-ui/test/quotes.test.ts`.

## Pisanie z formatowaniem

Przeglądarka i komputer piszą w edytorze TipTap (`components/RichText.tsx`), a telefon zwykłym tekstem. Wspólna część to same napisy, bez DOM, w `packages/client/src/display/rich.ts`.

- **`Draft.html`** to cała treść gotowa do wysłania: to, co napisała osoba, i pod spodem cytat. `emailHtml` dopisuje style do każdego znacznika, bo program odbiorcy nie zna naszych. Gdy `html` jest, `Draft.text` nie ma znaczenia: zwykły tekst powstaje przy zapisie i wysyłce (`htmlToText`).
- **Cytat nigdy nie wchodzi do edytora**, bo ten uprościłby tabele i kolory. Leży w bloku z klasą `aven-quote`, po której `splitContent` rozdziela otwartą wersję roboczą. Do edytora trafia dopiero po „Wstaw do treści”.
- **Cudza treść w cytacie przechodzi przez `quotedMessage`:** bez skryptów, pikseli śledzących, klas, identyfikatorów i arkusza stylów nadawcy. HTML do napisu zamienia `serialize` w osobnym dokumencie, bo wstawiony w stronę aplikacji od razu pobrałby obrazy z internetu.
- **Obrazy w treści** są w aplikacji adresem `data:`. Serwer robi z nich części wiadomości (`cid:`, `attachEmbeddedImages` w `compose.ts`), a przy odczycie zamienia z powrotem. Edytor przyjmuje tylko `data:image/`, a `embeddedImage` zmniejsza duże zdjęcia. Cała treść ma limit `MAX_HTML_LENGTH`.
- **Obrazów z treści nie ma na liście plików**: ani w odpowiedzi zapisu wersji roboczej, ani jako spinacza na liście wiadomości.
- Okna otwierane z edytora (np. link) są w drzewie Reacta wewnątrz formularza wiadomości, więc zatrzymują zdarzenia. Bez tego Enter w oknie linku wysłałby wiadomość.
- Testy piszą w edytorze przez `writeContent` z `test/editor.ts`, bo jsdom nie obsługuje pisania w `contenteditable`.

## Pola szablonów (`packages/client/src/display/templates.ts`)

Przykład: szablon „Oferta” zaczyna się od „Dzień dobry, [imię i nazwisko odbiorcy]”. Anna wstawia go w wiadomości do Jana Kowalskiego i od razu widzi jego nazwisko, a na końcu swoje imię, stanowisko i nazwę firmy.

- Pole to `<span data-field="recipient">[imię i nazwisko odbiorcy]</span>`, a w zwykłym tekście sam napis w nawiasie (`fieldToken`). Są cztery: `recipient`, `sender`, `position` i `company`. W podpisie nie ma odbiorcy (`SIGNATURE_FIELDS`).
- Swoje dane (`ownFields`) wypełniamy przy wstawianiu. Odbiorcę (`recipientName`) dopiero z pola „Do”, tuż przed wysłaniem (`fillDraft`), bo osoba może go jeszcze zmienić. Przy kilku odbiorcach pole zostaje puste.
- `draftToSend` nie wypuszcza wiadomości z pustym polem i oddaje listę `missing`. Sprawdza tylko to, co napisała osoba: takie same nawiasy w cytacie albo przekazanej wiadomości zostają.
- Wartość pola wstawiamy jako tekst (`escapeHtml`), nigdy jako HTML.
- W edytorze pole jest jednym znakiem (`TemplateFieldNode` w `packages/mail-ui/src/lib/template-field.ts`). `showFieldValues` tylko pokazuje wartość: nie zmienia treści, więc szkic nie staje się przez to zaczęty, a „Cofnij” o niej nie wie.
- Telefon pisze zwykłym tekstem: `insertTemplate` wstawia szablon w miejscu kursora, a `findField` podaje miejsce pustego pola do zaznaczenia. Dane osoby bierze z Core (`profileFromCore`). `fillDraft` wypełnia też `text` wiadomości z formatowaniem, bo telefon pokazuje właśnie ten tekst.
- Szablon firmowy mogła napisać inna osoba, dlatego przed edytorem i podglądem zawsze przechodzi przez `cleanTemplate`.

## Obrazy od zaufanych nadawców (`packages/client/src/display/trusted-senders.ts`)

- `senderImages` pokazuje obrazy od razu tylko wtedy, gdy adres jest na liście osoby **i** serwer poczty potwierdził nadawcę: SPF, DKIM i DMARC. Ocena (`Message.authentication`) przychodzi razem z wiadomością i czyta tylko nagłówek dopisany przez serwer tej skrzynki.
- Wiadomość z adresem z listy, ale bez potwierdzenia, ma ukryte obrazy i wyjaśnienie (`UNCONFIRMED_SENDER_MESSAGE`), bo ktoś może się podszywać.
- W bazie jest tylko adres wybrany przez osobę, bez informacji o wiadomościach.
- Ekrany nie oceniają nadawcy same. W przeglądarce i na komputerze robi to `useMessageImages` (`packages/mail-ui/src/lib/trusted-senders.ts`): ten sam wynik dostaje czytanie, rozmowa i druk. Na telefonie `HtmlMessage` bierze go z `useSenderImages` (`apps/mobile/src/trusted-senders.ts`).
- Lokalna próba wymaga skrzynki z serwerem IMAP podanym nazwą (`localhost`), bo przy adresie IP nie da się ustalić, kto dopisał ocenę, i żaden nadawca nie jest potwierdzony.

## Polskie znaki (`packages/mail-engine/src/text.ts`)

- `parseMessage` czyta wiadomość z kodowaniem podanym przez nadawcę. Gdy w treści widać ślady złego kodowania (np. „Å¼” zamiast „ż”), próbuje kodowania ze strony HTML, UTF-8 i windows-1250 i bierze najlepsze.
- Temat i nazwy osób z listy bierzemy ze źródła, gdy serwer zamienił w nich polskie litery na „?”.
- `previewText` usuwa z podglądu niewidoczne znaki, którymi newslettery go dopychają, i nie ucina emoji w połowie.
