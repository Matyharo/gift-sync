# Zásady ochrany osobních údajů — Gift Sync pro Shoptet

Poslední aktualizace: 2026

## 1. Jaká data rozšíření zpracovává

Rozšíření **Gift Sync pro Shoptet** čte pouze na výslovnou akci uživatele seznam dárků k objednávce na stránce administrace Shoptetu (`/admin/darky-k-objednavce/`):
- kód a název dárku,
- cenovou hladinu objednávky, měnu a příznak DPH,
- interní pořadí a ID položky v tabulce dárků,
- doménu spravovaného e-shopu a uživatelem nastavené cenové hladiny.

Rozšíření **nečte ani neukládá** osobní údaje zákazníků, objednávky, hesla, platební údaje ani cookies.

## 2. Kde jsou data uložena

Veškerá data jsou uložena výhradně lokálně v prohlížeči uživatele pomocí `chrome.storage.local`.

## 3. Přenos dat třetím stranám

Rozšíření:
- **neodesílá žádná data** na externí servery,
- **nepoužívá** telemetrii, analytiku ani sledovací skripty,
- **nenačítá** žádný vzdálený spustitelný kód.

## 4. Oprávnění prohlížeče

- `activeTab` — přístup výhradně k aktuálně aktivní záložce v okamžiku, kdy uživatel otevře rozšíření a spustí akci.
- `scripting` — jednorázové spuštění čtecího nebo přípravného skriptu v aktivní záložce administrace Shoptetu.
- `storage` — lokální uložení načtených seznamů, cenových hladin, přiřazených domén a historie posledních 15 příprav operací.

## 5. Mazání dat

Uživatel může kdykoli všechna lokálně uložená data okamžitě odstranit tlačítkem **Vymazat lokální data** v záložce **Nastavení**, případně odinstalováním rozšíření.

---

*Gift Sync pro Shoptet je nezávislý nástroj a není oficiálním produktem společnosti Shoptet.*
