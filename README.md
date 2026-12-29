# Habits

**Nawyki, timery i statystyki na Twoim własnym serwerze.** Jedno kliknięcie na telefonie zapisuje szklankę wody, timer odlicza czytanie, a wykresy pokazują, czy to do czegoś prowadzi. Dane leżą w Twojej bazie, bez konta w cudzej chmurze.

![Ekran główny: kafelki nawyków, wynik dnia, ranking i kalendarz](docs/komputer.png)

## Co potrafi

- **Różne nawyki.** Zrobione lub nie, ilość (szklanki, kilometry, pompki) albo czas z timerem, który liczy także po zamknięciu aplikacji.
- **Cele na dzień, tydzień, miesiąc i rok.** Przy celu rocznym, np. 1000 km na rowerze, od razu widać wymóg na ten miesiąc i to, czy jesteś przed planem, czy za nim.
- **Złe nawyki i liczniki przerwy.** Kiedy ostatnio, jak często i ile brakuje do rekordu.
- **Statystyki, które rosną razem z historią.** Serie, rekordy, kalendarz, trendy, porównanie lat i powiązania między nawykami.
- **Telefon i komputer.** Instaluje się jako ikona (PWA), działa bez internetu i sama wysyła zmiany, gdy wróci połączenie. Na iPhonie jest też widget przez darmową aplikację Scriptable.
- **Prywatność.** Jedno konto na hasło, limit prób logowania, żadnych zewnętrznych skryptów ani śledzenia. Kopię wszystkich danych pobierzesz jednym kliknięciem.

![Statystyki licznika przerwy: każdy pomiar jako punkt i linia kolejnych rekordów](docs/statystyki.png)

<img src="docs/telefon.png" alt="Ekran główny na telefonie" width="300">

Dane na zrzutach są przykładowe. Interfejs jest po polsku.

## Technicznie

Czysty PHP, MariaDB i JavaScript bez frameworków. Nie ma Composera, npm, Dockera ani budowania: wgrywasz pliki na zwykły hosting i otwierasz stronę.

> **In English:** a self-hosted habit tracker in plain PHP, MariaDB and vanilla JavaScript. It has timers, yearly goals, offline support (PWA) and detailed statistics, with no dependencies and no build step. The interface is in Polish. MIT licensed.

Wymagania: PHP 8.0+ (pdo_mysql, mbstring), MariaDB lub MySQL, HTTPS. Bez Composera, Node i zewnętrznych bibliotek.

## Instalacja

1. W panelu hostingu utwórz pustą bazę MariaDB i włącz certyfikat SSL dla domeny.
2. Wgraj **zawartość** folderu `app` do katalogu domeny, razem z ukrytymi plikami `.htaccess` (jest też w `lib/`). Jeśli hosting ma tam swój plik startowy `index.php` lub `index.html`, usuń go.
3. Od razu otwórz adres strony. Pojawi się instalator: przepisz kod z pliku `lib/kod-instalacji.php`, który powstanie na serwerze, podaj dane bazy i wymyśl hasło do aplikacji. Tabele założą się same, a instalator potem się zablokuje.
4. Sprawdź, że `https://twoja-domena/lib/schema.sql` zwraca błąd 403. Jeśli widać treść pliku, hosting nie obsługuje `.htaccess` (np. czysty nginx) i trzeba zablokować `lib/` w panelu.

## Ikona na telefonie i komputerze

- Android i Chrome/Edge na komputerze: Ustawienia w aplikacji, przycisk „Zainstaluj”. Na Androidzie przytrzymanie ikony pokazuje skróty „Włącz timer”, „Nawyki na dziś” i „Statystyki”.
- iPhone: Safari, Udostępnij, „Do ekranu początkowego”.

## Widget na iPhonie

Ustawienia, „Ustaw widget” prowadzi krok po kroku. Widget działa w darmowej aplikacji Scriptable (iOS 17 lub nowszy) i dodaje wpis przyciskiem „+” bez otwierania aplikacji.

- W polu „Parameter” widgetu wpisz nazwę nawyku albo kilka po przecinku. Możesz mieć wiele widgetów z tym samym skryptem.
- Stan z innych urządzeń pojawia się po odświeżeniu widgetu przez iOS, zwykle co kilkanaście minut lub rzadziej. Po kliknięciu „+” od razu.
- Dodanie wymaga internetu. Pomyłkę usuniesz w aplikacji, na liście wpisów.
- Skrypt zawiera klucz, który pozwala tylko widzieć dzisiejszy stan i dodawać wpisy. Wyłącza go „Wyłącz widget”, zmiana hasła i „Wyloguj inne urządzenia”. Potem trzeba utworzyć nowy skrypt.

## Aktualizacja

Wgraj nowe pliki na stare. `config.php` zostaje nietknięty, a baza zaktualizuje się sama przy pierwszym otwarciu i zachowa dane. Otwarte telefony i komputery same przełączą się na nową wersję.

## Kopia i hasło

- Ustawienia, „Pobierz kopię”: plik JSON ze wszystkim, który można wczytać z powrotem.
- Zapomniane hasło: dopisz w `config.php` wiersz `'reset_password' => 'nowe hasło',`, zaloguj się nim i usuń wiersz. Wszystkie urządzenia zostaną wylogowane. Każde hasło awaryjne działa tylko raz.
- Logowanie wygasa po 90 dniach nieużywania i najpóźniej po roku. Po wylogowaniu dane znikają z urządzenia, gdy połączy się ono z serwerem.
- Po 8 błędnych hasłach logowanie blokuje się na 15 minut. Urządzenie, na którym już się logowałeś, ma osobny limit, więc cudze próby go nie zablokują.

## Złe nawyki i liczniki przerwy

- **Zły nawyk** (np. papierosy): „+” zapisuje wpis z bieżącą godziną. Inną godzinę, ilość lub dzień ustawisz po kliknięciu kafelka.
- **Licznik przerwy** (np. bez alkoholu): start i stop zapisują pomiar. Miejsce w rankingu porównuje trwający pomiar z zakończonymi. Pomiar liczy się raz, w roku, w którym się zaczął, ale jego czas („Łącznie” w tabeli „Rok po roku”) dzieli się między lata o północy w Sylwestra.
- Złe nawyki są domyślnie ukryte na ekranie głównym.
- Oba typy nie wchodzą do wyniku dnia ani do rankingu nawyków.
- Przeniesienie licznika do archiwum kończy trwający pomiar.

## Wpisy z godziną

Każde dodanie ilości lub czasu zapisuje się z godziną. Listę widać po kliknięciu kafelka (wybrany dzień) i w statystykach nawyku. Tam też usuniesz wpis albo dodasz go z inną godziną. „−” zmniejsza najnowszy wpis. Wpisy sprzed tej funkcji są oznaczone „bez godziny”.

## Wykresy nawyków

W statystykach każdego nawyku wykresy pojawiają się same, gdy mają z czego powstać. Karta „Wkrótce” podaje, od którego dnia pokażą się następne.

- Od pierwszych dni: „Dziś na tle zwykłego dnia”, „Oś doby”, „Rekordy”, a przy złych nawykach także długość przerw i odstęp między wpisami. Do porównań nie wchodzi pierwszy dzień, bo zwykle jest niepełny.
- Od 8. dnia „Tydzień w pigułce”, po dwóch tygodniach „Trend”, od drugiego miesiąca „Wyścig miesięcy”.
- „Powiązania” potrzebują co najmniej 14 dni i pokazują się tylko wtedy, gdy różnicę trudno uznać za przypadek. Mówią, co idzie w parze, a nie co jest przyczyną.
- Wykresy z godzinami biorą pod uwagę tylko wpisy z zapisaną godziną.

## Licznik zajrzeń

Ustawienia pokazują, ile razy aplikacja została otwarta, razem na telefonie i komputerze. Liczy się otwarcie i powrót po przerwie dłuższej niż 5 minut. Widget się nie liczy. Liczby są w tabeli `visits`, po jednym wierszu na dzień, i wchodzą do kopii JSON.

## Cel roczny i porównanie lat

- Karta celu pokazuje zapas albo stratę względem planu (ilość, procent, dni), a po przekroczeniu celu, o ile jest ponad nim. Plan to cel rozłożony równo na każdy dzień. Trwający dzień nie robi straty, póki się nie skończy.
- Wykresy celu: „Droga do celu” z prognozą, „Zapas względem planu”, „Taśma miesięcy”, tabela „Miesiąc do miesiąca”, „Niebo wpisów” i „Co wyjdzie na koniec roku”. Gdy nawyk ma cele w kilku latach, rok wybiera się w karcie celu.
- „Rok do roku” działa dla każdego nawyku i złego nawyku, także bez celu. Pojawia się, gdy są wpisy z co najmniej dwóch lat.
- Historię sprzed początku śledzenia widać na wykresach, ale nie liczy się do celu, serii ani skuteczności.

## Wykresy licznika przerwy

Pojawiają się od dziesiątego zakończonego pomiaru; taśma czasu i mapa miesięcy, gdy historia ma ponad 60 dni, a wyścig lat od drugiego roku. Najechanie myszą albo dotknięcie wykresu pokazuje szczegóły.

W edycji licznika, w polu „Liczba pomiarów”, wybierasz „Im mniej, tym lepiej” (domyślnie, np. bez alkoholu) albo „Im więcej, tym lepiej” (np. sauna). Od tego zależą kolory mapy miesięcy i opis wyścigu lat.

## Co widać na ekranie głównym

Każdy nawyk i licznik ma przełącznik „Na głównym” w zakładce Nawyki (i w edycji). Ukryte odsłania link „Pokaż wszystkie”, a po wyjściu z aplikacji chowają się znowu. Ukrycie nie zmienia wyników ani statystyk.

## Jak liczone są wyniki

- Wynik dnia obejmuje nawyki codzienne i w wybrane dni. Tygodniowe, miesięczne i roczne mają własne liczniki.
- Trwający dzień, tydzień lub miesiąc nie obniża skuteczności, dopóki cel da się jeszcze osiągnąć.
- Cel „X razy w miesiącu” obowiązuje od razu w pełnej wysokości, za cały miesiąc kalendarzowy. Gdy nawyk rusza tak późno, że celu nie da się już zrobić, ten miesiąc nie psuje serii ani skuteczności.
- „Ilość na jeden raz” to ilość, którą trzeba uzbierać jednego dnia, żeby zaliczyć jeden raz.
- Zmiana celu działa od dziś, chyba że wybierzesz „W całej historii”.
- Cel roczny: brakująca liczba dzielona jest co miesiąc po równo na pozostałe miesiące. Kto nadrabia, ma potem mniejszy wymóg, kto zalega, większy.

## Pliki

`api.php` (API), `lib/` (baza, logowanie, zapis), `js/logic.js` (obliczenia), `js/store.js` (praca offline i synchronizacja), `js/app.js`, `js/editor.js`, `js/stats.js`, `js/track.js`, `js/visits.js` (ekrany), `js/*charts.js` (wykresy), `js/dates.js` (pola dat), `js/ui.js` (wspólne elementy), `lib/widget.php` i `js/widget.js` (widget), `sw.php` (tryb offline).

## Licencja

[MIT](LICENSE). Możesz używać, zmieniać i rozpowszechniać.
