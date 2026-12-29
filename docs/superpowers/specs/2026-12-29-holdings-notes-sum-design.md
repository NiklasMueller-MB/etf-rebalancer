# Notizen und Summenfeld in "Actual Allocation" (freigegeben am 2026-12-29)

**Zweck:** Positionen liegen bei mehreren Banken. Teilbeträge werden als Summe eingetippt, der Stand einer Bank wird als Notiz festgehalten.

**Ziele**
- Bestandsfeld akzeptiert `a+b+c`; beim Verlassen steht dort die Summe. Gespeichert und exportiert wird nur die Summe.
- Je Position ein immer sichtbares Notizfeld; nur der aktuelle Stand wird gespeichert.
- Export/Import enthält die Notizen; alte Exportdateien ohne Notizen bleiben importierbar.

**Nicht-Ziele:** Historie, andere Rechenarten, Tausendertrennzeichen.

**Regeln:** Komma und Punkt sind Dezimalzeichen. Leeres Feld = 0. Ungültige Eingabe: Fehlerhinweis, bisheriger Wert bleibt.

**Ansätze:** (A) sichtbare Notizspalte, gewählt, weil der Bankstand beim Eintippen sichtbar ist. (B) Notiz-Symbol mit aufklappbarem Feld: schmaler, aber verdeckt.

**Offen für die Umsetzung:** Aufbau der Rechenfunktion, Spaltenbreite.
