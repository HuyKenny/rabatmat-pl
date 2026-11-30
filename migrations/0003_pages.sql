-- Info and legal pages for Rabatmat.pl (copied from kuponmat.sk, rewritten in Polish).
-- UWAGA: polskie sformułowania wymagają kontroli prawnej przed uruchomieniem (nie stanowią porady prawnej).
-- Dane operatora jak na kuponmat.sk / spiny.sk (kenny-fakturacni-udaje).
INSERT INTO pages (market, slug, title, body_html, seo_title, seo_description, kind, noindex, status, created_at, updated_at) VALUES ('pl', 'kontakt', 'Kontakt', '<p>Masz pytanie dotyczące Rabatmat.pl, znalazłeś błąd w kuponie albo jesteś sklepem lub marką i chcesz poprawić ofertę? Napisz do nas.</p>
<div class="km-contact-grid">
  <section class="km-contact-card">
    <h2>Napisz do nas</h2>
    <dl>
      <dt>E-mail</dt><dd><a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a></dd>
      <dt>Strona</dt><dd><a href="/">rabatmat.pl</a></dd>
    </dl>
  </section>
  <section class="km-contact-card">
    <h2>Operator serwisu</h2>
    <dl>
      <dt>Imię i nazwisko</dt><dd>Ha Duy Huy</dd>
      <dt>Siedziba</dt><dd>Bartákova 36, 140 00 Praha 4, Czechy</dd>
      <dt>IČO</dt><dd>07876823</dd>
      <dt>Skrytka danych (CZ)</dt><dd>dxmsrdt</dd>
    </dl>
    <p class="km-contact-note">Nie jestem płatnikiem VAT. Osoba fizyczna wpisana do czeskiego rejestru działalności gospodarczej od 6 lutego 2019 r. (Magistrát hlavního města Prahy, sygn.: UMCP3 055703/2019).</p>
  </section>
  <section class="km-contact-card">
    <h2>Dla sklepów i partnerów</h2>
    <p>Chcesz poprawić dane swojego sklepu, zaktualizować ofertę albo usunąć logo lub treść? Napisz na <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a> i podaj adres strony. Chętnie rozważymy współpracę.</p>
  </section>
</div>
<p class="km-contact-legal">Informacje o przetwarzaniu danych znajdziesz w <a href="/polityka-prywatnosci/">Polityce prywatności</a>, a zasady korzystania z serwisu w <a href="/regulamin/">Regulaminie</a>.</p>
', NULL, 'Kontakt z operatorem Rabatmat.pl — poprawki kuponów, sklepy i partnerzy.', 'info', 0, 'published', unixepoch(), unixepoch()) ON CONFLICT (market, slug) DO NOTHING;
INSERT INTO pages (market, slug, title, body_html, seo_title, seo_description, kind, noindex, status, created_at, updated_at) VALUES ('pl', 'regulamin', 'Regulamin', '<h2 id="wstep">1. Postanowienia ogólne</h2>
<p>1.1. Niniejszy regulamin określa zasady korzystania z serwisu internetowego Rabatmat.pl (dalej „Serwis”).</p>
<p>1.2. Operatorem Serwisu jest Ha Duy Huy, Bartákova 36, 140 00 Praha 4, Czechy (Republika Czeska), IČO: 07876823, osoba fizyczna wpisana do czeskiego rejestru działalności gospodarczej (živnostenský rejstřík) od 6 lutego 2019 r. (Magistrát hlavního města Prahy, sygn.: UMCP3 055703/2019), niebędąca płatnikiem VAT (dalej „Operator”).</p>
<p>1.3. Użytkownikiem jest każda osoba odwiedzająca Serwis i korzystająca z jego treści (dalej „Użytkownik”).</p>
<h2 id="usluga">2. Charakter usługi</h2>
<p>2.1. Serwis jest informacyjnym katalogiem kodów rabatowych, kuponów, ofert i akcji promocyjnych podmiotów trzecich (sklepów internetowych i usługodawców) dostępnych w Polsce.</p>
<p>2.2. W Serwisie mogą znajdować się także przeglądy gazetek promocyjnych sieci handlowych oraz cen promocyjnych wybranych produktów z tych gazetek. Gazetki i ceny przejmujemy z oficjalnych źródeł sieci.</p>
<p>2.3. Operator nie jest sprzedawcą towarów ani usługodawcą wymienionych w Serwisie i nie zawiera z Użytkownikiem żadnej umowy sprzedaży.</p>
<p>2.4. Korzystanie z Serwisu jest bezpłatne i nie wymaga rejestracji.</p>
<h2 id="odpowiedzialnosc">3. Odpowiedzialność za treści i ważność rabatów</h2>
<p>3.1. Operator pozyskuje kody rabatowe i informacje o promocjach od podmiotów partnerskich (sklepów i sieci afiliacyjnych) lub z publicznie dostępnych źródeł, w szczególności z oficjalnych stron sklepów. Pokazujemy wyłącznie oferty, które według danych sieci lub sklepu obowiązują w Polsce.</p>
<p>3.2. Operator dokłada starań, aby informacje w Serwisie były aktualne i prawidłowe, nie odpowiada jednak za ich ważność, poprawność i kompletność ani za to, że sklep zaakceptuje dany kod. Oznaczenie „zaktualizowano” wskazuje ostatnią zmianę danych w Serwisie; oznaczenie „sprawdzono” stosujemy wyłącznie przy kodzie, który sami wypróbowaliśmy, i nawet wtedy nie jest to gwarancja, że oferta nadal obowiązuje.</p>
<p>3.3. Warunki skorzystania z rabatu (minimalna wartość zamówienia, ograniczenie do marek, ważność w sklepach stacjonarnych lub online itp.) określa sklep i mogą one ulec zmianie bez uprzedzenia. W razie rozbieżności między danymi w Serwisie a danymi sklepu rozstrzygają dane sklepu.</p>
<p>3.4. Ceny i promocje z gazetek mogą się różnić w zależności od sklepu, regionu i dostępności towaru.</p>
<p>3.5. Operator nie odpowiada za szkodę poniesioną przez Użytkownika w związku z użyciem nieważnego lub zakończonego kodu rabatowego, nieprecyzyjnej ceny z gazetki albo błędu po stronie sklepu, o ile nie stoją temu na przeszkodzie bezwzględnie obowiązujące przepisy prawa.</p>
<h2 id="zakupy">4. Zakupy i reklamacje</h2>
<p>4.1. Zakup, płatność, dostawa towaru i reklamacje odbywają się wyłącznie między Użytkownikiem a sklepem.</p>
<p>4.2. Operator nie ma dostępu do danych o zamówieniach i nie może rozpatrywać reklamacji ani zwrotów towaru. Użytkownik powinien zwrócić się bezpośrednio do obsługi klienta sklepu.</p>
<p>4.3. Reklamacje dotyczące działania samego Serwisu (np. błędna informacja o kuponie) można kierować na adres <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a>. Odpowiemy w rozsądnym terminie, zwykle w ciągu 14 dni.</p>
<h2 id="prawa">5. Prawa autorskie, logo i znaki towarowe</h2>
<p>5.1. Treści Serwisu (teksty, grafika, układ, kod źródłowy) są chronione prawem autorskim Operatora lub jego partnerów.</p>
<p>5.2. Zabronione jest automatyczne pobieranie, kopiowanie lub rozpowszechnianie treści Serwisu w celach komercyjnych bez uprzedniej pisemnej zgody Operatora.</p>
<p>5.3. Nazwy, logo i znaki towarowe sklepów należą do ich właścicieli i służą w Serwisie wyłącznie do identyfikacji sklepu, którego oferty opisujemy. Wyświetlenie logo nie oznacza, że sklep popiera Serwis lub z nim współpracuje.</p>
<p>5.4. Jeśli jesteś właścicielem sklepu lub marki i chcesz zmienić albo usunąć dane, napisz na <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a>; treść bez zbędnej zwłoki poprawimy lub usuniemy.</p>
<h2 id="afiliacja">6. Program afiliacyjny</h2>
<p>6.1. Serwis korzysta z marketingu afiliacyjnego. Jeśli Użytkownik kliknie link lub kupon w Serwisie, a następnie dokona zakupu w sklepie, Operator może otrzymać prowizję od tego zakupu. Informujemy o tym w stopce Serwisu, a linki są oznaczone jako sponsorowane.</p>
<p>6.2. Cena, którą płaci Użytkownik, nie ulega przez to zmianie.</p>
<p>6.3. W Serwisie prezentujemy także sklepy i oferty bez relacji afiliacyjnej.</p>
<h2 id="dane">7. Ochrona danych osobowych i cookies</h2>
<p>7.1. Przetwarzanie danych osobowych i stosowanie plików cookies opisuje <a href="/polityka-prywatnosci/">Polityka prywatności</a>.</p>
<h2 id="koncowe">8. Postanowienia końcowe</h2>
<p>8.1. Operator może w dowolnym czasie zmienić regulamin. Nowa wersja obowiązuje od dnia opublikowania w Serwisie.</p>
<p>8.2. Stosunki prawne między Operatorem a Użytkownikiem podlegają prawu czeskiemu; nie narusza to bezwzględnie obowiązujących przepisów o ochronie konsumentów państwa, w którym Użytkownik ma miejsce zwykłego pobytu (w tym prawa polskiego).</p>
<p>8.3. Pytania dotyczące regulaminu prosimy kierować na adres <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a>.</p>
', NULL, 'Regulamin serwisu Rabatmat.pl: charakter usługi, odpowiedzialność za kupony i linki afiliacyjne.', 'legal', 0, 'published', unixepoch(), unixepoch()) ON CONFLICT (market, slug) DO NOTHING;
INSERT INTO pages (market, slug, title, body_html, seo_title, seo_description, kind, noindex, status, created_at, updated_at) VALUES ('pl', 'polityka-prywatnosci', 'Polityka prywatności', '<p>Ochrona Twojej prywatności jest dla nas ważna. Ta polityka wyjaśnia, jakie dane osobowe przetwarzamy podczas korzystania z serwisu Rabatmat.pl, w jakim celu, jak długo i jakie przysługują Ci prawa na podstawie rozporządzenia RODO (GDPR).</p>
<h2 id="administrator">1. Kto jest administratorem danych?</h2>
<p>Ha Duy Huy, Bartákova 36, 140 00 Praha 4, Czechy, IČO: 07876823. E-mail w sprawach ochrony danych: <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a>.</p>
<h2 id="cele">2. Jakie dane przetwarzamy i dlaczego?</h2>
<p>Jesteśmy serwisem z kuponami i nie sprzedajemy towarów, dlatego przetwarzamy tylko minimum danych potrzebnych do działania strony i kontaktu z Tobą. W serwisie nie ma kont użytkowników i nie trzeba się rejestrować.</p>
<h3>A. Kontakt (e-mail)</h3>
<p>Jeśli napiszesz do nas e-mail, przetwarzamy Twój adres, imię i nazwisko (jeśli je podasz) oraz treść wiadomości, aby załatwić Twoją sprawę (prawnie uzasadniony interes, art. 6 ust. 1 lit. f RODO). Po załatwieniu sprawy usuwamy e-maile, chyba że przepisy wymagają dłuższego przechowywania.</p>
<h3>B. Dane techniczne i bezpieczeństwo</h3>
<p>Podczas odwiedzin strony infrastruktura Cloudflare automatycznie przetwarza dane techniczne (adres IP, typ przeglądarki, czas żądania) w celu zabezpieczenia, ochrony przed nadużyciami i prawidłowego wyświetlania strony (prawnie uzasadniony interes). Adresów IP nie zapisujemy we własnej bazie danych.</p>
<h3>C. Liczenie kliknięć i ocen kuponów</h3>
<p>Gdy klikniesz kupon, wyświetlisz lub skopiujesz kod, zwiększamy w naszej bazie dzienną sumę dla danej oferty i sklepu. Nie zapisujemy adresu IP, identyfikatora przeglądarki ani plików cookies. Aby to samo kliknięcie nie zostało policzone wielokrotnie, na 10 minut przechowujemy w pamięci sieci jednokierunkowy skrót (hash) utworzony z adresu IP i przeglądarki z codziennie zmienianym kluczem; sam adres IP nie jest zapisywany.</p>
<h3>D. Cookies i pomiar ruchu (Google Analytics 4)</h3>
<p>Niezbędne funkcje serwisu działają bez zgody. Pomiar ruchu za pomocą Google Analytics 4 włączamy wyłącznie za Twoją zgodą wyrażoną w pasku cookies (art. 6 ust. 1 lit. a RODO, art. 173 Prawa telekomunikacyjnego). Bez zgody Google otrzymuje jedynie anonimowe sygnały bez plików cookies. Twój wybór zapisujemy w pliku cookie <code>km_consent</code> (ważny 6 miesięcy). Zgodę możesz w każdej chwili zmienić przez „Ustawienia cookies” w stopce.</p>
<h2 id="afiliacja">3. Linki afiliacyjne</h2>
<p>Serwis zawiera linki afiliacyjne do sklepów partnerskich. Po kliknięciu przekierowujemy Cię do sklepu, a sklep lub sieć afiliacyjna może zapisać własny plik cookie śledzący, aby przypisać nam prowizję. Taki plik cookie zapisuje sklep lub sieć zgodnie ze swoją polityką, nie Rabatmat.pl. W przypadku niektórych sieci dodajemy do linku techniczny identyfikator oferty, który nie zawiera Twoich danych osobowych. Zawartości koszyka ani danych zakupowych nie widzimy.</p>
<h2 id="odbiorcy">4. Kto ma dostęp do danych?</h2>
<p>Danych osobowych nie sprzedajemy ani nie udostępniamy osobom trzecim w celach marketingowych. Dostęp mają wyłącznie podmioty przetwarzające niezbędne do działania serwisu: Cloudflare, Inc. (hosting, ochrona i przyspieszanie strony), Google Ireland Ltd. (analityka, tylko za zgodą) oraz dostawca skrzynki e-mail. Niektóre z tych usług mogą przekazywać dane poza EOG zgodnie z RODO (standardowe klauzule umowne lub decyzja o odpowiednim stopniu ochrony).</p>
<h2 id="okres">5. Jak długo przechowujemy dane?</h2>
<p>E-maile usuwamy zazwyczaj w ciągu 6 miesięcy od załatwienia sprawy. Dzienne sumy kliknięć przechowujemy najwyżej 14 miesięcy. Logi techniczne Cloudflare są przechowywane zgodnie z ustawieniami usługi, zwykle kilka dni. Dane analityczne GA4 – zgodnie z ustawieniami retencji w Google Analytics.</p>
<h2 id="prawa">6. Twoje prawa</h2>
<p>Pod adresem <a href="mailto:info@rabatmat.pl">info@rabatmat.pl</a> możesz zażądać dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia oraz wnieść sprzeciw wobec przetwarzania opartego na prawnie uzasadnionym interesie. Zgodę na cookies możesz w każdej chwili wycofać. Masz prawo wnieść skargę do Prezesa Urzędu Ochrony Danych Osobowych (UODO, ul. Stawki 2, 00-193 Warszawa, <a href="https://uodo.gov.pl" rel="noopener">uodo.gov.pl</a>); właściwy jest też czeski organ nadzorczy Úřad pro ochranu osobních údajů (Pplk. Sochora 27, 170 00 Praha 7, <a href="https://www.uoou.cz" rel="noopener">www.uoou.cz</a>), ponieważ administrator ma siedzibę w Czechach.</p>
<h2 id="zmiany">7. Zmiany polityki</h2>
<p>Politykę możemy aktualizować w razie zmiany przepisów lub funkcji serwisu. Aktualna wersja jest zawsze na tej stronie.</p>
', NULL, 'Jakie dane przetwarza Rabatmat.pl, w jakim celu i jakie masz prawa na podstawie RODO.', 'legal', 0, 'published', unixepoch(), unixepoch()) ON CONFLICT (market, slug) DO NOTHING;
