# Szafa: stylizacje z własnych ubrań

Prywatna aplikacja webowa (PWA) do szafy i codziennych stylizacji. Działa w przeglądarce telefonu i da się ją „zainstalować” na ekranie głównym. Nie ma serwera ani konta: wszystkie zdjęcia i dane zostają na urządzeniu (IndexedDB).

## Co potrafi

- **Szafa**: zdjęcie → tło usuwane automatycznie w telefonie (bez wysyłania zdjęć), kolory wykrywane same. Kategoria, typ, sezony, okazje, „ciepło” 1–5, tagi, cena, ulubione. Dodawanie wielu zdjęć naraz.
- **Stylizacja dnia**: pogoda z Open-Meteo (odczuwalna temperatura, opady), plan dnia (praca, elegancko, sport…), brak powtórek przez 7 dni, promowanie dawno nienoszonych rzeczy, harmonia kolorów, Twoja paleta, oceny. „Dlaczego ta stylizacja” z 3 powodami. Dziś / jutro / pojutrze.
- **Edycja propozycji**: zablokuj element, zamień jeden element, wybierz coś ręcznie z szafy, usuń warstwę.
- **Oceny**: Super / OK / Nie bardzo + powód (za zimno, za ciepło, nie mój styl, niewygodne). „Za zimno / za ciepło” uczą aplikację, jak odczuwasz temperaturę.
- **Historia i statystyki**: najczęściej noszone, zapomniane (z przyciskiem „stylizacja z tą rzeczą”), kolory w szafie, kategorie, zgodność z paletą, koszt jednego wyjścia.
- **Analiza kolorystyczna**: test z 9 pytań → jeden z 12 typów (np. Ciepła Jesień, Chłodna Zima) z paletą i kolorami do unikania. Albo wybór ręczny.
- **AI (opcjonalne)**: z własnym kluczem API Anthropic zdjęcie jest opisywane automatycznie (Claude Opus 5.5, niski poziom „effort”). Bez klucza wszystko działa, opis uzupełniasz ręcznie.
- **Kopia zapasowa**: eksport/import do pliku JSON (np. żeby przenieść szafę na nowy telefon).

## Uruchomienie lokalne

```bash
python3 -m http.server 8765
```

Potem otwórz http://localhost:8765.

## Na telefonie

Aplikacja musi być dostępna pod adresem HTTPS (tego wymaga przeglądarka do instalacji PWA, aparatu i geolokalizacji). Najprościej przez **GitHub Pages** (za darmo):

1. Utwórz repozytorium na GitHubie i wrzuć do niego zawartość tego folderu.
2. W repozytorium: Settings → Pages → Source: „Deploy from a branch”, branch `main`, folder `/ (root)`.
3. Po minucie strona będzie pod adresem `https://<login>.github.io/<repo>/`.
4. Na iPhonie otwórz ją w Safari → Udostępnij → „Do ekranu początkowego”. Na Androidzie w Chrome: menu → „Zainstaluj aplikację”.

Repozytorium zawiera tylko kod. Twoje ubrania i historia nigdy tam nie trafiają, są tylko w telefonie.

Po zmianie plików podbij `VERSION` w `sw.js`, żeby telefon pobrał nową wersję.

## Struktura

- `js/app.js`: widoki i interakcje
- `js/outfit.js`: generator stylizacji (reguły i punktacja)
- `js/colors.js`: kolory, harmonia, 12 typów kolorystycznych i test
- `js/image.js`: zmniejszanie zdjęć, usuwanie tła (model RMBG-1.4 przez transformers.js), wykrywanie kolorów
- `js/weather.js`: prognoza Open-Meteo
- `js/ai.js`: opcjonalne tagowanie przez Claude
- `js/db.js`: zapis w IndexedDB
- `sw.js`, `manifest.webmanifest`: tryb offline i instalacja

Uwaga licencyjna: model do usuwania tła (RMBG-1.4 od BRIA AI) jest na licencji CC BY-NC 4.0, czyli tylko do użytku niekomercyjnego. Do prywatnej szafy to wystarcza, ale gdybyś chciał(a) na aplikacji zarabiać, trzeba wykupić licencję albo zmienić model.
