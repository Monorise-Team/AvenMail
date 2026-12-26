# Aplikacja na telefon (ADR-0088, ADR-0110, ADR-0124)

AvenMail na telefonie to ta sama poczta co w przeglądarce i na komputerze. Przykład: Anna z Acme czyta mail od klienta w tramwaju, odpisuje i przenosi wiadomość do Archiwum.

## Układ aplikacji

`apps/mobile` to Expo (React Native): jeden kod na iPhone'a i Androida. Logowanie, sejf, motyw i elementy ekranów pochodzą z `@monorise-team/mobile`, więc ekrany wyglądają jak AvenMail w przeglądarce (motyw Moonlight, tapeta, szklane karty, ikony lucide).

| Plik                        | Co                                                                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.config.ts`             | nazwa, ikona, `studio.monorise.avenmail`, schemat `avenmail://` i adresy serwerów (`EXPO_PUBLIC_*`)                                                                                   |
| `src/session.ts`            | sesja telefonu: klient `avenmail-mobile`, osobne tokeny dla API AvenMail i Core API, skaner kodu QR (`scanQrCode`)                                                                    |
| `src/api.ts`                | klient AvenMail z wersją aplikacji, klient Core i komunikaty błędów                                                                                                                   |
| `src/App.tsx`               | wybór ekranu: aktualizacja, wczytywanie, logowanie albo aplikacja; motyw i tryb zapamiętane w telefonie                                                                               |
| `src/SignedIn.tsx`          | dostęp do AvenMail, pamięć poczty tej osoby (`QueryClient`), wspólny stan (`useAppState()`), komunikaty, wysyłanie i stos ekranów (React Navigation)                                  |
| `src/app-state.ts`          | wspólny stan zalogowanej aplikacji, w tym ustawienia poczty                                                                                                                           |
| `src/preferences.ts`        | ustawienia poczty zapisywane na telefonie: grupowanie w rozmowy, grupowanie listy (`listGrouping`), czas na cofnięcie wysłania i ostatni wybór „Wszystkich skrzynek” (`allMailboxes`) |
| `src/threads.ts`            | czyste funkcje rozmów: grupowanie listy, pozycja i sąsiedzi, wybór wiadomości dla działań i etykiety folderów                                                                         |
| `src/queries.ts`            | skrzynki, foldery, lista, rozmowa, szczegóły i wiadomość z TanStack Query (klucze i czasy jak w przeglądarce) oraz działania zbiorcze                                                 |
| `src/selection.ts`          | czyste funkcje zaznaczania: numery wiadomości, przełączanie wiersza i wybór w arkuszu „Oznacz jako”                                                                                   |
| `src/use-selection.ts`      | zaznaczenie na liście: znika po zmianie folderu albo wyszukiwania i po „Wstecz” na Androidzie                                                                                         |
| `src/message-actions.ts`    | działania na wiadomościach z komunikatem i „Cofnij”, wspólne dla listy, szukania i otwartej wiadomości                                                                                |
| `src/move-draft.ts`         | przenoszenie wersji roboczej i jej plików między skrzynkami bez zależności od React Native                                                                                            |
| `src/send-queue.ts`         | czysta kolejka wiadomości, które czekają na „Cofnij”                                                                                                                                  |
| `src/outbox.tsx`            | wysyłanie po zamknięciu okna pisania (`useOutbox()`): szkic na czas czekania, cofnięcie, powrót po błędzie                                                                            |
| `src/files.ts`              | podgląd załącznika, adres miniatury, wybór plików i zdjęć oraz usuwanie ich kopii z telefonu                                                                                          |
| `src/message-html.ts`       | czyszczenie HTML wiadomości i decyzja, co zrobić z dotkniętym adresem                                                                                                                 |
| `src/parts/HtmlMessage.tsx` | odizolowany widok strony z treścią HTML                                                                                                                                               |
| `src/parts/MessageText.tsx` | wiadomość bez HTML ze zwiniętą historią                                                                                                                                               |
| `src/parts/Attachments.tsx` | kafelki załączników w wiadomości i przy pisaniu                                                                                                                                       |
| `src/parts/`                | wiersze folderów i list, pola formularzy, paski działań i zaznaczania, przełączanie skrzynek                                                                                          |
| `src/screens/`              | zakładki `Messages`, `Folders` i `Settings` (`Tabs`) oraz ekrany nad nimi: `MessageView`, `Contact`, `Search`, `Compose`, `AddAccount`, `Mailbox` i `FolderName`                      |

## Ekrany

- **Wiadomości:** lista otwartego folderu albo „Wszystkie skrzynki” (Odebrane wszystkich skrzynek osoby przy co najmniej dwóch skrzynkach, z nazwą skrzynki przy temacie i osobnym komunikatem dla skrzynki, która nie odpowiedziała; przy włączonym grupowaniu i poza Wersjami roboczymi jako rozmowy z licznikiem), z nagłówkami grup (`SectionList`, bez zwijania i bez przyklejania, bo przyklejony nagłówek wymaga białego pasa na szklanej karcie), spinaczem i gwiazdką przy temacie, starsze doczytują się przy przewijaniu, pociągnięcie odświeża (także z włączonym filtrem). Przycisk „Widok listy” obok „Szukaj” i „Napisz” otwiera arkusz `ListViewSheet` z filtrami (`useSearch` z `filteredSearch`, bez jednoczesnego wywołania `useMessages`) i wyborem grupowania (`listGrouping` zapamiętane na urządzeniu; filtr nie jest zapisywany). Przytrzymany wiersz włącza zaznaczanie: następne dotknięcia dodają i odejmują wiersze (rozmowa to jeden wiersz ze wszystkimi swoimi wiadomościami z folderu), nagłówek pokazuje ich liczbę i „Zaznacz wszystkie” (tylko wczytane z aktywnej listy albo filtru), zmiana filtru czyści zaznaczenie, a zakładki na dole zastępują „Archiwizuj”, „Przenieś”, „Oznacz” i „Usuń”. Na wspólnej liście „Przenieś” działa, gdy zaznaczone wiadomości są z jednej skrzynki, a działania na kilku skrzynkach pokazują osobny komunikat i „Cofnij” dla każdej z nich.
- **Szukanie:** wyszukiwanie w otwartym folderze albo we wszystkich skrzynkach na serwerze poczty z obsługą warunków (`od:`, `do:`, `temat:`, `ma:załącznik`, `jest:`, `po:`, `przed:`) i podpowiedziami w pustym stanie, bez zapisywania historii. Przy włączonym grupowaniu wyniki też układają się w rozmowy, a grupy dat pokazują się tylko wtedy, gdy `listGrouping` ma wartość `"date"` (w przeciwnym razie wyniki są bez grup, żeby nie powtarzać nadawcy z zapytania). Zaznaczanie działa tak samo jak na liście.
- **Foldery:** odpowiednik paska bocznego: skrzynka z przełącznikiem (przy co najmniej dwóch skrzynkach pierwszą opcją jest „Wszystkie skrzynki”), foldery systemowe i drzewo folderów osoby z licznikami, a w nagłówku „Nowy folder”. Przy otwartych „Wszystkich skrzynkach” pokazuje „Odebrane” z sumą nieprzeczytanych i sekcję „Skrzynki” z przejściem do każdej skrzynki, bez przycisku „Nowy folder”. Przytrzymany folder otwiera arkusz (`parts/FolderSheet.tsx`) z tymi samymi działaniami co menu w przeglądarce. Nazwę podaje się na osobnym ekranie `FolderName`, bo klawiatura zasłoniłaby pole w arkuszu.
- **Wiadomość:** w rozmowie pasek z przejściem do starszej i nowszej wiadomości oraz przyciskiem „2 z 5 w rozmowie”, który otwiera arkusz „Rozmowa” ze wszystkimi wiadomościami od najstarszej do najnowszej (także z innych folderów, np. Wysłane). W nagłówku archiwizowanie, gwiazdka i menu „Więcej” (oryginalne kolory, nieprzeczytane dla otwartej wiadomości i „Szczegóły wiadomości” z werdyktem sprawdzenia nadawcy, SPF/DKIM/DMARC i nagłówkami, bez źródła i pliku `.eml`). Na dole odpowiedź, odpowiedź wszystkim, przekazanie, przeniesienie, usunięcie i wypisanie z listy mailingowej; w wersji roboczej przycisk „Pisz dalej” otwiera edycję i pokazuje też UDW. Archiwizowanie, przeniesienie i usunięcie zamykają wiadomość od razu, a „Cofnij” jest w komunikacie nad listą. Dotyczą całej rozmowy w jej folderze wejścia, a po przejściu strzałką do innego folderu tylko tej jednej wiadomości. Otwarcie oznacza jako przeczytane wszystkie nieprzeczytane wiadomości grupy w jej folderze. Załączniki to kafelki z miniaturą zdjęcia albo ikoną rodzaju pliku; dotknięty otwiera się w podglądzie iPhone'a albo w aplikacji, którą wskaże Android. Usunięcie na stałe (z Kosza albo bez Kosza) wymaga potwierdzenia.
- **Karta kontaktu (`Contact`):** otwiera się po dotknięciu nadawcy w `MessageView` i pokazuje ostatnie wiadomości, wiadomości z załącznikami oraz inne osoby z tej samej firmy z akcjami „Napisz” i „Wszystkie wiadomości” (przechodzi do `Search` z gotowym zapytaniem). Wyniki zostają wyłącznie w pamięci aplikacji (TanStack Query), bez zapisu w telefonie.
- **Pisanie:** zwykły tekst (wersja robocza z komputera zachowuje formatowanie, dopóki ktoś nie zmieni jej treści), podpis skrzynki jako zwykły tekst (zwykły podpis zmienia się na ekranie `Mailbox`, a podpis z formatowaniem w przeglądarce albo na komputerze), w nowej wiadomości i zapisanej wersji roboczej przy co najmniej dwóch skrzynkach wiersz „Od” otwiera arkusz „Wyślij z” (zapisana wersja razem z plikami trafia najpierw do nowej skrzynki, a potem znika ze starej; w odpowiedzi i przekazaniu nadawca jest stały), pola odbiorców z podpowiedziami i osobnymi adresami jak w przeglądarce, DW i UDW, pliki, zdjęcia z galerii i z aparatu, razem do 25 MB, na takich samych kafelkach z krzyżykiem. Autozapisu nie ma; wyjście ze zmianami pyta o „Zapisz wersję roboczą”, „Odrzuć” albo „Pisz dalej”. „Wyślij” od razu zamyka okno, a komunikat przez wybrany czas ma „Cofnij”. Cofnięta albo niewysłana wiadomość (np. bez internetu) wraca do okna pisania z całą treścią i powodem. Szkice trafiają wyłącznie na serwer poczty (IMAP), nigdy do pamięci telefonu.
- **Dodawanie skrzynki:** te same podpowiedzi serwerów co w przeglądarce (`detectProvider`, `guessServers`).
- **Skrzynka (`Mailbox`):** zmiana nazwy nadawcy i zwykłego podpisu (podpis z formatowaniem zostaje tylko do odczytu z informacją o edycji w przeglądarce albo na komputerze, a zapis pomija pole `signature`), podgląd danych połączenia i odłączanie skrzynki po wysłaniu wiadomości czekających na „Cofnij”.
- **Ustawienia:** wygląd, poczta (przełącznik „Grupuj w rozmowy”, domyślnie włączony, i „Cofanie wysyłki”, domyślnie 5 s), skrzynki (z przyciskiem ustawień skrzynki dla osób z uprawnieniem pisania albo zarządzania skrzynkami), konto z wersją aplikacji i wylogowanie.

Powiadomień push o nowej poczcie nie ma, bo serwer nie czyta skrzynek w tle.

## Zasady

- **Poczta tylko w pamięci aplikacji (ADR-0124).** Nie zapisuj w telefonie wiadomości, folderów ani adresów, nie dodawaj zapisu `QueryClient` na dysk i nie wypisuj ich w logach. Zapisujemy wyłącznie token odświeżania (w sejfie systemu), wybrany wygląd i ustawienia poczty (`groupThreads`, `undoSeconds`, `listGrouping`, `allMailboxes` jako wartość tak/nie bez adresów). Wylogowanie usuwa resztę.
- **Wiadomość czekająca na „Cofnij”** leży w wersjach roboczych na serwerze poczty, a nie w pamięci telefonu. Gdy osoba wychodzi z aplikacji albo się wylogowuje, `src/outbox.tsx` wysyła ją od razu, bo system może zatrzymać aplikację i wiadomość nigdy by nie wyszła. Nie dodawaj tu opóźnień, które to przeżyją.
- **Komunikaty** pokazuj przez `useToast` z `@monorise-team/mobile/ui`. Zasłania je ekran otwarty jako `fullScreenModal`, więc błąd w takim ekranie pokazuj w nim samym. Przed otwarciem arkusza (`Sheet`) schowaj klawiaturę (`Keyboard.dismiss()`), bo po zamknięciu wróciłaby na ekran.
- **Pliki idą tylko przez `src/files.ts`.** Podgląd telefonu czyta z dysku, więc otwarty załącznik ma kopię w pamięci podręcznej aplikacji do następnego otwarcia, startu albo wylogowania (`clearFiles`). Wybrane pliki trzymamy w pamięci, a kopie po bibliotekach Expo usuwamy zaraz po odczycie. Nowa biblioteka, która zostawia pliki, wymaga dopisania jej folderu do `PICKED`.
- **Miniatury** powstają w pamięci jako adres `data:` (`pictureUri`), nigdy z pliku na dysku. Same pobierają się tylko do 10 MB na wiadomość (`pictureThumbnails`), a pobraną zawartość przez 2 minuty bierze też podgląd (`fileQuery`).
- **Zdjęcia zapisujemy od nowa** jako JPEG do 2048 px: iPhone robi HEIC, którego wiele komputerów nie otworzy, a oryginał zdradza miejsce zrobienia. Kto chce wysłać oryginał, dodaje go przez „Pliki”.
- **Formularz z plikiem** składa Expo, a nie React Native: `{ uri }` w nim nie działa, tylko obiekt z `name`, `type` i `bytes()`.
- **HTML wiadomości ma cztery osłony** i żadnej nie wolno zdjąć:
  1. `cleanMessageHtml` przepisuje wiadomość od nowa i przepuszcza tylko znane znaczniki, atrybuty i adresy. DOMPurify z przeglądarki potrzebuje DOM, którego React Native nie ma.
  2. Strona z `messagePage` (`@aven/client/display`) ma CSP `default-src 'none'`.
  3. Widok strony działa bez JavaScriptu, ciasteczek, pamięci na dysku i dostępu do plików.
  4. `linkTarget` nie pozwala stronie przejść gdziekolwiek: adresy `http(s)` i `tel` otwiera telefon, `mailto` otwiera pisanie, a reszta (np. `intent:`) nic nie robi. `originWhitelist` musi zostać `["*"]`, bo inaczej biblioteka sama otwiera adresy spoza listy.
- **Szerokie newslettery** zwężają się do ekranu: `cleanMessageHtml` zamienia stałe szerokości powyżej 320 px na `100%`, a `messagePage` z `target: "phone"` pilnuje tabel i bloków. Style strony muszą ustępować stylom nadawcy (dlatego `:where(a[href])`), inaczej znika np. biały napis na kolorowym przycisku.
- **Treść leży wprost na karcie:** widok strony jest przezroczysty, a kolory dopasowuje `cleanMessageHtml` z `mode`. Bez `mode` („Oryginalne kolory”) to biała kartka. Zasady są w [`message-content.md`](message-content.md).
- **Obrazy z internetu** dopiero po „Pokaż obrazy” i tylko przez HTTPS. Bez zgody adresu obrazu nie ma nawet w stronie.
- **Podejrzane linki** zbiera osobny przebieg `htmlparser2` w `src/link-check.ts` i przekazuje do wspólnych reguł z `@aven/client/display`. `HtmlMessage.tsx` wyświetla ten sam baner ostrzegawczy nad treścią, a `openLink` przed otwarciem podejrzanego adresu pyta przez `Alert.alert` („Otworzyć ten link?”).
- To, co wolno osobie, sprawdza serwer. Telefon tylko chowa akcje według `capabilities`.
- Teksty, daty, szkice odpowiedzi i komunikaty błędów bierz z `@aven/client/display`, tak jak przeglądarka i komputer. Nową wspólną logikę dodawaj tam, a nie w jednej z aplikacji.
- Ikony importuj pojedynczo z `lucide-react-native/icons/<nazwa>`; główna paczka dołączyłaby cały zestaw.

## Logowanie kodem QR

Na nowym telefonie Jan wybiera „Zaloguj kodem QR” i skanuje kod z komputera, na którym ma już otwarte konto Monorise (ADR-0126). Hasła nie wpisuje: na komputerze podaje numer z telefonu, a na telefonie wybiera „Kontynuuj”. Skaner i sprawdzenie kodu są w `@monorise-team/mobile/scanner` i `@monorise-team/auth/app`.

- iPhone pyta o aparat dopiero po stuknięciu przycisku. Android przy skanowaniu nie pyta, bo skanuje aplikacja Google; o zgodę prosi dopiero „Zrób zdjęcie”. Napis przy zgodzie musi być ten sam w `expo-camera` i `expo-image-picker` (`app.config.ts`).
- W symulatorze iPhone'a przycisk jest, ale skaner się nie otworzy. Na emulatorze Androida bez usług Google przycisku nie ma. Skanowanie sprawdzaj na prawdziwym telefonie.

## Praca nad aplikacją

- Uruchomienie: `pnpm dev`, serwer poczty do testów i Core lokalnie, potem `pnpm dev:mobile`. Symulator łączy się z `http://127.0.0.1:3000`, a odbiorcą tokenu jest `http://aven.localhost:3000`.
- Symulator iPhone'a (Xcode i CocoaPods): w `apps/mobile` `pnpm exec expo prebuild --platform ios`, potem `pnpm exec expo run:ios`. Katalogi `ios/` i `android/` nie trafiają do repozytorium.
- Emulator Androida (Android Studio z SDK, a w terminalu `ANDROID_HOME` i `JAVA_HOME` z Android Studio): `adb reverse tcp:<port> tcp:<port>` dla portów 3000, 3100, 3200 i portu Metro, po każdym uruchomieniu emulatora od nowa, a potem w `apps/mobile` `pnpm exec expo run:android`.
- Po dodaniu paczki z kodem natywnym zbuduj aplikację od nowa na obu systemach; samo odświeżenie nie wystarczy.
- Właściwości `WebView` podawaj w typie z części natywnej. Przykład: `dataDetectorTypes` musi być listą, bo sam tekst na iPhonie działa, a na Androidzie zamyka aplikację.
- Gdy trwa budowa natywna, Metro pokazuje u góry pasek „Refreshing…”, który przykrywa nagłówek i przechwytuje dotknięcia. To narzędzie deweloperskie, a nie błąd aplikacji.
- Zmianę wyglądu i każdą zmianę w treści HTML sprawdź na obu systemach, w trybie jasnym i ciemnym. Eksport kodu (`pnpm build`) nie wykrywa różnic między widokami stron iOS i Androida.
- `pnpm test` w `apps/mobile` sprawdza czyszczenie HTML, adresy, ustawienia urządzenia, logikę rozmów, zaznaczanie i kolejkę wysyłania. Nowy przypadek ataku dopisz do `test/message-html.test.ts`.

## Token zamiast sesji

- Telefon loguje się klientem `avenmail-mobile` (`MOBILE_CLIENT_ID` w `@aven/contracts`) i wysyła token w nagłówku `Authorization`.
- Profil osoby i firmy czyta wprost z Core API (`GET /core/v1/me`), a możliwości z `GET /api/v1/me/capabilities`. `GET /api/v1/me` działa tylko w sesji przeglądarki.
- Nowa trasa dla telefonu musi działać z tokenem Bearer. Nie opieraj jej na `caller.session`.
- Blokadę wersji z luką (`X-Monorise-Client`, `AVEN_MOBILE_MIN_VERSION`) opisuje [`api.md`](api.md).
