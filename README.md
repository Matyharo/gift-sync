# Gift Sync pro Shoptet

Chrome rozšíření (Manifest V3) pro bezpečnou kontrolu, porovnávání a synchronizaci dárků k objednávce v administraci Shoptetu mezi měnami (CZK ↔ EUR) a mezi dvěma e-shopy (např. CZ ↔ SK).

## Hlavní vlastnosti

- **Bezpečný režim bez hromadného automatického zápisu:** Rozšíření nikdy neposílá vlastní `POST` požadavky. Každá změna vyžaduje potvrzení v dialogu a konečné uložení probíhá přímo v nativním rozhraní Shoptetu.
- **Explicitní cenové hladiny CZK ↔ EUR:** Žádný automatický kurzový přepočet; uživatel spravuje přesnou tabulku převodních hladin v Nastavení.
- **Podpora libovolných Shoptet e-shopů:** Automatická detekce aktivní záložky `/admin/darky-k-objednavce/` a snadné přiřazení primárního (CZ) a sekundárního (SK) e-shopu.
- **Ochrana proti duplicitám a nejednoznačnosti:** Detekuje duplicity ve zdroji i v cíli, neznámé cenové hladiny i nejednoznačné formáty cen; podporuje i e-shopy s dalšími měnami (např. PLN, HUF, USD) nebo jedinou měnou.
- **Sjednocení a obnova pořadí:** Připraví relativní pořadí s náhledovým panelem v Shadow DOM a možností okamžitého vrácení změn před uložením.
- **Záloha a porovnání (JSON):** Export aktuálních dat a bezpečný read-only import pro porovnání.
- **Soukromí:** Minimální oprávnění (`activeTab`, `scripting`, `storage`), nulové `host_permissions`, nulové externí požadavky. Viz [PRIVACY.md](PRIVACY.md).

## Instalace pro vývoj / testování

1. Otevřete `chrome://extensions` a zapněte **Režim pro vývojáře**.
2. Klikněte na **Načíst rozbalené** a vyberte složku repozitáře.
3. V administraci Shoptetu otevřete **Marketing → Dárky k objednávce** (`/admin/darky-k-objednavce/`), nastavte **500 položek na stránce** a **vzestupné pořadí podle Pořadí**.

## Testování

Automatizované regresní a simulované DOM testy (vyžaduje Node.js, bez externích závislostí):

```bash
node tests/regression.js
```

## Vytvoření produkčního ZIP balíčku (Chrome Web Store)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack.ps1
```

Skript vytvoří čistý archiv v `dist/gift-sync-2.0.2.zip` obsahující pouze produkční soubory rozšíření (bez `tests/`, `scripts/` a dokumentace).
