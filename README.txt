Gift Sync pro Shoptet 2.0.2 - produkční kandidát

Instalace: rozbal ZIP, chrome://extensions, režim pro vývojáře, Načíst rozbalené. Deaktivuj starší verzi.
Na obou e-shopech otevři Dárky k objednávce, nastav 500 položek a vzestupné pořadí. Načti každý e-shop. V Synchronizaci zvol směr. Před přípravou změny se zobrazí dialog s konkrétní operací, cílem a důsledky. Zrušení dialogu neprovede žádnou změnu. Konečné uložení probíhá v Shoptetu. Po uložení znovu načti cílový e-shop. Historie označuje shodu očekávaného stavu až po následném načtení.

Přidání: vyber rozdíl, předvyplň formulář, ověř přesný produkt/variantu, měnu, částku a DPH, potvrď Přidat. Oprava hodnoty: vytvoř správný záznam, znovu načti a ověř, potom odstraň původní přebytečný záznam. Pokud Shoptet duplicitní produkt nepovolí, zastav a oprav ručně. Odstranění otevírá nativní potvrzení, nikoli vlastní POST. Duplicity se nemažou automaticky.
Pořadí: při shodě obsahu lze připravit relativní pořadí; jiné měny zůstávají ve svých relativních pozicích. Před uložením zkontroluj všechny hodnoty. Obnova používá poslední uloženou lokální zálohu pořadí, pouze pokud se nezměnil obsah.
Záloha: JSON export, import pouze pro porovnání, nikdy jako důvěryhodný zdroj zápisu. Historie uchovává posledních 15 příprav operací v prohlížeči. Záloha není úplná obnova katalogu. Zápis vyžaduje čerstvá data (30 minut). Zdrojový CZ snapshot pro synchronizaci na SK je nutné načíst znovu před každou sérií změn.

Oprávnění activeTab, scripting, storage. Bez host permissions, vzdáleného kódu a externího přenosu. Lokální data mohou obsahovat produktové kódy a obchodní nastavení. Nejde o oficiální nástroj Shoptetu.

Ověřeno: syntaxe JS; porovnání dodané JSON zálohy ve třech směrech; simulace chybějících položek, rozdílných částek, neznámých hladin, duplicit, importu. Živý test přidání, smazání, uložení a obnovy v Shoptetu dosud neproveden. Hromadný bezobslužný zápis záměrně není implementován. Před zveřejněním otestuj na neprodukčním nebo kontrolovaném záznamu.

Verze 2.0.2: Při nejednoznačné ceně, měně nebo DPH zůstává řádek viditelný s důvodem a shoda se nepotvrdí. Neznámé převodní hladiny je třeba doplnit v nastavení. Po aktualizaci znovu načtěte oba e-shopy. Regresní testy: node tests/regression.js (vyžaduje Node.js). Testy používají modelovou tabulku, nikoli živou administraci.
