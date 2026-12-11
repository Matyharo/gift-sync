Gift Sync pro Shoptet 2.0.2

Instalace: rozbal ZIP, chrome://extensions, režim pro vývojáře, Načíst rozbalené. Deaktivuj starší verzi.
Na obou e-shopech otevři Dárky k objednávce (/admin/darky-k-objednavce/), nastav 500 položek a vzestupné pořadí. Načti každý e-shop (nový e-shop lze přiřadit jako CZ nebo SK přímo na kartě Přehled nebo v Nastavení). V Synchronizaci zvol směr (CZ↔SK EUR nebo CZK↔EUR). Před přípravou změny se zobrazí dialog s konkrétní operací, cílem a důsledky. Zrušení dialogu neprovede žádnou změnu. Konečné uložení probíhá v Shoptetu. Po uložení znovu načti cílový e-shop. Historie označuje shodu očekávaného stavu až po následném načtení.

Přidání: vyber rozdíl, předvyplň formulář, ověř přesný produkt/variantu, měnu, částku a DPH, potvrď Přidat. Oprava hodnoty: vytvoř správný záznam, znovu načti a ověř, potom odstraň původní přebytečný záznam. Pokud Shoptet duplicitní produkt nepovolí, zastav a oprav ručně. Odstranění otevírá nativní potvrzení, nikoli vlastní POST. Duplicity se nemažou ani nevytvářejí automaticky.
Pořadí: při shodě obsahu bez duplicit lze připravit relativní pořadí; jiné měny zůstávají ve svých relativních pozicích. Úprava zachovává drag handle i skryté prvky v tabulce. Před uložením zkontroluj všechny hodnoty. Obnova používá poslední uloženou lokální zálohu pořadí, pouze pokud se nezměnil obsah.
Záloha: JSON export, import pouze pro porovnání (s potvrzením před nahrazením živých dat), nikdy jako důvěryhodný zdroj zápisu. Historie uchovává posledních 15 úspěšně připravených operací v prohlížeči. Zápis vyžaduje čerstvá data (30 minut).

Oprávnění activeTab, scripting, storage. Bez host_permissions, vzdáleného kódu a externího přenosu. Podrobnosti viz PRIVACY.md. Nejde o oficiální nástroj Shoptetu.

Ověření:
- Automatizované testy (Node.js): node tests/regression.js (26 scénářů: porovnání, duplicity zdroje i cíle, validace, parser cen/DPH/3. měn, nedestruktivní pořadí a rollback, jednoměnový formulář, ochrana mazání, konfigurovatelné domény).
- Živé ověření v reálné administraci Shoptetu je nutné provést na kontrolovaném / neprodukčním záznamu před publikací do Chrome Web Store:
  1. Načtení CZ a SK administrace (včetně případu prázdné tabulky).
  2. Předvyplnění nového dárku (ověření našeptávače, měny, částky a DPH).
  3. Otevření nativního potvrzení smazání.
  4. Příprava pořadí, kontrola zachování ovládacích prvků tabulky, uložení v Shoptetu a obnova pořadí.
