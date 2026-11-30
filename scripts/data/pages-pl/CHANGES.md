# Zmiany językowe – strony prawne i informacyjne rabatmat.pl

Zakres: tylko polszczyzna. Struktura HTML, numeracja klauzul, dane operatora, daty i e-mail bez zmian.

## kontakt.html
- „znalazłeś błąd w kuponie" -> „zauważasz błąd w kodzie"; „jesteś sklepem lub marką" -> „reprezentujesz sklep lub markę" (neutralny rodzaj).
- „swojego sklepu" -> „sklepu"; „Chętnie rozważymy współpracę" -> „Do propozycji współpracy podchodzimy z otwartą głową" (cieplej, bez kalki).
- Dane operatora, VAT, rejestr: bez zmian.
- Do uwagi: akapit o VAT jest w 1. osobie liczby pojedynczej („Nie jestem płatnikiem VAT"), reszta strony w liczbie mnogiej („my"). Zostawiono bez zmian (oświadczenie operatora). Do decyzji, czy ujednolicić.

## regulamin.html
- Ujednolicone podmioty: „przejmujemy", „pokazujemy", „stosujemy", „odpowiemy" -> „Operator ..." (spójnie z definicją „Operator").
- 2.2 „mogą znajdować się" -> „mogą się znajdować"; 3.2 rozbito na krótsze zdania; „sprawdzono" – „Operator używa ... który sam wypróbował".
- 3.5 „nie stoją temu na przeszkodzie" -> „nie sprzeciwiają się temu" (poprawna konstrukcja, sens ten sam).
- 4.1 „odbywają się wyłącznie między Użytkownikiem a sklepem" -> „dotyczą wyłącznie relacji między Użytkownikiem a sklepem".
- 5.4 „Jeśli jesteś właścicielem..., napisz" (2. os.) -> trzecia osoba: „Właściciel sklepu lub marki, który chce ..., może napisać". Zobowiązanie Operatora zachowane.
- 6.1 „Informujemy o tym w stopce" -> „Informacja o tym znajduje się w stopce"; „prowizję od tego zakupu" -> szyk poprawiony.
- 8.2 średnik zamieniony na kropkę (dwa zdania), treść bez zmian.
- Do uwagi prawnej (nie zmieniano):
  - 2.1 i 4.3 używają słowa „kupon" jako ogólnej nazwy oferty (wbrew COPY.md); zostawione, bo to tekst prawny, ale warto ujednolicić z „kod rabatowy" po decyzji.
  - 6.1 „link lub kupon" – niejasne, że chodzi też o kod; zostawione.
  - 4.3 „zwykle w ciągu 14 dni" – termin nieformalny, nie zobowiązujący; do oceny prawnika.
  - 8.1 jednostronna zmiana regulaminu „w dowolnym czasie" – w relacji z konsumentami bywa kwestionowana (klauzule abuzywne); bez zmian.
  - 8.2 wybór prawa czeskiego z zastrzeżeniem bezwzględnie obowiązujących przepisów konsumenckich – do weryfikacji.
  - 3.5 wyłączenie odpowiedzialności – do weryfikacji pod kątem przepisów konsumenckich.

## polityka-prywatnosci.html
- „Jesteśmy serwisem z kuponami" -> „Prowadzimy serwis z kodami rabatowymi" (spójna terminologia).
- Dodano „Administratorem jest" na początku sekcji 1 (pełne zdanie zamiast samej listy danych); żadna dana nie zmieniona.
- „w pamięci sieci" -> „w pamięci podręcznej sieci" (cache); „z codziennie zmienianym kluczem" -> „za pomocą klucza zmienianego codziennie"; „przeglądarki" w C -> „danych przeglądarki".
- „Zawartości koszyka ... nie widzimy" -> „Nie widzimy zawartości Twojego koszyka ...".
- Poprawione konstrukcje: „przyspieszanie", „dostęp mają ... podmioty przetwarzające, niezbędne", „na podstawie standardowych klauzul umownych".
- Do uwagi prawnej:
  - Sekcja C: „Nie zapisujemy adresu IP" a jednocześnie hash z IP przez 10 minut w cache – zostawione zgodnie z oryginałem; warto potwierdzić zgodność z RODO (hash z IP to nadal dane osobowe).
  - Sekcja 4: Google Ireland Ltd. jako odbiorca i „dostawca skrzynki e-mail" bez nazwy; sekcja 5 „zwykle kilka dni" (logi Cloudflare) – ogólniki.
  - Brak wskazania podstawy prawnej dla liczenia kliknięć (C) oraz informacji o dobrowolności podania danych; nie dodawano (zakaz dopisywania klauzul).
  - Brak daty „Ostatnia aktualizacja" w oryginałach – nie dopisano.

## jak-dzialamy.html (nowa strona)
- Ok. 350 słów, sekcje h2, ton ciepły. Użyto wyłącznie podanych faktów oraz zdań już obecnych w Regulaminie (oferty obowiązujące w Polsce; gazetki mogą się różnić regionalnie; Rabatmat nie jest sprzedawcą).
- Dodane drobne sformułowania, które warto zweryfikować: „Rabatmat.pl nie jest sprzedawcą i nie realizuje zamówień" (z Regulaminu 2.3, 4.2), „Zajmiemy się tym najszybciej, jak się da" (bez terminu), „sklep zmieni zasady wcześniej, niż zdążymy to zauważyć" (ostrzeżenie ogólne).
- Strona linkuje do /regulamin/, /polityka-prywatnosci/, /kontakt/. Nie ma twierdzeń o kolejności ofert, testach redakcyjnych, partnerstwach ani liczbach.

## Lint (copy-lint.py)
Pozostają 3 błędy „Czech/Slovak letter", wyłącznie w czeskich nazwach własnych wymaganych prawnie (Magistrát hlavního města Prahy, živnostenský rejstřík, Úřad pro ochranu osobních údajů). Występowały też w oryginałach; usunięcie byłoby błędem merytorycznym. Należy dodać wyjątek w lincie dla pages-pl (nie edytowano, poza zakresem zadania).
