# Keepa (Amazon-Preise)

Verfolgen Sie Amazon-Preise in Gladys mit [Keepa](https://keepa.com): Jedes verfolgte Produkt wird zu einem Gladys-Gerät mit aktuellem Preis, historischem Tiefstpreis und 90-Tage-Durchschnitt, und Ihre Szenen werden benachrichtigt, wenn ein Preis sinkt, Ihren Zielpreis erreicht, einen Tiefststand erreicht oder das Produkt wieder verfügbar ist.

## Voraussetzungen

- Ein **Keepa-API-Abonnement** (kostenpflichtig): Abonnieren Sie auf der [Keepa-API-Seite](https://keepa.com/#!api) und kopieren Sie Ihren privaten API-Schlüssel. Keepa ist ein Online-Dienst: Gladys braucht Internetzugang.
- Die **ASIN** jedes zu verfolgenden Produkts: der 10-stellige Code in der Amazon-Adresse (`…/dp/B08N5WRWNW`). Sie können auch den vollständigen Produktlink einfügen.

Jede Produktabfrage kostet **ein Keepa-Token**. Ihr Abo lädt pro Minute eine bestimmte Anzahl Token nach: Bei 10 stündlich abgefragten Produkten verbraucht die Integration 240 Token pro Tag.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store für externe Integrationen.
2. Suchen Sie **Keepa (prix Amazon)** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

| Feld                                | Eingabe                                                                                                                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keepa-API-Schlüssel                 | Ihr privater Schlüssel von keepa.com.                                                                                                                                                          |
| Amazon-Marktplatz                   | Der Shop, dessen Preise Sie verfolgen (amazon.de, amazon.fr, amazon.com…). Die Preise sind in seiner Währung.                                                                                  |
| Zu verfolgende Produkte             | ASINs oder Produktlinks, durch Kommas getrennt. Optional ein **Zielpreis** nach einem Doppelpunkt, mit Punkt als Dezimaltrennzeichen: `B08N5WRWNW:199.99, B07XJ8C8F5`. Höchstens 100 Produkte. |
| Zu verfolgender Preis               | Günstigstes Neuangebot (Amazon oder Marketplace, Standard), Verkauf durch Amazon, Buy Box (inklusive Versand) oder günstigstes Gebrauchtangebot.                                               |
| Schwelle für Preissenkungsalarm (%) | Mindestsenkung in Prozent der vorherigen Abfrage, die **Preissenkung** auslöst (standardmäßig 5 %, 0 für jede Senkung).                                                                        |
| Aktualisierungsintervall (Minuten)  | Wie oft die Preise abgefragt werden, von 15 Minuten bis zu einem Tag (standardmäßig 60).                                                                                                       |

Speichern Sie und klicken Sie auf **Keepa-Verbindung testen**: Die Meldung zeigt Ihr Token-Guthaben und die Einträge, die kein gültiges Produkt sind. Der Verbindungsstatus der Integration wird rot, wenn Keepa den Schlüssel ablehnt, das Abo nicht aktiv ist oder die Token aufgebraucht sind.

## Geräte

Öffnen Sie den Reiter **Erkennung**: Jedes Produkt erscheint unter seinem Amazon-Namen. Fügen Sie die gewünschten hinzu. Jedes Gerät hat drei schreibgeschützte Funktionen, deren Verlauf für Diagramme gespeichert wird:

- **Preis**: der aktuelle Preis der gewählten Art (solange das Produkt kein Angebot hat, wird nichts Neues veröffentlicht);
- **Tiefstpreis**: der niedrigste je von Keepa erfasste Preis;
- **Durchschnittspreis (90 Tage)**.

Die Preise überstehen einen Neustart (sie werden im Volume `/data` der Integration gespeichert): Ein Alarm wird nie doppelt gesendet und ein Neustart kostet kein Token.

## Szenen und Dashboards

### Szenen-Auslöser

Jeder Auslöser kann auf ein Produkt beschränkt werden; die Szene erhält Produktname, ASIN, Preis, Währung, den Amazon-Link und den Link zum Keepa-Preisverlauf.

- **Preissenkung**: Der Preis ist seit der vorherigen Abfrage mindestens um die eingestellte Schwelle gesunken (liefert auch den vorherigen Preis und die Senkung in Prozent).
- **Zielpreis erreicht**: Der Preis hat den in der Produktliste angegebenen Zielpreis erreicht oder unterschritten (auch bei der ersten Abfrage eines Produkts, das schon darunter liegt).
- **Historischer Tiefstpreis**: Der Preis ist auf den niedrigsten je von Keepa erfassten Preis gefallen.
- **Wieder verfügbar**: Ein Produkt ohne Angebot ist wieder verfügbar.

Jede Änderung löst nur einmal aus: Ein Preis, der niedrig bleibt, wiederholt den Alarm nicht.

### Szenen-Aktionen

- **Amazon-Preise aktualisieren**: liest die Preise sofort, für ein Produkt oder alle. Ausgaben: Anzahl der gelesenen Produkte und verbleibende Keepa-Token.
- **Amazon-Preis abrufen**: gibt die zuletzt bekannten Preise eines Produkts (Name, Verfügbarkeit, Preis, Tiefstpreis, 90-Tage-Durchschnitt, Zielpreis, Link) an die nächsten Aktionen weiter — etwa um sie in einer Nachricht zu senden.

### Dashboard-Widget

Das Widget **Amazon-Preise** listet die verfolgten Produkte auf, die besten Nachrichten zuerst, mit einem Badge: Ziel erreicht, Tiefstpreis, Rabatt auf den 90-Tage-Durchschnitt oder nicht verfügbar. Tippen Sie auf ein Produkt für Details sowie Amazon- und Keepa-Links. Es zeigt außerdem das Keepa-Token-Guthaben, den Zeitpunkt der letzten Aktualisierung und eine Schaltfläche **Preise aktualisieren**.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-keepa-prix-amazon/issues).
